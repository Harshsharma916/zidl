import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createFlusher, BATCH_SIZE, DEBOUNCE_MS } from '@/utils/drawingFlusher'
import * as queue from '@/utils/drawingQueue'
import * as boardApi from '@/utils/boardApi'
import type { Drawing } from '@common/session'

const d = (route: string): Drawing => ({
  id: `d_${route}`, route, viewContext: '', scene: { elements: [{ id: 'e1', version: 1 }] }, captureW: 1, captureH: 1,
})

function flusher(over: Partial<Parameters<typeof createFlusher>[0]> = {}) {
  return createFlusher({
    apiBase: 'https://api.test',
    zidlKey: 'zk_1',
    projectId: () => 'p1',
    canWrite: () => true,
    ...over,
  })
}

beforeEach(async () => {
  // fake-indexeddb schedules its callbacks via setImmediate; faking that too
  // would hang every Dexie call, since nothing here ever advances it.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await queue.__resetForTests()
  vi.spyOn(boardApi, 'syncDrawings').mockResolvedValue([])
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('triggers', () => {
  it('does not send before the debounce elapses', async () => {
    const f = flusher()
    await queue.enqueue('p1', d('/a'))
    f.note()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1)
    expect(boardApi.syncDrawings).not.toHaveBeenCalled()
    f.stop()
  })

  it('sends once the debounce elapses', async () => {
    const f = flusher()
    await queue.enqueue('p1', d('/a'))
    f.note()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(boardApi.syncDrawings).toHaveBeenCalledTimes(1)
    f.stop()
  })

  it('a later edit restarts the debounce', async () => {
    const f = flusher()
    await queue.enqueue('p1', d('/a'))
    f.note()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 10)
    f.note()
    await vi.advanceTimersByTimeAsync(20)
    expect(boardApi.syncDrawings).not.toHaveBeenCalled()
    f.stop()
  })

  it('sends immediately at the batch size, without waiting', async () => {
    const f = flusher()
    for (let i = 0; i < BATCH_SIZE; i += 1) await queue.enqueue('p1', d(`/r${i}`))
    f.note()
    await vi.advanceTimersByTimeAsync(0)
    expect(boardApi.syncDrawings).toHaveBeenCalledTimes(1)
    expect((boardApi.syncDrawings as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][3]).toHaveLength(BATCH_SIZE)
    f.stop()
  })

  it('a timer armed after stop() must never fire', async () => {
    const f = flusher()
    await queue.enqueue('p1', d('/a'))
    f.note()
    f.stop()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(boardApi.syncDrawings).not.toHaveBeenCalled()
  })
})

describe('flushNow', () => {
  it('clears the queue on success', async () => {
    const f = flusher()
    await queue.enqueue('p1', d('/a'))
    await f.flushNow()
    expect(await queue.pendingCount()).toBe(0)
    f.stop()
  })

  it('leaves the queue intact on failure, and reports it', async () => {
    const onError = vi.fn()
    vi.spyOn(boardApi, 'syncDrawings').mockRejectedValue(new Error('offline'))
    const f = flusher({ onError })
    await queue.enqueue('p1', d('/a'))
    await f.flushNow()
    expect(await queue.pendingCount()).toBe(1)
    expect(onError).toHaveBeenCalled()
    f.stop()
  })

  it('does nothing when the queue is empty', async () => {
    const f = flusher()
    await f.flushNow()
    expect(boardApi.syncDrawings).not.toHaveBeenCalled()
    f.stop()
  })
})

describe('recover', () => {
  // The queue is durable, so it can hold rows for a project that is no longer
  // active. Sending them to the current project would file one team's
  // annotations on another's board.
  it('sends each project’s rows to its own board', async () => {
    await queue.enqueue('p1', d('/a'))
    await queue.enqueue('p2', d('/b'))
    const f = flusher({ canWrite: () => true })
    await f.recover()

    const calls = (boardApi.syncDrawings as unknown as { mock: { calls: unknown[][] } }).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls.map((c) => c[2]).sort()).toEqual(['p1', 'p2'])
    f.stop()
  })

  it('drops rows for a project the key cannot write, and never sends them', async () => {
    await queue.enqueue('gone', d('/a'))
    const f = flusher({ canWrite: (id) => id !== 'gone' })
    await f.recover()
    expect(boardApi.syncDrawings).not.toHaveBeenCalled()
    expect(await queue.pendingCount()).toBe(0)
    f.stop()
  })

  it('does nothing while a flush is already in flight, avoiding a duplicate send', async () => {
    await queue.enqueue('p1', d('/a'))
    const f = flusher()
    const flushPromise = f.flushNow()
    await f.recover()
    await flushPromise
    expect(boardApi.syncDrawings).toHaveBeenCalledTimes(1)
    f.stop()
  })

  it('drains a backlog over one batch fully, not just the first ten', async () => {
    for (let i = 0; i < 12; i += 1) await queue.enqueue('p1', d(`/r${i}`))
    const f = flusher()
    await f.recover()

    const calls = (boardApi.syncDrawings as unknown as { mock: { calls: unknown[][] } }).mock.calls
    expect(calls).toHaveLength(2)
    expect((calls[0][3] as unknown[]).length).toBe(10)
    expect((calls[1][3] as unknown[]).length).toBe(2)
    expect(await queue.pendingCount()).toBe(0)
    f.stop()
  })

  it('drains only the snapshot taken at the start, not edits landing mid-drain', async () => {
    for (let i = 0; i < 12; i += 1) await queue.enqueue('p1', d(`/r${i}`))
    vi.spyOn(boardApi, 'syncDrawings')
      .mockImplementationOnce(async () => {
        // Enough new rows that a re-reading loop needs a third batch; a snapshot-based drain must not.
        for (let i = 0; i < 9; i += 1) await queue.enqueue('p1', d(`/mid-drain-${i}`))
        return []
      })
      .mockImplementation(async () => [])
    const f = flusher()
    await f.recover()

    const calls = (boardApi.syncDrawings as unknown as { mock: { calls: unknown[][] } }).mock.calls
    expect(calls).toHaveLength(2)
    expect((calls[0][3] as unknown[]).length).toBe(10)
    expect((calls[1][3] as unknown[]).length).toBe(2)
    // The rows that arrived mid-drain are untouched: recovery drains the snapshot, not new work.
    expect(await queue.pendingCount()).toBe(9)
    f.stop()
  })
})
