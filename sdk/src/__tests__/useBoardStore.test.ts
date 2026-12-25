import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useBoardStore } from '@/components/DevScribePanel/hooks/useBoardStore'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import * as queue from '@/utils/drawingQueue'
import { createSession, createTask } from '@common/session'
import type { ProjectSummary } from '@/utils/api'

const project = { id: 'p1', name: 'P', writeKey: 'wk', teamId: 't1' }
const emptyBoard = () => createSession({ title: 'T', target: 'http://x/', targetKind: 'localhost' })

function mount() {
  return renderHook(() => useBoardStore({ apiBase: 'https://api.test', zidlKey: 'zk_1', project }))
}

beforeEach(async () => {
  await queue.__resetForTests()
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: emptyBoard() })
  vi.spyOn(boardApi, 'createTask').mockImplementation(async (_b, _k, _p, t) => t)
  vi.spyOn(boardApi, 'removeTask').mockResolvedValue(undefined)
  vi.spyOn(boardApi, 'createNote').mockImplementation(async (_b, _k, _p, n) => n)
  vi.spyOn(boardApi, 'removeNote').mockResolvedValue(undefined)
})
afterEach(() => vi.restoreAllMocks())

describe('hydration', () => {
  it('loads the board and reports ready', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.tasks).toEqual([])
  })

  // The board keeps tombstones so a delete keeps travelling to other clients;
  // this side is the one that has to drop them. Without it a deleted task came
  // back on the next reload, looking as if the delete had never happened.
  it('drops tombstoned rows the board still carries', async () => {
    const seeded = emptyBoard()
    const live = createTask({ route: '/', title: 'Still here' })
    seeded.tasks = [{ ...createTask({ route: '/', title: 'Deleted' }), deletedAt: Date.now() }, live]
    seeded.notes = [
      { id: 'n1', scope: 'route', route: '/', text: 'kept', createdAt: 1 },
      { id: 'n2', scope: 'route', route: '/', text: 'gone', createdAt: 1, deletedAt: Date.now() },
    ]
    seeded.drawings = [
      { id: 'd1', route: '/', viewContext: '', scene: { elements: [] }, captureW: 1, captureH: 1, deletedAt: Date.now() },
    ]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })

    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    expect(result.current.tasks.map((t) => t.title)).toEqual(['Still here'])
    expect(result.current.notes.map((n) => n.id)).toEqual(['n1'])
    expect(result.current.session.drawings).toEqual([])
  })

  it('reports error when hydration fails', async () => {
    vi.spyOn(api, 'fetchBoard').mockRejectedValue(new Error('down'))
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error).toBeTruthy()
  })

  it('a late-arriving hydration for an old project does not stomp the current one', async () => {
    const projectA: ProjectSummary = { id: 'pA', name: 'A', writeKey: 'wkA', teamId: 't1' }
    const projectB: ProjectSummary = { id: 'pB', name: 'B', writeKey: 'wkB', teamId: 't1' }
    const boardB = { ...emptyBoard(), title: 'Board B' }
    let releaseA!: (v: { board: ReturnType<typeof emptyBoard> }) => void
    const fetchSpy = vi.spyOn(api, 'fetchBoard')
    fetchSpy.mockImplementationOnce(() => new Promise((res) => { releaseA = res }))

    const { result, rerender } = renderHook(
      ({ project }: { project: ProjectSummary }) =>
        useBoardStore({ apiBase: 'https://api.test', zidlKey: 'zk_1', project }),
      { initialProps: { project: projectA } },
    )

    fetchSpy.mockResolvedValueOnce({ board: boardB })
    rerender({ project: projectB })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.session.title).toBe('Board B')

    // A's response lands after B's — it must not overwrite B's board or status.
    await act(async () => { releaseA({ board: emptyBoard() }) })
    expect(result.current.status).toBe('ready')
    expect(result.current.session.title).toBe('Board B')
  })
})

