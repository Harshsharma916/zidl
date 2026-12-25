import { SyncError } from '@/utils/api'
import type { Drawing, Note, PinComment, Task } from '@common/session'

function headers(zidlKey: string) {
  return { 'content-type': 'application/json', 'x-zidl-activation': zidlKey }
}

async function send<T>(url: string, zidlKey: string, method: string, body?: unknown, what = 'write'): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: headers(zidlKey),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new SyncError(res.status, `zidl ${what} failed (${res.status})`)
  return (await res.json()) as T
}

const base = (apiBase: string, projectId: string) => `${apiBase}/api/projects/${projectId}`

export async function createTask(apiBase: string, zidlKey: string, projectId: string, task: Task): Promise<Task> {
  return (await send<{ task: Task }>(`${base(apiBase, projectId)}/tasks`, zidlKey, 'POST', { task }, 'create task')).task
}

export async function updateTask(apiBase: string, zidlKey: string, projectId: string, task: Task): Promise<Task> {
  return (await send<{ task: Task }>(`${base(apiBase, projectId)}/tasks/${task.id}`, zidlKey, 'PATCH', { task }, 'update task')).task
}

export async function removeTask(apiBase: string, zidlKey: string, projectId: string, taskId: string): Promise<void> {
  await send(`${base(apiBase, projectId)}/tasks/${taskId}`, zidlKey, 'DELETE', undefined, 'delete task')
}

export async function createNote(apiBase: string, zidlKey: string, projectId: string, note: Note): Promise<Note> {
  return (await send<{ note: Note }>(`${base(apiBase, projectId)}/notes`, zidlKey, 'POST', { note }, 'create note')).note
}

export async function updateNote(apiBase: string, zidlKey: string, projectId: string, note: Note): Promise<Note> {
  return (await send<{ note: Note }>(`${base(apiBase, projectId)}/notes/${note.id}`, zidlKey, 'PATCH', { note }, 'update note')).note
}

export async function removeNote(apiBase: string, zidlKey: string, projectId: string, noteId: string): Promise<void> {
  await send(`${base(apiBase, projectId)}/notes/${noteId}`, zidlKey, 'DELETE', undefined, 'delete note')
}

export async function createPinComment(apiBase: string, zidlKey: string, projectId: string, comment: PinComment): Promise<PinComment> {
  return (await send<{ comment: PinComment }>(`${base(apiBase, projectId)}/pin-comments`, zidlKey, 'POST', { comment }, 'create comment')).comment
}

export async function updatePinComment(apiBase: string, zidlKey: string, projectId: string, comment: PinComment): Promise<PinComment> {
  return (await send<{ comment: PinComment }>(`${base(apiBase, projectId)}/pin-comments/${comment.id}`, zidlKey, 'PATCH', { comment }, 'update comment')).comment
}

export async function removePinComment(apiBase: string, zidlKey: string, projectId: string, commentId: string): Promise<void> {
  await send(`${base(apiBase, projectId)}/pin-comments/${commentId}`, zidlKey, 'DELETE', undefined, 'delete comment')
}

// Batch endpoint caps at 10 drawings per call (server 400s above that).
export async function syncDrawings(
  apiBase: string, zidlKey: string, projectId: string, drawings: Drawing[],
): Promise<string[]> {
  const out = await send<{ synced: string[] }>(
    `${base(apiBase, projectId)}/drawings/batch`, zidlKey, 'POST', { drawings }, 'sync drawings',
  )
  return out.synced
}
