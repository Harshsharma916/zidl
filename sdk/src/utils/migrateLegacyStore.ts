// DELETE ME: remove two releases after the one that introduces this file.
// It exists only to carry work out of the pre-server-backed local draft.
import Dexie from 'dexie'
import { publishBoard } from '@/utils/api'
import { slimScene } from '@common/scene'
import { readSlice, writeSlice } from '@/utils/store'
import type { Drawing, Note, Task } from '@common/session'

const LEGACY_DB = 'ZidlSession'

export type MigrationResult = 'migrated' | 'skipped' | 'empty' | 'failed'

/**
 * Carry the old local draft to the server, once. The database is dropped only
 * after a confirmed upload, so a transient failure leaves the work in place.
 */
export async function migrateLegacyStore({
  apiBase,
  zidlKey,
  projectId,
}: {
  apiBase: string
  zidlKey: string
  projectId: string
}): Promise<MigrationResult> {
  // Storage can throw in a sandboxed host; readSlice swallows it and a re-run
  // is harmless.
  if (readSlice('migrated', (raw) => (typeof raw === 'string' ? raw : ''))) return 'skipped'

  if (!(await Dexie.exists(LEGACY_DB))) return 'empty'

  const db = new Dexie(LEGACY_DB)
  db.version(4).stores({
    meta: 'id', tasks: 'id, route, status, severity', notes: 'id, route, scope',
    drawings: 'id, route', steps: 'id, t', dirty: 'id, kind',
  })

  try {
    await db.open()
    const [tasks, notes, drawings] = await Promise.all([
      db.table<Task>('tasks').toArray(),
      db.table<Note>('notes').toArray(),
      db.table<Drawing>('drawings').toArray(),
    ])
    db.close()

    if (!tasks.length && !notes.length && !drawings.length) {
      await Dexie.delete(LEGACY_DB)
      return 'empty'
    }

    await publishBoard(apiBase, zidlKey, projectId, {
      tasks,
      notes,
      drawings: drawings.map((d) => ({ ...d, scene: slimScene(d.scene) })),
    })

    await Dexie.delete(LEGACY_DB)
    // A blocked write only costs a re-run; the work is already on the server.
    writeSlice('migrated', String(Date.now()))
    return 'migrated'
  } catch (e) {
    db.close()
    console.error('[zidl] legacy migration failed; will retry next load', e)
    return 'failed'
  }
}
