import type { Note, PinComment, Session, Task } from '@common/session'

// Carries both sides so a failed write can undo exactly itself, not a
// snapshot of the whole board — that would also discard concurrent edits.
export type LocalChange =
  | { kind: 'task'; before?: Task; after?: Task; index?: number }
  | { kind: 'note'; before?: Note; after?: Note; index?: number }
  | { kind: 'pinComment'; before?: PinComment; after?: PinComment; index?: number }

function applyList<T extends { id: string }>(list: T[], before?: T, after?: T): T[] {
  if (!after) return before ? list.filter((x) => x.id !== before.id) : list
  const i = list.findIndex((x) => x.id === after.id)
  if (i !== -1) {
    const copy = list.slice()
    copy[i] = after
    return copy
  }
  // A stale edit racing in after its row was deleted must not resurrect it.
  return before ? list : [...list, after]
}

function revertList<T extends { id: string }>(list: T[], before?: T, after?: T, index?: number): T[] {
  if (!before) return after ? list.filter((x) => x.id !== after.id) : list
  const i = list.findIndex((x) => x.id === before.id)
  if (i !== -1) {
    const copy = list.slice()
    copy[i] = before
    return copy
  }
  if (index === undefined) return [...list, before]
  const at = Math.max(0, Math.min(index, list.length))
  return [...list.slice(0, at), before, ...list.slice(at)]
}

/** Apply an edit to a copy of the board. Never mutates the input. */
export function applyLocal(board: Session, change: LocalChange): Session {
  switch (change.kind) {
    case 'task':
      return { ...board, tasks: applyList(board.tasks ?? [], change.before, change.after) }
    case 'note':
      return { ...board, notes: applyList(board.notes ?? [], change.before, change.after) }
    case 'pinComment':
      return { ...board, pinComments: applyList(board.pinComments ?? [], change.before, change.after) }
  }
}

/** Undo exactly this edit, leaving every other row as it stands. */
export function revertLocal(board: Session, change: LocalChange): Session {
  switch (change.kind) {
    case 'task':
      return { ...board, tasks: revertList(board.tasks ?? [], change.before, change.after, change.index) }
    case 'note':
      return { ...board, notes: revertList(board.notes ?? [], change.before, change.after, change.index) }
    case 'pinComment':
      return {
        ...board,
        pinComments: revertList(board.pinComments ?? [], change.before, change.after, change.index),
      }
  }
}
