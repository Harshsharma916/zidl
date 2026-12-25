import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as boardApi from '@/utils/boardApi'
import { SyncError } from '@/utils/api'
import { createTask, createNote } from '@common/session'

const BASE = 'https://api.test'
const KEY = 'zk_1'

beforeEach(() => { vi.restoreAllMocks() })
afterEach(() => { vi.restoreAllMocks() })

function mockFetch(status: number, body: unknown) {
  const spy = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

describe('createTask', () => {
  it('POSTs the task with the activation header', async () => {
    const task = createTask({ route: '/x', title: 'T' })
    const spy = mockFetch(200, { task })
    await boardApi.createTask(BASE, KEY, 'p1', task)

    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/tasks`)
    expect(init.method).toBe('POST')
    expect(init.headers['x-zidl-activation']).toBe(KEY)
    expect(JSON.parse(init.body)).toEqual({ task })
  })

  it('throws SyncError carrying the status on failure', async () => {
    mockFetch(403, { error: 'forbidden' })
    await expect(
      boardApi.createTask(BASE, KEY, 'p1', createTask({ route: '/x', title: 'T' })),
    ).rejects.toBeInstanceOf(SyncError)
  })
})

describe('updateTask', () => {
  it('PATCHes to the url built from the task own id', async () => {
    const task = { ...createTask({ route: '/x', title: 'T' }), id: 'task-own-id-xyz' }
    const spy = mockFetch(200, { task })
    await boardApi.updateTask(BASE, KEY, 'p1', task)

    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/tasks/task-own-id-xyz`)
    expect(init.method).toBe('PATCH')
    expect(init.headers['x-zidl-activation']).toBe(KEY)
    expect(JSON.parse(init.body)).toEqual({ task })
  })
})

describe('removeTask', () => {
  it('DELETEs by id', async () => {
    const spy = mockFetch(200, { task: {} })
    await boardApi.removeTask(BASE, KEY, 'p1', 't1')
    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/tasks/t1`)
    expect(init.method).toBe('DELETE')
  })
})

describe('createNote', () => {
  it('POSTs the note with the activation header', async () => {
    const note = createNote({ scope: 'route', route: '/x', text: 'N' })
    const spy = mockFetch(200, { note })
    await boardApi.createNote(BASE, KEY, 'p1', note)

    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/notes`)
    expect(init.method).toBe('POST')
    expect(init.headers['x-zidl-activation']).toBe(KEY)
    expect(JSON.parse(init.body)).toEqual({ note })
  })
})

describe('updateNote', () => {
  it('PATCHes to the url built from the note own id', async () => {
    const note = { ...createNote({ scope: 'route', route: '/x', text: 'N' }), id: 'note-own-id-xyz' }
    const spy = mockFetch(200, { note })
    await boardApi.updateNote(BASE, KEY, 'p1', note)

    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/notes/note-own-id-xyz`)
    expect(init.method).toBe('PATCH')
    expect(init.headers['x-zidl-activation']).toBe(KEY)
    expect(JSON.parse(init.body)).toEqual({ note })
  })
})

describe('removeNote', () => {
  it('DELETEs by id', async () => {
    const spy = mockFetch(200, { note: {} })
    await boardApi.removeNote(BASE, KEY, 'p1', 'n1')
    const [url, init] = spy.mock.calls[0]
    expect(url).toBe(`${BASE}/api/projects/p1/notes/n1`)
    expect(init.method).toBe('DELETE')
  })
})

describe('syncDrawings', () => {
  it('POSTs the batch and returns the synced surface keys', async () => {
    const spy = mockFetch(200, { synced: ['/a '] })
    const out = await boardApi.syncDrawings(BASE, KEY, 'p1', [
      { id: 'd1', route: '/a', viewContext: '', scene: { elements: [] }, captureW: 1, captureH: 1 },
    ])
    expect(out).toEqual(['/a '])
    expect(spy.mock.calls[0][0]).toBe(`${BASE}/api/projects/p1/drawings/batch`)
  })
})
