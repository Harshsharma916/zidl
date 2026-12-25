// The recorder's buffer. IndexedDB so tabs share one timeline; never sent to the server.
import type { Step } from '@common/session'
import { db } from '@/utils/db'

// Buffer caps. Big enough for a realistic hunt, small enough never to matter.
const MAX_STEPS = 200
const MAX_AGE_MS = 30 * 60 * 1000

// Age is measured against the NEWEST step, not the wall clock: pruning only ever
// runs right after a write, so the newest step is "now" — and this stays
// deterministic under test and sane when two tabs' clocks disagree slightly.
async function pruneSteps(): Promise<void> {
  const all = await db.steps.orderBy('t').toArray()
  const newest = all.length ? all[all.length - 1].t : 0
  const cutoff = newest - MAX_AGE_MS
  const keep = new Set(
    all
      .filter((s) => s.t >= cutoff)
      .slice(-MAX_STEPS)
      .map((s) => s.id),
  )
  const drop = all.filter((s) => !keep.has(s.id)).map((s) => s.id)
  if (drop.length) await db.steps.bulkDelete(drop)
}

export async function appendSteps(steps: Step[]): Promise<void> {
  if (!steps.length) return
  await db.steps.bulkPut(steps)
  await pruneSteps()
}

/** The whole buffer, oldest first — one timeline across every tab. */
export async function listSteps(): Promise<Step[]> {
  return db.steps.orderBy('t').toArray()
}

export async function clearSteps(): Promise<void> {
  await db.steps.clear()
}

// One transaction, so the recorder's debounced flush can't land between the
// read and the clear and be lost.
export async function takeSteps(): Promise<Step[]> {
  return db.transaction('rw', db.steps, async () => {
    const steps = await db.steps.orderBy('t').toArray()
    await db.steps.clear()
    return steps
  })
}
