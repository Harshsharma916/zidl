import { describe, it, expect } from 'vitest'
import { applyToBoard, applyToLocal, isEmptyPatch, mergeElements } from '../board'
import { createSession, createTask, createNote, type Comment, type Task, type Session } from '../session'

function session(tasks: Task[] = []): Session {
  return { ...createSession({ target: 'http://x', targetKind: 'localhost' }), tasks }
}
const task = (id: string, title: string): Task => ({
  ...createTask({ route: '/', title, severity: 'med' }),
  id,
})

describe('board merge', () => {
  it('adds items the receiver has never seen', () => {
    const merged = applyToBoard(session(), { tasks: [task('a', 'first')] })
    expect(merged.tasks.map((t) => t.id)).toEqual(['a'])
  })

  // A board document written by the pre-rename build carries `bugs` and no
  // `tasks`/`notes`/`drawings`. It reaches applyToBoard straight off Mongo,
  // unvalidated, so an unguarded `for (const item of base)` throws "base is not
  // iterable" — a 500 that permanently wedges publishing for that project
  // rather than degrading. Every other v1 read path was guarded; this was the
  // one that wasn't.
  it('degrades rather than throwing on a pre-rename board document', () => {
    const v1 = { ...session(), tasks: undefined, notes: undefined, drawings: undefined }
    const merged = applyToBoard(v1 as unknown as Session, { tasks: [task('a', 'first')] })
    expect(merged.tasks.map((t) => t.id)).toEqual(['a'])
    expect(merged.notes).toEqual([])
    expect(merged.drawings).toEqual([])
  })

  it('lets incoming win on an id collision, in both directions', () => {
    const base = session([task('a', 'mine')])
    // Publishing: the client's copy overwrites the board's.
    expect(applyToBoard(base, { tasks: [task('a', 'theirs')] }).tasks[0].title).toBe('theirs')
    // Pulling: the board's copy overwrites the client's. Same function, and the
    // rule reads the same way round — the receiver applies what it receives.
    expect(applyToLocal(base, { tasks: [task('a', 'theirs')] }).tasks[0].title).toBe('theirs')
  })

  it('keeps items the incoming patch does not mention', () => {
    // The heart of the design: publish sends only what you changed, so an item
    // absent from the patch must survive rather than read as a delete.
    const base = session([task('a', 'kept'), task('b', 'also kept')])
    const merged = applyToBoard(base, { tasks: [task('c', 'new')] })
    expect(merged.tasks.map((t) => t.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('retains tombstones on the board so a delete keeps travelling', () => {
    const base = session([task('a', 'doomed')])
    const merged = applyToBoard(base, { tasks: [{ ...task('a', 'doomed'), deletedAt: 5 }] })
    expect(merged.tasks).toHaveLength(1)
    expect(merged.tasks[0].deletedAt).toBe(5)
  })

  it('drops tombstones for a client, leaving nothing behind', () => {
    const base = session([task('a', 'doomed'), task('b', 'kept')])
    const merged = applyToLocal(base, { tasks: [{ ...task('a', 'doomed'), deletedAt: 5 }] })
    expect(merged.tasks.map((t) => t.id)).toEqual(['b'])
  })

  it('sweeps pre-existing tombstones out of a client view even with no patch', () => {
    // A local row already tombstoned (deleted here, not yet published) must not
    // render just because the incoming patch says nothing about it.
    const base = session([{ ...task('a', 'gone'), deletedAt: 1 }, task('b', 'kept')])
    expect(applyToLocal(base, {}).tasks.map((t) => t.id)).toEqual(['b'])
    // The board keeps it — it still has to reach teammates.
    expect(applyToBoard(base, {}).tasks.map((t) => t.id).sort()).toEqual(['a', 'b'])
  })

  it('converges when two clients publish different items', () => {
    // A adds x, B adds y, both publish against the same starting board.
    let board = session()
    board = applyToBoard(board, { tasks: [task('x', 'from A')] })
    board = applyToBoard(board, { tasks: [task('y', 'from B')] })
    expect(board.tasks.map((t) => t.id).sort()).toEqual(['x', 'y'])
  })

  it('merges notes and drawings independently of tasks', () => {
    const base = session([task('a', 'kept')])
    const note = { ...createNote({ scope: 'session', text: 'hi' }), id: 'n1' }
    const merged = applyToBoard(base, { notes: [note] })
    expect(merged.notes.map((n) => n.id)).toEqual(['n1'])
    expect(merged.tasks.map((t) => t.id)).toEqual(['a']) // untouched
  })

  it('recognises an empty patch, so publish can skip the round trip', () => {
    expect(isEmptyPatch({})).toBe(true)
    expect(isEmptyPatch({ tasks: [], notes: [], drawings: [] })).toBe(true)
    expect(isEmptyPatch({ tasks: [task('a', 'x')] })).toBe(false)
  })
})

// Excalidraw stamps every element with a monotone per-element `version`, bumped
// on each change to that element. Unlike wall-clock time — which this file
// deliberately refuses to compare across machines — that counter IS comparable,
// because it counts edits to one object rather than measuring two clocks.
//
// It has to be consulted, because publish sends every element on a surface it
// considers dirty, not just the ones you touched. Blind incoming-wins therefore
// let a stale client re-assert elements it merely held and undo a teammate's
// work — most visibly an erasure, which Excalidraw represents as a soft-delete
// (isDeleted, bumped version) rather than an absence.
describe('mergeElements', () => {
  const el = (id: string, version: number, isDeleted = false, versionNonce = 1) => ({
    id,
    version,
    isDeleted,
    versionNonce,
  })

  it('keeps the higher version when a stale client re-asserts an element', () => {
    // A erased e1 (v5, deleted) and published. B never pulled, still holds v3
    // live, and publishes its whole surface because it drew something else.
    const board = [el('e1', 5, true)]
    const stale = [el('e1', 3, false)]
    const merged = mergeElements(board, stale) as { version: number; isDeleted: boolean }[]
    expect(merged[0].version).toBe(5)
    expect(merged[0].isDeleted).toBe(true)
  })

  it('takes incoming when it is genuinely newer', () => {
    const merged = mergeElements([el('e1', 2)], [el('e1', 7)]) as { version: number }[]
    expect(merged[0].version).toBe(7)
  })

  it('still unions elements the other side has never seen', () => {
    const merged = mergeElements([el('a', 1)], [el('b', 1)]) as { id: string }[]
    expect(merged.map((e) => e.id).sort()).toEqual(['a', 'b'])
  })

  // Excalidraw's own tiebreak: equal versions, lower versionNonce wins. Two
  // machines can independently reach the same version on one element.
  it('breaks a version tie the way Excalidraw does', () => {
    const merged = mergeElements(
      [el('e1', 4, false, 10)],
      [el('e1', 4, false, 99)],
    ) as { versionNonce: number }[]
    expect(merged[0].versionNonce).toBe(10)
  })

  // Elements with no id get positional keys, which collide between the two
  // lists and silently drop strokes.
  it('does not drop an id-less element from either side', () => {
    const merged = mergeElements([{ shape: 'base' }], [{ shape: 'incoming' }])
    expect(merged).toHaveLength(2)
  })
})

describe('task comments', () => {
  const comment = (id: string, createdAt: number): Comment => ({
    id,
    text: id,
    createdAt,
  })
  const withComments = (id: string, comments: Comment[]): Task => ({
    ...task(id, 'has a thread'),
    comments,
  })

  // The whole reason comments are not just another field: both sides send a
  // whole task, so a blind replace drops one tester's thread.
  it('keeps both sides of a thread when two testers comment', () => {
    const merged = applyToBoard(session([withComments('a', [comment('c1', 1)])]), {
      tasks: [withComments('a', [comment('c2', 2)])],
    })

    expect(merged.tasks[0].comments?.map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  it('orders a merged thread by when each comment was written', () => {
    const merged = applyToBoard(session([withComments('a', [comment('late', 9)])]), {
      tasks: [withComments('a', [comment('early', 1)])],
    })

    expect(merged.tasks[0].comments?.map((c) => c.id)).toEqual(['early', 'late'])
  })

  it('does not duplicate a comment both sides already hold', () => {
    const merged = applyToBoard(session([withComments('a', [comment('c1', 1)])]), {
      tasks: [withComments('a', [comment('c1', 1), comment('c2', 2)])],
    })

    expect(merged.tasks[0].comments).toHaveLength(2)
  })

  it('leaves every other field to the incoming task', () => {
    const incoming = { ...withComments('a', [comment('c2', 2)]), title: 'renamed' }
    const merged = applyToBoard(session([withComments('a', [comment('c1', 1)])]), {
      tasks: [incoming],
    })

    expect(merged.tasks[0].title).toBe('renamed')
  })

  it('carries a thread through when only one side has one', () => {
    const fromBase = applyToBoard(session([withComments('a', [comment('c1', 1)])]), {
      tasks: [task('a', 'no thread')],
    })
    expect(fromBase.tasks[0].comments?.map((c) => c.id)).toEqual(['c1'])

    const fromIncoming = applyToBoard(session([task('a', 'no thread')]), {
      tasks: [withComments('a', [comment('c1', 1)])],
    })
    expect(fromIncoming.tasks[0].comments?.map((c) => c.id)).toEqual(['c1'])
  })

  it('still drops a tombstoned task locally, thread and all', () => {
    const merged = applyToLocal(session([withComments('a', [comment('c1', 1)])]), {
      tasks: [{ ...withComments('a', [comment('c2', 2)]), deletedAt: Date.now() }],
    })

    expect(merged.tasks).toHaveLength(0)
  })
})