describe('switching project', () => {
  const projectA: ProjectSummary = { id: 'pA', name: 'A', writeKey: 'wkA', teamId: 't1' }
  const projectB: ProjectSummary = { id: 'pB', name: 'B', writeKey: 'wkB', teamId: 't1' }
  const withTask = (title: string) => ({ ...emptyBoard(), tasks: [createTask({ route: '/', title })] })

  function mountSwitchable(initial: ProjectSummary | null) {
    return renderHook(
      ({ project }: { project: ProjectSummary | null }) =>
        useBoardStore({ apiBase: 'https://api.test', zidlKey: 'zk_1', project }),
      { initialProps: { project: initial } },
    )
  }

  it("drops the old project's tasks and reports loading on the switching render", async () => {
    vi.spyOn(api, 'fetchBoard').mockResolvedValueOnce({ board: withTask('From A') })
    const { result, rerender } = mountSwitchable(projectA)
    await waitFor(() => expect(result.current.tasks.map((t) => t.title)).toEqual(['From A']))

    vi.spyOn(api, 'fetchBoard').mockImplementationOnce(() => new Promise(() => {}))
    rerender({ project: projectB })
    expect(result.current.tasks).toEqual([])
    expect(result.current.status).toBe('loading')
  })

  it('refuses writes while the new board is still loading', async () => {
    vi.spyOn(api, 'fetchBoard').mockResolvedValueOnce({ board: withTask('From A') })
    const { result, rerender } = mountSwitchable(projectA)
    await waitFor(() => expect(result.current.status).toBe('ready'))

    vi.spyOn(api, 'fetchBoard').mockImplementationOnce(() => new Promise(() => {}))
    rerender({ project: projectB })
    let saved: boolean | undefined
    await act(async () => { saved = await result.current.putTask(createTask({ route: '/', title: 'x' })) })
    expect(saved).toBe(false)
  })

  it('shows no tasks once the project is cleared, e.g. by a team switch', async () => {
    vi.spyOn(api, 'fetchBoard').mockResolvedValueOnce({ board: withTask('From A') })
    const { result, rerender } = mountSwitchable(projectA)
    await waitFor(() => expect(result.current.tasks).toHaveLength(1))

    rerender({ project: null })
    expect(result.current.tasks).toEqual([])
  })

  it('a rename of the same project neither refetches nor blanks the list', async () => {
    const fetchSpy = vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: withTask('From A') })
    const { result, rerender } = mountSwitchable(projectA)
    await waitFor(() => expect(result.current.tasks).toHaveLength(1))

    rerender({ project: { ...projectA, name: 'Renamed' } })
    expect(result.current.tasks).toHaveLength(1)
    expect(result.current.status).toBe('ready')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})

