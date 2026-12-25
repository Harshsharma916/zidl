import { describe, it, expect } from 'vitest'
import { applyLocal, revertLocal, type LocalChange } from '@/utils/boardReducer'
import { createTask, createNote, createSession } from '@common/session'

const empty = () => createSession({ title: 'T', target: 'http://x/', targetKind: 'localhost' })

describe('applyLocal', () => {
  it('adds a new task', () => {
    const t = createTask({ route: '/x', title: 'New' })
    const out = applyLocal(empty(), { kind: 'task', after: t })
    expect(out.tasks.map((x) => x.id)).toEqual([t.id])
  })

  it('replaces an existing task in place, preserving order', () => {
    const a = createTask({ route: '/x', title: 'A' })
    const b = createTask({ route: '/x', title: 'B' })
    let board = applyLocal(applyLocal(empty(), { kind: 'task', after: a }), { kind: 'task', after: b })
    board = applyLocal(board, { kind: 'task', before: a, after: { ...a, title: 'A2' } })
    expect(board.tasks.map((t) => t.title)).toEqual(['A2', 'B'])
  })

  it('removes a task when there is no after', () => {
    const t = createTask({ route: '/x', title: 'Gone' })
    const board = applyLocal(empty(), { kind: 'task', after: t })
    expect(applyLocal(board, { kind: 'task', before: t }).tasks).toHaveLength(0)
  })

  it('does not mutate the board it was given', () => {
    const board = empty()
    applyLocal(board, { kind: 'task', after: createTask({ route: '/x', title: 'X' }) })
    expect(board.tasks).toHaveLength(0)
  })

  it('handles notes the same way', () => {
    const n = createNote({ scope: 'session', text: 'hi' })
    const out = applyLocal(empty(), { kind: 'note', after: n })
    expect(out.notes.map((x) => x.id)).toEqual([n.id])
  })

  it('does not resurrect a deleted row on a stale edit', () => {
    const t = createTask({ route: '/x', title: 'Kept' })
    const board = applyLocal(empty(), { kind: 'task', after: t })
    const other = createTask({ route: '/x', title: 'Ghost' })
    const staleEdit: LocalChange = { kind: 'task', before: other, after: { ...other, title: 'Ghost edited' } }
    const out = applyLocal(board, staleEdit)
    expect(out.tasks.map((x) => x.id)).toEqual([t.id])
  })
})

describe('revertLocal', () => {
  it('restores a replaced task', () => {
    const t = createTask({ route: '/x', title: 'Original' })
    const board = applyLocal(empty(), { kind: 'task', after: t })
    const change: LocalChange = { kind: 'task', before: t, after: { ...t, title: 'Edited' } }
    const edited = applyLocal(board, change)
    expect(revertLocal(edited, change).tasks[0].title).toBe('Original')
  })

  it('removes a create that failed', () => {
    const t = createTask({ route: '/x', title: 'Never saved' })
    const change: LocalChange = { kind: 'task', after: t }
    expect(revertLocal(applyLocal(empty(), change), change).tasks).toHaveLength(0)
  })

  it('restores a delete that failed', () => {
    const t = createTask({ route: '/x', title: 'Still here' })
    const board = applyLocal(empty(), { kind: 'task', after: t })
    const change: LocalChange = { kind: 'task', before: t }
    expect(revertLocal(applyLocal(board, change), change).tasks[0].id).toBe(t.id)
  })

  // Rollback must be surgical: an unrelated write that landed while the failing
  // one was in flight has to survive it.
  it('leaves an unrelated concurrent edit alone', () => {
    const a = createTask({ route: '/x', title: 'A' })
    const b = createTask({ route: '/x', title: 'B' })
    let board = applyLocal(empty(), { kind: 'task', after: a })
    const failing: LocalChange = { kind: 'task', after: b }
    board = applyLocal(board, failing)
    board = applyLocal(board, { kind: 'task', before: a, after: { ...a, title: 'A edited' } })

    const out = revertLocal(board, failing)
    expect(out.tasks.map((t) => t.title)).toEqual(['A edited'])
  })

  it('restores a deleted task to its original position', () => {
    const a = createTask({ route: '/x', title: 'A' })
    const b = createTask({ route: '/x', title: 'B' })
    const c = createTask({ route: '/x', title: 'C' })
    let board = applyLocal(empty(), { kind: 'task', after: a })
    board = applyLocal(board, { kind: 'task', after: b })
    board = applyLocal(board, { kind: 'task', after: c })

    const change: LocalChange = { kind: 'task', before: b, index: 1 }
    board = applyLocal(board, change)
    expect(board.tasks.map((t) => t.id)).toEqual([a.id, c.id])

    const restored = revertLocal(board, change)
    expect(restored.tasks.map((t) => t.id)).toEqual([a.id, b.id, c.id])
  })

  it('restores a replaced note on revert', () => {
    const n = createNote({ scope: 'session', text: 'Original' })
    const board = applyLocal(empty(), { kind: 'note', after: n })
    const change: LocalChange = { kind: 'note', before: n, after: { ...n, text: 'Edited' } }
    const edited = applyLocal(board, change)
    expect(revertLocal(edited, change).notes[0].text).toBe('Original')
  })
})
