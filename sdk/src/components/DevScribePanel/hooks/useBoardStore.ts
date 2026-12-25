import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Drawing, ExcalidrawScene, PinComment, Session, Task, TaskStatus } from '@common/session'
import { createNote, createSession } from '@common/session'
import { drawingKey, liveBoard } from '@common/board'
import { fetchBoard } from '@/utils/api'
import type { ProjectSummary } from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import * as queue from '@/utils/drawingQueue'
import { createFlusher } from '@/utils/drawingFlusher'
import { applyLocal, revertLocal, type LocalChange } from '@/utils/boardReducer'
import { readDemoBoard, writeDemoBoard } from '@/utils/demoBoard'

export type BoardStatus = 'loading' | 'ready' | 'error'

const emptyBoard = () => createSession({ title: '', target: '', targetKind: 'localhost' })
// Stable, so a board-less render doesn't hand out new arrays every time.
const EMPTY_BOARD = emptyBoard()

// The board in memory, written through to the server. Tasks and notes apply first
// and revert their own row on failure; drawings go through the queue.
//
// In local mode (no Zidl key) the same board lives in this browser instead: it
// loads from and saves to the local database, and nothing is sent.
export function useBoardStore({
  apiBase,
  zidlKey,
  project,
  demo = false,
}: {
  apiBase?: string
  zidlKey?: string
  project: ProjectSummary | null
  demo?: boolean
}) {
  const [board, setBoard] = useState<Session>(emptyBoard)
  const [status, setStatus] = useState<BoardStatus>('loading')
  const [error, setError] = useState<string | null>(null)

  const ready = demo || Boolean(apiBase && zidlKey && project)
  const projectId = project?.id ?? null
  // Which board `board` holds. A switch shows nothing old, even for the one
  // render before the fetch effect runs.
  const boardKey = ready ? (demo ? 'demo' : projectId) : null
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const current = boardKey !== null && loadedKey === boardKey
  const shownStatus: BoardStatus = boardKey !== null && !current && status === 'ready' ? 'loading' : status
  const demoRef = useRef(demo)
  demoRef.current = demo
  const projectRef = useRef<ProjectSummary | null>(project)
  projectRef.current = project
  // Reflects state as applied so far, kept current inside setState updaters —
  // a same-tick second write must not compute `before` from stale render state.
  const boardRef = useRef(board)
  // Bumped per hydration call; a response is only applied if it's still the latest.
  const reqRef = useRef(0)

  const flusher = useMemo(() => {
    if (!apiBase || !zidlKey) return null
    return createFlusher({
      apiBase,
      zidlKey,
      projectId: () => projectRef.current?.id ?? null,
      canWrite: (id) => id === projectRef.current?.id,
      onError: (e) => console.error('[zidl] drawing sync failed', e),
    })
  }, [apiBase, zidlKey])

  const hydrate = useCallback(async () => {
    if (!ready) return
    // A token, not a project-id check: also covers two hydrations of the SAME project.
    const seq = ++reqRef.current
    setStatus('loading')
    setError(null)
    if (demo) {
      const saved = await readDemoBoard()
      if (seq !== reqRef.current) return
      const next = saved ? liveBoard(saved) : emptyBoard()
      boardRef.current = next
      setBoard(next)
      setLoadedKey('demo')
      setStatus('ready')
      return
    }
    try {
      const { board: fetched } = await fetchBoard(apiBase!, zidlKey!, projectId!)
      if (seq !== reqRef.current) return // superseded by a newer hydration
      // Tombstones are the board's business, not this panel's: rendering them
      // put a deleted task back on screen at every reload.
      const next = fetched ? liveBoard(fetched) : emptyBoard()
      boardRef.current = next
      setBoard(next)
      setLoadedKey(projectId)
      setStatus('ready')
    } catch (e) {
      if (seq !== reqRef.current) return // superseded — do not error out a project the user left
      setStatus('error')
      setError(e instanceof Error ? e.message : 'Could not load the board')
    }
    // By id: a rename hands over a new object for the same board.
  }, [ready, demo, apiBase, zidlKey, projectId])

  useEffect(() => { void hydrate() }, [hydrate])

  // The demo board's only copy is local, so every change is saved as it lands.
  useEffect(() => {
    if (demo && status === 'ready') void writeDemoBoard(board)
  }, [demo, status, board])

  // Whatever a previous session left queued goes out before anything new.
  useEffect(() => { void flusher?.recover() }, [flusher])

  useEffect(() => () => flusher?.stop(), [flusher])

  /** Apply now, send in the background, revert exactly this row on failure. */
  const write = useCallback(
    async (change: LocalChange, send: () => Promise<unknown>, what: string) => {
      setBoard((b) => {
        const next = applyLocal(b, change)
        boardRef.current = next
        return next
      })
      try {
        // A demo board has nowhere to send to; applying it is the save.
        if (!demoRef.current) await send()
        setError(null)
      } catch (e) {
        setBoard((b) => {
          const next = revertLocal(b, change)
          boardRef.current = next
          return next
        })
        setError(`Couldn't save ${what}`)
        console.error(`[zidl] ${what} write failed`, e)
      }
    },
    [],
  )

  const findTask = useCallback((id: string) => boardRef.current.tasks?.find((t) => t.id === id), [])

  const putTask = useCallback(
    async (task: Task): Promise<boolean> => {
      // Not merged against an arriving hydration, so a write to a board that
      // hasn't loaded yet would just be clobbered when that fetch lands. Report
      // this honestly (false) rather than resolving as if the task were saved —
      // a caller minting a task from this (ensureTaskForChat) needs to know.
      if (!ready || shownStatus !== 'ready') return false
      const before = boardRef.current.tasks?.find((t) => t.id === task.id)
      await write(
        { kind: 'task', before, after: task },
        () =>
          before
            ? boardApi.updateTask(apiBase!, zidlKey!, project!.id, task)
            : boardApi.createTask(apiBase!, zidlKey!, project!.id, task),
        'the task',
      )
      return true
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  const setTaskStatus = useCallback(
    async (id: string, taskStatus: TaskStatus) => {
      const before = findTask(id)
      if (!before) return
      await putTask({ ...before, status: taskStatus, updatedAt: Date.now() })
    },
    [findTask, putTask],
  )

  const deleteTask = useCallback(
    async (id: string) => {
      if (!ready || shownStatus !== 'ready') return
      const tasks = boardRef.current.tasks ?? []
      const index = tasks.findIndex((t) => t.id === id)
      if (index === -1) return
      const before = tasks[index]
      await write(
        { kind: 'task', before, index },
        () => boardApi.removeTask(apiBase!, zidlKey!, project!.id, id),
        'the deletion',
      )
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  const deleteStep = useCallback(
    async (taskId: string, stepId: string) => {
      const before = findTask(taskId)
      if (!before?.steps) return
      await putTask({ ...before, steps: before.steps.filter((s) => s.id !== stepId), updatedAt: Date.now() })
    },
    [findTask, putTask],
  )

  const addNote = useCallback(
    async (scope: 'route' | 'session', text: string, route?: string) => {
      if (!ready || shownStatus !== 'ready') return
      const note = createNote({ scope, route, text })
      await write(
        { kind: 'note', after: note },
        () => boardApi.createNote(apiBase!, zidlKey!, project!.id, note),
        'the note',
      )
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  const deleteNote = useCallback(
    async (id: string) => {
      if (!ready || shownStatus !== 'ready') return
      const notes = boardRef.current.notes ?? []
      const index = notes.findIndex((n) => n.id === id)
      if (index === -1) return
      const before = notes[index]
      await write(
        { kind: 'note', before, index },
        () => boardApi.removeNote(apiBase!, zidlKey!, project!.id, id),
        'the deletion',
      )
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  const putPinComment = useCallback(
    async (comment: PinComment): Promise<boolean> => {
      if (!ready || shownStatus !== 'ready') return false
      const before = boardRef.current.pinComments?.find((c) => c.id === comment.id)
      await write(
        { kind: 'pinComment', before, after: comment },
        () =>
          before
            ? boardApi.updatePinComment(apiBase!, zidlKey!, project!.id, comment)
            : boardApi.createPinComment(apiBase!, zidlKey!, project!.id, comment),
        'the comment',
      )
      return true
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  const deletePinComment = useCallback(
    async (id: string) => {
      if (!ready || shownStatus !== 'ready') return
      const rows = boardRef.current.pinComments ?? []
      const index = rows.findIndex((c) => c.id === id)
      if (index === -1) return
      await write(
        { kind: 'pinComment', before: rows[index], index },
        () => boardApi.removePinComment(apiBase!, zidlKey!, project!.id, id),
        'the deletion',
      )
    },
    [ready, shownStatus, write, apiBase, zidlKey, project],
  )

  // From the hydrated board, never the queue: queued rows clear on flush, so
  // reading them would mint a duplicate id.
  const drawingIdFor = useCallback((route: string, viewContext?: string) => {
    const key = drawingKey({ route, viewContext })
    return boardRef.current.drawings?.find((d) => drawingKey(d) === key && !d.deletedAt)?.id
  }, [])

  // A queued edit wins over the board's copy. Both are stored slimmed; the mount restores them.
  const sceneFor = useCallback(
    async (route: string, viewContext?: string): Promise<ExcalidrawScene | null> => {
      const key = drawingKey({ route, viewContext })
      const projectId = projectRef.current?.id
      // The local board has no queue; one left here belongs to an old project.
      if (projectId && !demoRef.current) {
        const queued = (await queue.pending(projectId)).find((r) => r.surface === key)
        if (queued) return queued.scene
      }
      const d = boardRef.current.drawings?.find((x) => drawingKey(x) === key && !x.deletedAt)
      return d ? d.scene : null
    },
    [],
  )

  // Queue, never send: Excalidraw fires an edit per stroke.
  const saveDrawing = useCallback(
    async (d: Drawing) => {
      const id = projectRef.current?.id
      if (queue.isEmptyScene(d.scene)) return
      if (!id && !demo) return
      // Reflected locally right away, or a second edit to a brand-new surface
      // later in this same session would find nothing here and mint another id.
      setBoard((b) => {
        const key = drawingKey(d)
        const drawings = b.drawings ?? []
        const i = drawings.findIndex((x) => drawingKey(x) === key)
        const next = i === -1 ? [...drawings, d] : drawings.map((x, idx) => (idx === i ? d : x))
        const nb = { ...b, drawings: next }
        boardRef.current = nb
        return nb
      })
      // A demo board keeps its drawings on the board itself; there is no queue to sync.
      if (demo || !id) return
      await queue.enqueue(id, d)
      flusher?.note()
    },
    [flusher, demo],
  )

  /** Await this before switching project: queued rows belong to the old board. */
  const flushDrawings = useCallback(async () => { await flusher?.flushNow() }, [flusher])

  const shown = current ? board : EMPTY_BOARD
  return {
    tasks: shown.tasks ?? [],
    notes: shown.notes ?? [],
    pinComments: shown.pinComments ?? [],
    session: shown,
    status: shownStatus,
    /** The board held is this project's; false until its first load lands. */
    loaded: current,
    error,
    retry: hydrate,
    putTask,
    setTaskStatus,
    deleteTask,
    deleteStep,
    addNote,
    deleteNote,
    putPinComment,
    deletePinComment,
    saveDrawing,
    flushDrawings,
    drawingIdFor,
    sceneFor,
  }
}
