import { describe, it, expect, beforeEach } from 'vitest'
import * as queue from '@/utils/drawingQueue'
import { drawingKey } from '@common/board'
import type { Drawing } from '@common/session'

function d(route: string, elements: unknown[] = [el()], viewContext = ''): Drawing {
  return { id: `d1_${route}`, route, viewContext, scene: { elements }, captureW: 800, captureH: 600 }
}

const el = (over: Record<string, unknown> = {}) => ({
  id: 'e1', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, angle: 0,
  seed: 1, version: 1, versionNonce: 1, isDeleted: false,
  updated: 123, customData: { heavy: true }, ...over,
})

beforeEach(async () => {
  await queue.__resetForTests()
})

describe('enqueue', () => {
  it('coalesces repeated edits to one surface into a single row', async () => {
    await queue.enqueue('p1', d('/a', [el({ version: 1 })]))
    await queue.enqueue('p1', d('/a', [el({ version: 2 })]))
    const rows = await queue.pending('p1')
    expect(rows).toHaveLength(1)
    expect((rows[0].scene.elements[0] as { version: number }).version).toBe(2)
  })

  it('keeps the same surface in two projects as separate rows', async () => {
    await queue.enqueue('p1', d('/a'))
    await queue.enqueue('p2', d('/a'))
    expect(await queue.pendingCount()).toBe(2)
    expect(await queue.pending('p1')).toHaveLength(1)
  })

  it('treats route and viewContext as different surfaces', async () => {
    await queue.enqueue('p1', d('/a', [el()], ''))
    await queue.enqueue('p1', d('/a', [el()], 'modal'))
    expect(await queue.pendingCount()).toBe(2)
  })

  it('stores nothing for a scene with no elements', async () => {
    await queue.enqueue('p1', d('/a', []))
    expect(await queue.pendingCount()).toBe(0)
  })

  // Erasing keeps elements as isDeleted, so an empty scene never carries an edit.
  it('keeps a queued drawing when an empty scene follows it', async () => {
    await queue.enqueue('p1', d('/a', [el({ version: 3 })]))
    await queue.enqueue('p1', d('/a', []))
    const [row] = await queue.pending('p1')
    expect((row.scene.elements[0] as { version: number }).version).toBe(3)
  })

  it('still queues a scene whose elements are all erased', async () => {
    await queue.enqueue('p1', d('/a', [el({ isDeleted: true })]))
    expect(await queue.pendingCount()).toBe(1)
  })

  it('slims the scene on the way in', async () => {
    await queue.enqueue('p1', d('/a', [el()]))
    const [row] = await queue.pending('p1')
    const e = row.scene.elements[0] as Record<string, unknown>
    expect(e).not.toHaveProperty('customData')
    expect(e.version).toBe(1)
    expect(e.seed).toBe(1)
  })

  it('records the surface with the same key the board merges on', async () => {
    await queue.enqueue('p1', d('/a', [el()], 'modal'))
    const [row] = await queue.pending('p1')
    expect(row.surface).toBe(drawingKey({ route: '/a', viewContext: 'modal' }))
  })
})

describe('clearSynced', () => {
  it('deletes the rows it was given', async () => {
    await queue.enqueue('p1', d('/a'))
    const rows = await queue.pending('p1')
    expect(await queue.clearSynced(rows)).toBe(1)
    expect(await queue.pendingCount()).toBe(0)
  })

  // The bug this prevents: a stroke drawn while the flush was in flight is a
  // NEW queuedAt, and deleting by key alone would throw it away unsent.
  it('keeps a row edited mid-flight', async () => {
    await queue.enqueue('p1', d('/a', [el({ version: 1 })]))
    const inFlight = await queue.pending('p1')

    await new Promise((r) => setTimeout(r, 2))
    await queue.enqueue('p1', d('/a', [el({ version: 2 })]))

    expect(await queue.clearSynced(inFlight)).toBe(0)
    expect(await queue.pendingCount()).toBe(1)
  })
})

describe('dropUnflushable', () => {
  it('drops rows whose project the key cannot write', async () => {
    await queue.enqueue('gone', d('/a'))
    await queue.enqueue('mine', d('/b'))
    const dropped = await queue.dropUnflushable((p) => p === 'mine')
    expect(dropped.map((r) => r.projectId)).toEqual(['gone'])
    expect(await queue.pendingCount()).toBe(1)
  })

  it('drops rows older than the max age', async () => {
    await queue.enqueue('mine', d('/a'))
    const future = Date.now() + queue.MAX_QUEUE_AGE_MS + 1
    const dropped = await queue.dropUnflushable(() => true, future)
    expect(dropped).toHaveLength(1)
    expect(await queue.pendingCount()).toBe(0)
  })

  it('keeps a fresh row for a writable project', async () => {
    await queue.enqueue('mine', d('/a'))
    expect(await queue.dropUnflushable(() => true)).toHaveLength(0)
    expect(await queue.pendingCount()).toBe(1)
  })
})
