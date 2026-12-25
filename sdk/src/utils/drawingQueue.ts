// Durable on purpose: a closed tab keeps its queued strokes. `projectId` is on the
// row so a queue outliving its session never flushes into the wrong board.
import { drawingKey, queueKey } from '@common/board'
import { slimScene } from '@common/scene'
import { db, type QueuedDrawing } from '@/utils/db'
import type { Drawing, ExcalidrawScene } from '@common/session'

/** A queued row this old will never be wanted; retrying forever never drains it. */
export const MAX_QUEUE_AGE_MS = 30 * 24 * 60 * 60 * 1000

/** No elements at all. Erasing keeps elements as isDeleted, so this is never an edit. */
export const isEmptyScene = (scene: ExcalidrawScene | undefined) => !scene?.elements?.length

// Keyed by `drawingKey`, the board merge's own key; repeat edits to a surface
// overwrite one row. Empty scenes are skipped so they can't replace queued strokes.
export async function enqueue(projectId: string, d: Drawing): Promise<void> {
  if (isEmptyScene(d.scene)) return
  const surface = drawingKey(d)
  await db.pendingDrawings.put({
    key: queueKey(projectId, surface),
    projectId,
    surface,
    drawingId: d.id,
    scene: slimScene(d.scene),
    captureW: d.captureW,
    captureH: d.captureH,
    queuedAt: Date.now(),
  })
}

export async function pending(projectId?: string): Promise<QueuedDrawing[]> {
  if (projectId === undefined) return db.pendingDrawings.orderBy('queuedAt').toArray()
  return db.pendingDrawings.where('projectId').equals(projectId).toArray()
}

export async function pendingCount(): Promise<number> {
  return db.pendingDrawings.count()
}

// Deletes only rows unchanged since the flush read them: `queuedAt` protects a
// stroke drawn while the request was in flight.
export async function clearSynced(rows: QueuedDrawing[]): Promise<number> {
  return db.transaction('rw', db.pendingDrawings, async () => {
    let deleted = 0
    for (const row of rows) {
      const current = await db.pendingDrawings.get(row.key)
      if (current && current.queuedAt === row.queuedAt) {
        await db.pendingDrawings.delete(row.key)
        deleted += 1
      }
    }
    return deleted
  })
}

// Rows that can never be sent (unwritable project, or too old), returned so the
// caller can log what it drops.
export async function dropUnflushable(
  canWrite: (projectId: string) => boolean,
  now: number = Date.now(),
): Promise<QueuedDrawing[]> {
  const all = await db.pendingDrawings.toArray()
  const doomed = all.filter((r) => !canWrite(r.projectId) || now - r.queuedAt > MAX_QUEUE_AGE_MS)
  if (doomed.length) await db.pendingDrawings.bulkDelete(doomed.map((r) => r.key))
  return doomed
}

/** Test-only. */
export async function __resetForTests(): Promise<void> {
  await db.pendingDrawings.clear()
}
