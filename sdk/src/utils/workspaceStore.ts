// The granted folder handle, and the file contents that existed before the
// agent's first write. Only the browser that made an edit can revert it.
import { newId } from '@common/id'
import { db, type OriginalRow } from '@/utils/db'

// NUL joins the two halves; written as an escape, never a literal byte.
const rowKey = (taskId: string, path: string) => `${taskId}\u0000${path}`

export async function rememberOriginal(taskId: string, path: string, original: string | null): Promise<void> {
  const key = rowKey(taskId, path)
  await db.transaction('rw', db.originals, async () => {
    if (await db.originals.get(key)) return
    await db.originals.put({ key, taskId, path, original, written: null })
  })
}

export async function recordWritten(taskId: string, path: string, written: string | null): Promise<void> {
  const key = rowKey(taskId, path)
  // update() silently no-ops when the row is missing; upsert so the write is never lost.
  await db.transaction('rw', db.originals, async () => {
    const existing = await db.originals.get(key)
    await db.originals.put({ key, taskId, path, original: existing?.original ?? null, written })
  })
}

export function getOriginal(taskId: string, path: string): Promise<OriginalRow | undefined> {
  return db.originals.get(rowKey(taskId, path))
}

export async function forgetOriginal(taskId: string, path: string): Promise<void> {
  await db.originals.delete(rowKey(taskId, path))
}

// Stands in for this page load when the browser will not store one.
let unsavedMachineId: string | null = null

/** Never rejects: blocked or full storage must not stop a chat. */
export async function machineId(): Promise<string> {
  try {
    const row = await db.meta.get('machineId')
    if (row) return row.value
    const value = (unsavedMachineId ??= newId())
    await db.meta.put({ key: 'machineId', value })
    return value
  } catch {
    return (unsavedMachineId ??= newId())
  }
}

export async function saveHandle(projectId: string, handle: unknown): Promise<void> {
  await db.handles.put({ projectId, handle })
}

export async function loadHandle(projectId: string): Promise<unknown | undefined> {
  return (await db.handles.get(projectId))?.handle
}

/** Test-only. */
export async function __resetForTests(): Promise<void> {
  unsavedMachineId = null
  await Promise.all([db.handles.clear(), db.originals.clear(), db.meta.clear()])
}
