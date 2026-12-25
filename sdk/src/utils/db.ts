import Dexie, { type Table } from 'dexie'
import type { ChatChange, ChatImageMediaType, ChatMessage } from '@common/chat'
import type { ExcalidrawScene, Step } from '@common/session'

/** The granted folder handle for a project. Structured-cloned, never serialised. */
export interface HandleRow {
  projectId: string
  handle: unknown
}

/** The file contents that existed before the agent's first write. */
export interface OriginalRow {
  key: string
  taskId: string
  path: string
  original: string | null
  written: string | null
}

export interface MetaRow {
  key: string
  value: string
}

export interface QueuedDrawing {
  /** queueKey(projectId, surface) — one row per surface per board. */
  key: string
  projectId: string
  surface: string
  drawingId: string
  scene: ExcalidrawScene
  captureW: number
  captureH: number
  queuedAt: number
}

/** Chat of a panel with no Zidl key; with a key, chat lives on the server. */
export interface LocalMessageRow {
  id: string
  projectId: string
  taskId: string
  message: ChatMessage
}

export interface LocalChangeRow {
  id: string
  projectId: string
  taskId: string
  change: ChatChange
}

export interface LocalImageRow {
  id: string
  mediaType: ChatImageMediaType
  data: string
}

export const ZIDL_DB_NAME = 'Zidl'

/** The per-feature databases this one replaces. Dropped once their rows are carried over. */
export const SUPERSEDED_DBS = ['ZidlWorkspace', 'ZidlDrawingQueue', 'ZidlSteps'] as const

// `ZidlSteps` carries nothing: the recorder buffer prunes itself to 200 steps /
// 30 minutes and never leaves the browser, so copying it isn't worth the code.
// The other two hold the only copy of work — pre-edit file contents, the
// machineId that marks a change as revertable, and strokes not yet on the
// server — so they are copied before anything is deleted.
const CARRIED_STORES: Record<string, string[]> = {
  ZidlWorkspace: ['handles', 'originals', 'meta'],
  ZidlDrawingQueue: ['pendingDrawings'],
  ZidlSteps: [],
}

// Long enough for an unblocked delete, short enough that a second tab holding
// an old database can't keep the panel waiting.
const DELETE_WAIT_MS = 1000

class ZidlDB extends Dexie {
  steps!: Table<Step, string>
  handles!: Table<HandleRow, string>
  originals!: Table<OriginalRow, string>
  meta!: Table<MetaRow, string>
  pendingDrawings!: Table<QueuedDrawing, string>
  chatMessages!: Table<LocalMessageRow, string>
  chatChanges!: Table<LocalChangeRow, string>
  chatImages!: Table<LocalImageRow, string>

  constructor() {
    super(ZIDL_DB_NAME)
    this.version(1).stores({
      steps: 'id, t',
      handles: 'projectId',
      originals: 'key, taskId',
      meta: 'key',
      pendingDrawings: 'key, projectId, queuedAt',
    })
    this.version(2).stores({
      chatMessages: 'id, projectId, [projectId+taskId]',
      chatChanges: 'id, projectId, [projectId+taskId]',
      chatImages: 'id',
    })
    // Dexie holds every queued operation until this resolves, so no caller can
    // read an empty store while the copy is still running. The handler is
    // handed a connection that bypasses that block; writing through `this`
    // instead would deadlock. Sticky, so a reopen after `close()` migrates too.
    this.on('ready', (vip) => migrateLocalDbs(vip as ZidlDB), true)
  }
}

export const db = new ZidlDB()

/**
 * Carry the pre-consolidation databases into this one, then drop them. Runs on
 * every open; once the old databases are gone it costs three `exists` checks.
 */
export async function migrateLocalDbs(target: ZidlDB): Promise<void> {
  for (const name of SUPERSEDED_DBS) {
    try {
      if (!(await Dexie.exists(name))) continue
      await carryDb(target, name)
      await dropDb(name)
    } catch (err) {
      // A blocked connection, or a schema we don't recognise. The unified
      // database still opens — just without the old rows, and the next load
      // tries again because the old database is still there.
      console.error(`[zidl] could not migrate ${name}`, err)
    }
  }
}

async function carryDb(target: ZidlDB, name: string): Promise<void> {
  const stores = CARRIED_STORES[name]
  if (!stores.length) return

  // Opened without a declared version: Dexie reads whatever schema is on disk,
  // so a browser still on an older version of the old database migrates too.
  const old = new Dexie(name)
  await old.open()
  try {
    const present = stores.filter((s) => old.tables.some((t) => t.name === s))
    for (const store of present) {
      const rows = await old.table(store).toArray()
      if (rows.length) await carryRows(target, store, rows)
    }
  } finally {
    old.close()
  }
}

// Rows already in the unified database win. A delete blocked by a second tab
// leaves the old database in place, so this copy can run twice — and the second
// pass must not put a stale row over one the user has since changed.
async function carryRows(target: ZidlDB, store: string, rows: unknown[]): Promise<void> {
  const table = target.table(store)
  const primKey = table.schema.primKey.keyPath as string
  await target.transaction('rw', table, async () => {
    const fresh: unknown[] = []
    for (const row of rows) {
      const key = (row as Record<string, unknown>)[primKey]
      if (key !== undefined && !(await table.get(key as never))) fresh.push(row)
    }
    if (fresh.length) await table.bulkPut(fresh as never[])
  })
}

// deleteDatabase stays pending while another tab holds the database open.
// Waiting it out would queue every caller behind `ready`, so stop waiting and
// let the next load finish the job.
async function dropDb(name: string): Promise<void> {
  const deleted = Dexie.delete(name)
  deleted.catch((err) => console.error(`[zidl] could not drop ${name}`, err))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    deleted.catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, DELETE_WAIT_MS)
    }),
  ])
  if (timer) clearTimeout(timer)
}
