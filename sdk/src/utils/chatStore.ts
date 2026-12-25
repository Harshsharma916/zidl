import type { ChatChange, ChatImageMediaType, ChatMessage, ChatThreadSummary } from '@common/chat'
import * as chatApi from '@/utils/chatApi'

/** The one project a panel with no Zidl key works in. */
export const LOCAL_PROJECT_ID = 'local'

export interface StoredChatImage {
  mediaType: ChatImageMediaType
  /** Base64, without the `data:` prefix. */
  data: string
}

/** Where one project's chat is kept: Zidl's server, or this browser. */
export interface ChatStore {
  readonly kind: 'remote' | 'local'
  readonly projectId: string
  readThread(threadId: string): Promise<{ messages: ChatMessage[]; changes: ChatChange[] }>
  saveMessage(message: ChatMessage): Promise<void>
  saveChange(change: ChatChange): Promise<void>
  saveImage(threadId: string, imageId: string, image: StoredChatImage): Promise<void>
  /** Rejects when the image is not held. */
  readImage(threadId: string, imageId: string): Promise<StoredChatImage>
  /** Every thread's changes, oldest first. */
  listChanges(): Promise<ChatChange[]>
  /** Task-less chats, newest first. */
  listThreads(): Promise<ChatThreadSummary[]>
}

export function remoteChatStore({
  apiBase,
  zidlKey,
  projectId,
}: {
  apiBase: string
  zidlKey: string
  projectId: string
}): ChatStore {
  return {
    kind: 'remote',
    projectId,
    readThread: (threadId) => chatApi.fetchChat(apiBase, zidlKey, projectId, threadId),
    saveMessage: (message) => chatApi.putChatMessage(apiBase, zidlKey, projectId, message),
    saveChange: (change) => chatApi.putChatChange(apiBase, zidlKey, projectId, change),
    saveImage: (threadId, imageId, image) => chatApi.putChatImage(apiBase, zidlKey, projectId, threadId, imageId, image),
    readImage: (threadId, imageId) => chatApi.fetchChatImage(apiBase, zidlKey, projectId, threadId, imageId),
    listChanges: () => chatApi.fetchProjectChanges(apiBase, zidlKey, projectId),
    listThreads: () => chatApi.fetchChatThreads(apiBase, zidlKey, projectId),
  }
}