describe('optimistic writes', () => {
  it('shows a task before the server answers', async () => {
    let release!: () => void
    vi.spyOn(boardApi, 'createTask').mockImplementation(
      (_b, _k, _p, t) => new Promise((res) => { release = () => res(t) }),
    )
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    const task = createTask({ route: '/x', title: 'Instant' })
    act(() => { void result.current.putTask(task) })
    await waitFor(() => expect(result.current.tasks.map((t) => t.title)).toEqual(['Instant']))

    await act(async () => { release() })
    expect(result.current.tasks).toHaveLength(1)
  })

  // A write attempted before hydration finishes used to
  // resolve as if it succeeded, having done nothing — a caller building a
  // task from the result (ensureTaskForChat) had no way to tell it was never
  // actually saved, and would carry on as though it had a real task.
  it('reports putTask as a no-op, not success, before the board is ready', async () => {
    let releaseFetch!: (v: { board: ReturnType<typeof emptyBoard> }) => void
    vi.spyOn(api, 'fetchBoard').mockImplementation(() => new Promise((res) => { releaseFetch = res }))
    const { result } = mount()
    expect(result.current.status).toBe('loading')

    const task = createTask({ route: '/x', title: 'Too early' })
    let saved: boolean | undefined
    await act(async () => {
      saved = await result.current.putTask(task)
    })

    expect(saved).toBe(false)
    expect(boardApi.createTask).not.toHaveBeenCalled()
    expect(result.current.tasks).toHaveLength(0)

    await act(async () => {
      releaseFetch({ board: emptyBoard() })
    })
  })

  it('rolls the row back and surfaces an error when the write fails', async () => {
    vi.spyOn(boardApi, 'createTask').mockRejectedValue(new api.SyncError(500, 'boom'))
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => { await result.current.putTask(createTask({ route: '/x', title: 'Doomed' })) })
    await waitFor(() => expect(result.current.tasks).toHaveLength(0))
    expect(result.current.error).toMatch(/save/i)
  })

  it('a failed write leaves an unrelated task alone', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    const good = createTask({ route: '/x', title: 'Good' })
    await act(async () => { await result.current.putTask(good) })

    vi.spyOn(boardApi, 'createTask').mockRejectedValue(new api.SyncError(500, 'boom'))
    await act(async () => { await result.current.putTask(createTask({ route: '/x', title: 'Bad' })) })

    await waitFor(() => expect(result.current.tasks.map((t) => t.title)).toEqual(['Good']))
  })

  // A deleted row's position must be captured before the request goes out —
  // the reducer cannot infer where it sat, so a failed delete without it
  // appends the row back at the end instead of restoring the middle slot.
  it('restores a failed middle delete to its original slot, not the end', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    const a = createTask({ route: '/x', title: 'A' })
    const b = createTask({ route: '/x', title: 'B' })
    const c = createTask({ route: '/x', title: 'C' })
    await act(async () => { await result.current.putTask(a) })
    await act(async () => { await result.current.putTask(b) })
    await act(async () => { await result.current.putTask(c) })
    expect(result.current.tasks.map((t) => t.id)).toEqual([a.id, b.id, c.id])

    vi.spyOn(boardApi, 'removeTask').mockRejectedValue(new api.SyncError(500, 'boom'))
    await act(async () => { await result.current.deleteTask(b.id) })

    await waitFor(() => expect(result.current.tasks.map((t) => t.id)).toEqual([a.id, b.id, c.id]))
  })
})

describe('note writes', () => {
  it('shows a note before the server answers', async () => {
    let release!: () => void
    vi.spyOn(boardApi, 'createNote').mockImplementation(
      (_b, _k, _p, n) => new Promise((res) => { release = () => res(n) }),
    )
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    act(() => { void result.current.addNote('session', 'Instant') })
    await waitFor(() => expect(result.current.notes.map((n) => n.text)).toEqual(['Instant']))

    await act(async () => { release() })
    expect(result.current.notes).toHaveLength(1)
  })

  it('a failed note write leaves an unrelated note alone', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => { await result.current.addNote('session', 'Good') })

    vi.spyOn(boardApi, 'createNote').mockRejectedValue(new api.SyncError(500, 'boom'))
    await act(async () => { await result.current.addNote('session', 'Bad') })

    await waitFor(() => expect(result.current.notes.map((n) => n.text)).toEqual(['Good']))
  })

  // Same index-capture requirement as tasks: a rejected middle delete must not
  // append the note back at the end.
  it('restores a failed middle note delete to its original slot, not the end', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => { await result.current.addNote('session', 'A') })
    await act(async () => { await result.current.addNote('session', 'B') })
    await act(async () => { await result.current.addNote('session', 'C') })
    const [a, b, c] = result.current.notes
    expect(result.current.notes.map((n) => n.id)).toEqual([a.id, b.id, c.id])

    vi.spyOn(boardApi, 'removeNote').mockRejectedValue(new api.SyncError(500, 'boom'))
    await act(async () => { await result.current.deleteNote(b.id) })

    await waitFor(() => expect(result.current.notes.map((n) => n.id)).toEqual([a.id, b.id, c.id]))
  })
})

