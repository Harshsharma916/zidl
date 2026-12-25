import {
  isChatThreadId,
  MAX_THREAD_TITLE,
  MAX_THREADS_LISTED,
  type ChatMessage,
  type ChatThreadSummary,
} from '@common/chat'
import { LOCAL_PROJECT_ID, type ChatStore } from '@/utils/chatStore'
import { db } from '@/utils/db'

/** Unreadable storage opens empty, so the chat still answers; saves report their own failure. */
async function orEmpty<T>(read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read()
  } catch (e) {
    console.error('[zidl] could not read the local chat', e)
    return []
  }
}

/** The same title the server gives a thread: its first question. */
function titleOf(messages: ChatMessage[]): string {
  const parts = messages.find((m) => m.role === 'user')?.parts ?? []
  const text = parts.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join(' ').trim()
  if (text) return text.slice(0, MAX_THREAD_TITLE)
  return parts.some((p) => p.type === 'image') ? 'Screenshot' : 'Chat'
}

/** Chat kept in this browser only, for a panel with no Zidl key. */
export function localChatStore(projectId: string = LOCAL_PROJECT_ID): ChatStore {
  const inThread = (threadId: string) => ({ projectId, taskId: threadId })
  return {
    kind: 'local',
    projectId,
    async readThread(threadId) {
      const [messages, changes] = await Promise.all([
        orEmpty(async () => db.chatMessages.where(inThread(threadId)).toArray()),
        orEmpty(async () => db.chatChanges.where(inThread(threadId)).toArray()),
      ])
      return {
        messages: messages.map((r) => r.message).sort((a, b) => a.createdAt - b.createdAt),
        changes: changes.map((r) => r.change).sort((a, b) => a.updatedAt - b.updatedAt),
      }
    },
    async saveMessage(message) {
      await db.chatMessages.put({ id: message.id, projectId, taskId: message.taskId, message })
    },
    async saveChange(change) {
      await db.chatChanges.put({ id: change.id, projectId, taskId: change.taskId, change })
    },
    async saveImage(_threadId, imageId, image) {
      await db.chatImages.put({ id: imageId, mediaType: image.mediaType, data: image.data })
    },
    async readImage(_threadId, imageId) {
      const row = await db.chatImages.get(imageId)
      if (!row) throw new Error('screenshot not found in this browser')
      return { mediaType: row.mediaType, data: row.data }
    },
    async listChanges() {
      const rows = await db.chatChanges.where({ projectId }).toArray()
      return rows.map((r) => r.change).sort((a, b) => a.updatedAt - b.updatedAt)
    },
    async listThreads() {
      const threads = new Map<string, ChatMessage[]>()
      for (const { message } of await db.chatMessages.where({ projectId }).toArray()) {
        if (!isChatThreadId(message.taskId)) continue
        threads.set(message.taskId, [...(threads.get(message.taskId) ?? []), message])
      }
      return [...threads]
        .map(([id, messages]): ChatThreadSummary => {
          messages.sort((a, b) => a.createdAt - b.createdAt)
          return { id, title: titleOf(messages), updatedAt: messages[messages.length - 1].createdAt, messageCount: messages.length }
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_THREADS_LISTED)
    },
  }
}
