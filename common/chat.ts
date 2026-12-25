import { newId } from './id'
export type ChatImageMediaType = 'image/png' | 'image/jpeg'

/** Largest base64 screenshot upload: 1 MB raw plus base64 overhead. */
export const MAX_CHAT_IMAGE_CHARS = 1_400_000

/** Image ids go into a url path, so they are plain tokens. */
export const CHAT_IMAGE_ID = /^[A-Za-z0-9_-]{1,100}$/

export type ChatPart =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string; isError?: boolean }
  | { type: 'change'; changeId: string }
  /**
   * A screenshot the reader attached. Its bytes are stored apart, under
   * `imageId`, so loading a thread stays small however many it holds.
   */
  | { type: 'image'; mediaType: ChatImageMediaType; imageId: string }

export interface ChatMessage {
  id: string
  taskId: string
  role: 'user' | 'assistant'
  createdAt: number
  authorId?: string
  authorName?: string
  provider?: string
  model?: string
  parts: ChatPart[]
  /** The stream ended before the reply finished. */
  incomplete?: boolean
}

export interface ChatChange {
  id: string
  taskId: string
  /** Repo-relative. */
  path: string
  /** Unified diff, omitted when larger than MAX_DIFF_BYTES. */
  diff?: string
  added: number
  removed: number
  status: 'applied' | 'reverted'
  /** Which browser made the edit — only that browser holds the original. */
  machineId: string
  updatedAt: number
}

export const MAX_DIFF_BYTES = 200 * 1024

/**
 * The thread id for chat that belongs to a project rather than to one task.
 * Travels in the `taskId` slot: the chat routes never resolve it against the
 * board, and task ids are random, so an underscore-prefixed literal is safe.
 */
export const PROJECT_THREAD_ID = '_project'

/** Task-less chats started with New chat: `_chat_<id>`, in the same `taskId` slot. */
export const CHAT_THREAD_PREFIX = '_chat_'

export function newChatThreadId(): string {
  return `${CHAT_THREAD_PREFIX}${newId()}`
}

/** A task-less thread: the original project thread or one started with New chat. */
export function isChatThreadId(id: string): boolean {
  return id === PROJECT_THREAD_ID || id.startsWith(CHAT_THREAD_PREFIX)
}

/** One row of Past chats. */
export interface ChatThreadSummary {
  id: string
  title: string
  updatedAt: number
  messageCount: number
}

export const MAX_THREAD_TITLE = 80
export const MAX_THREADS_LISTED = 30

/** Deterministic, url-safe id for one file's change record within a task. */
export function chatChangeId(taskId: string, path: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9747b28c
  const s = `${taskId}\u0000${path}`
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
  }
  return `chg_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}