describe('saveDrawing', () => {
  it('queues rather than sending, so drawing survives a dead server', async () => {
    const spy = vi.spyOn(boardApi, 'syncDrawings').mockResolvedValue([])
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      await result.current.saveDrawing({
        id: 'd1', route: '/a', viewContext: '', scene: { elements: [el('e1')] }, captureW: 1, captureH: 1,
      })
    })
    expect(await queue.pendingCount()).toBe(1)
    expect(spy).not.toHaveBeenCalled()
  })

  it('ignores an empty scene: nothing queued, and no drawing id minted', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      await result.current.saveDrawing({
        id: 'd1', route: '/a', viewContext: '', scene: { elements: [] }, captureW: 1, captureH: 1,
      })
    })
    expect(await queue.pendingCount()).toBe(0)
    expect(result.current.drawingIdFor('/a', '')).toBeUndefined()
  })
})

// A minimal but complete rectangle.
function el(id: string) {
  return {
    id, type: 'rectangle',
    x: 0, y: 0, width: 1, height: 1, angle: 0,
    strokeColor: '#000', backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100,
    seed: 1, version: 1, versionNonce: 1, index: 'a0', isDeleted: false,
    groupIds: [], frameId: null, roundness: null, boundElements: null,
    link: null, locked: false,
  }
}

describe('sceneFor', () => {
  it('returns the board copy when nothing is queued for that surface', async () => {
    const seeded = emptyBoard()
    seeded.drawings = [
      { id: 'd1', route: '/b', viewContext: '', scene: { elements: [el('board-el')] }, captureW: 1, captureH: 1 },
    ]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    const scene = await result.current.sceneFor('/b')
    expect((scene?.elements as { id: string }[]).map((e) => e.id)).toEqual(['board-el'])
  })

  // Leaving the route and coming back inside the flush window must not look
  // like the board discarded strokes still live in the queue.
  it('a queued scene wins over the board copy for the same surface', async () => {
    const seeded = emptyBoard()
    seeded.drawings = [
      { id: 'd1', route: '/a', viewContext: '', scene: { elements: [el('board-el')] }, captureW: 1, captureH: 1 },
    ]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await queue.enqueue(project.id, {
      id: 'd1', route: '/a', viewContext: '', scene: { elements: [el('queued-el')] }, captureW: 1, captureH: 1,
    })

    const scene = await result.current.sceneFor('/a')
    expect((scene?.elements as { id: string }[]).map((e) => e.id)).toEqual(['queued-el'])
  })

  it('ignores strokes an old project left queued while on the local board', async () => {
    await queue.enqueue(project.id, {
      id: 'd1', route: '/a', viewContext: '', scene: { elements: [el('queued-el')] }, captureW: 1, captureH: 1,
    })
    const { result } = renderHook(() => useBoardStore({ project, demo: true }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => {
      await result.current.saveDrawing({
        id: 'd2', route: '/a', viewContext: '', scene: { elements: [el('local-el')] }, captureW: 1, captureH: 1,
      })
    })
    const scene = await result.current.sceneFor('/a')
    expect((scene?.elements as { id: string }[]).map((e) => e.id)).toEqual(['local-el'])
  })

  it('returns null for a tombstoned drawing rather than its stale scene', async () => {
    const seeded = emptyBoard()
    seeded.drawings = [
      {
        id: 'd1', route: '/d', viewContext: '', scene: { elements: [] }, captureW: 1, captureH: 1,
        deletedAt: Date.now(),
      },
    ]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    expect(await result.current.sceneFor('/d')).toBeNull()
  })
})

describe('flushDrawings', () => {
  it('flushes queued drawings before the project changes, so they reach the old board', async () => {
    const spy = vi.spyOn(boardApi, 'syncDrawings').mockResolvedValue([])
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => {
      await result.current.saveDrawing({
        id: 'd1', route: '/a', viewContext: '', scene: { elements: [el('e1')] }, captureW: 1, captureH: 1,
      })
    })
    await act(async () => { await result.current.flushDrawings() })

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][2]).toBe('p1')
    expect(await queue.pendingCount()).toBe(0)
  })
})
