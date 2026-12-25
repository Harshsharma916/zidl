import type { ChatChange, ChatImageMediaType, ChatMessage, ChatThreadSummary } from '@common/chat'
import { SyncError } from '@/utils/api'

const base = (apiBase: string, projectId: string, taskId: string) =>
  `${apiBase}/api/projects/${projectId}/tasks/${taskId}/chat`

const headers = (zidlKey: string) => ({ 'content-type': 'application/json', 'x-zidl-activation': zidlKey })

export async function fetchChat(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  taskId: string,
): Promise<{ messages: ChatMessage[]; changes: ChatChange[] }> {
  const res = await fetch(base(apiBase, projectId, taskId), { headers: { 'x-zidl-activation': zidlKey } })
  if (!res.ok) throw new SyncError(res.status, `zidl read chat failed (${res.status})`)
  const body = (await res.json()) as { messages?: unknown; changes?: unknown }
  return {
    messages: Array.isArray(body.messages) ? (body.messages as ChatMessage[]) : [],
    changes: Array.isArray(body.changes) ? (body.changes as ChatChange[]) : [],
  }
}

/** Every task's change records in the project, oldest first. */
export async function fetchProjectChanges(apiBase: string, zidlKey: string, projectId: string): Promise<ChatChange[]> {
  const res = await fetch(`${apiBase}/api/projects/${projectId}/chat/changes`, { headers: { 'x-zidl-activation': zidlKey } })
  if (!res.ok) throw new SyncError(res.status, `zidl read changes failed (${res.status})`)
  const body = (await res.json()) as { changes?: unknown }
  return Array.isArray(body.changes) ? (body.changes as ChatChange[]) : []
}

/** The project's task-less chats, newest first (Past chats). */
export async function fetchChatThreads(apiBase: string, zidlKey: string, projectId: string): Promise<ChatThreadSummary[]> {
  const res = await fetch(`${apiBase}/api/projects/${projectId}/chat/threads`, { headers: { 'x-zidl-activation': zidlKey } })
  if (!res.ok) throw new SyncError(res.status, `zidl read chat threads failed (${res.status})`)
  const body = (await res.json()) as { threads?: unknown }
  return Array.isArray(body.threads) ? (body.threads as ChatThreadSummary[]) : []
}

export async function putChatMessage(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  message: ChatMessage,
): Promise<void> {
  const url = `${base(apiBase, projectId, message.taskId)}/messages/${message.id}`
  const res = await fetch(url, { method: 'PUT', headers: headers(zidlKey), body: JSON.stringify({ message }) })
  if (!res.ok) throw new SyncError(res.status, `zidl save message failed (${res.status})`)
}

export async function putChatChange(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  change: ChatChange,
): Promise<void> {
  const url = `${base(apiBase, projectId, change.taskId)}/changes/${change.id}`
  const res = await fetch(url, { method: 'PUT', headers: headers(zidlKey), body: JSON.stringify({ change }) })
  if (!res.ok) throw new SyncError(res.status, `zidl save change failed (${res.status})`)
}

/** A screenshot's bytes, sent before the message that names it. */
export async function putChatImage(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  taskId: string,
  imageId: string,
  image: { mediaType: ChatImageMediaType; data: string },
): Promise<void> {
  const url = `${base(apiBase, projectId, taskId)}/images/${imageId}`
  const res = await fetch(url, { method: 'PUT', headers: headers(zidlKey), body: JSON.stringify({ image }) })
  if (!res.ok) throw new SyncError(res.status, `zidl save image failed (${res.status})`)
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  // Chunked: spreading a megabyte into one call overflows the argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export async function fetchChatImage(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  taskId: string,
  imageId: string,
): Promise<{ mediaType: ChatImageMediaType; data: string }> {
  const res = await fetch(`${base(apiBase, projectId, taskId)}/images/${imageId}`, {
    headers: { 'x-zidl-activation': zidlKey },
  })
  if (!res.ok) throw new SyncError(res.status, `zidl read image failed (${res.status})`)
  const mediaType = res.headers.get('content-type') === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  return { mediaType, data: toBase64(new Uint8Array(await res.arrayBuffer())) }
}
