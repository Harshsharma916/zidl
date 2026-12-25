import * as queue from '@/utils/drawingQueue'
import * as boardApi from '@/utils/boardApi'
import type { QueuedDrawing } from '@/utils/db'
import type { Drawing } from '@common/session'

/** Ten pending SURFACES, matching how dirty tracking has always counted. */
export const BATCH_SIZE = 10
export const DEBOUNCE_MS = 60_000

export interface FlusherOptions {
  apiBase: string
  zidlKey: string
  projectId: () => string | null
  /** Whether the current key may write this project's board. */
  canWrite: (projectId: string) => boolean
  onError?: (e: unknown) => void
}

export interface Flusher {
  /** An edit happened: start or restart the debounce, or send now if full. */
  note: () => void
  flushNow: () => Promise<void>
  /** Send whatever a previous session left behind. Call once on init. */
  recover: () => Promise<void>
  stop: () => void
}

function toDrawing(row: QueuedDrawing): Drawing {
  // Split on the NUL that drawingKey joins route/viewContext with; escaped, never a literal byte.
  const [route, viewContext] = row.surface.split('\u0000')
  return {
    id: row.drawingId,
    route,
    viewContext,
    scene: row.scene,
    captureW: row.captureW,
    captureH: row.captureH,
  }
}

export function createFlusher(opts: FlusherOptions): Flusher {
  let timer: ReturnType<typeof setTimeout> | null = null
  let inFlight = false
  let stopped = false

  const clear = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }

  // Returns rows actually cleared, so callers can tell "nothing pending" from "stuck" apart.
  async function sendBatch(projectId: string): Promise<number> {
    const rows = await queue.pending(projectId)
    if (!rows.length) return 0
    const batch = rows.slice(0, BATCH_SIZE)
    await boardApi.syncDrawings(opts.apiBase, opts.zidlKey, projectId, batch.map(toDrawing))
    // Only rows unchanged since the send are cleared, so a mid-flight stroke survives to the next batch.
    return queue.clearSynced(batch)
  }

  async function flushNow(): Promise<void> {
    if (inFlight) return
    const projectId = opts.projectId()
    if (!projectId) return
    inFlight = true
    clear()
    try {
      await sendBatch(projectId)
    } catch (e) {
      // Nothing reverts on failure: rows stay queued, the next trigger retries.
      opts.onError?.(e)
    } finally {
      inFlight = false
    }
  }

  function note(): void {
    clear()
    // Await the count before deciding: a batch-size flush must not also start the debounce timer.
    void queue.pendingCount().then((n) => {
      // stop() may have run while this was in flight; the timer it would arm must never fire.
      if (stopped) return undefined
      if (n >= BATCH_SIZE) return flushNow()
      timer = setTimeout(() => void flushNow(), DEBOUNCE_MS)
      return undefined
    })
  }

  async function drainProject(projectId: string): Promise<void> {
    // Drain exactly the backlog that existed when recovery started, in fixed-size chunks - new
    // edits arriving mid-drain are not recovery's job, note()/flushNow() picks those up.
    const snapshot = await queue.pending(projectId)
    for (let i = 0; i < snapshot.length; i += BATCH_SIZE) {
      const batch = snapshot.slice(i, i + BATCH_SIZE)
      let cleared: number
      try {
        await boardApi.syncDrawings(opts.apiBase, opts.zidlKey, projectId, batch.map(toDrawing))
        cleared = await queue.clearSynced(batch)
      } catch (e) {
        opts.onError?.(e)
        return
      }
      // A send the server accepted but that cleared nothing means these rows are stuck; report and stop.
      if (cleared === 0) {
        opts.onError?.(new Error(`recover: ${batch.length} row(s) for project ${projectId} did not clear after sync`))
        return
      }
    }
  }

  async function recover(): Promise<void> {
    // Share flushNow's lock: a batch or debounce trigger must not race a recovery send.
    if (inFlight) return
    inFlight = true
    try {
      await queue.dropUnflushable(opts.canWrite)
      const rows = await queue.pending()
      const projects = [...new Set(rows.map((r) => r.projectId))]
      for (const projectId of projects) await drainProject(projectId)
    } finally {
      inFlight = false
    }
  }

  function stop(): void {
    stopped = true
    clear()
  }

  return { note, flushNow, recover, stop }
}
