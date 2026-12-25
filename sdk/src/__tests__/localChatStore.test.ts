import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { MAX_THREAD_TITLE, MAX_THREADS_LISTED, PROJECT_THREAD_ID, type ChatChange, type ChatMessage } from '@common/chat'
import { db } from '@/utils/db'
import { LOCAL_PROJECT_ID } from '@/utils/chatStore'
import { localChatStore } from '@/utils/localChatStore'

const message = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id, taskId: 't1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: id }], ...over,
})
const change = (id: string, over: Partial<ChatChange> = {}): ChatChange => ({
  id, taskId: 't1', path: 'a.ts', diff: '+a', added: 1, removed: 0, status: 'applied', machineId: 'm', updatedAt: 1, ...over,
})

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})
afterEach(() => vi.restoreAllMocks())

describe('localChatStore', () => {
  it('is the one local project', () => {
    expect(LOCAL_PROJECT_ID).toBe('local')
    expect(localChatStore()).toMatchObject({ kind: 'local', projectId: 'local' })
  })

  it('reads back what was saved', async () => {
    const store = localChatStore()
    await store.saveMessage(message('m1'))
    await store.saveChange(change('c1'))
    await store.saveImage('t1', 'img1', { mediaType: 'image/png', data: 'AAAA' })
    expect(await store.readThread('t1')).toEqual({ messages: [message('m1')], changes: [change('c1')] })
    expect(await store.readImage('t1', 'img1')).toEqual({ mediaType: 'image/png', data: 'AAAA' })
  })

  it('keeps the latest version of a message saved twice', async () => {
    const store = localChatStore()
    await store.saveMessage(message('m1'))
    const second = message('m1', { parts: [{ type: 'text', text: 'second' }] })
    await store.saveMessage(second)
    expect((await store.readThread('t1')).messages).toEqual([second])
  })

  it('reads one thread, oldest first', async () => {
    const store = localChatStore()
    await store.saveMessage(message('b', { createdAt: 2 }))
    await store.saveMessage(message('a', { createdAt: 1 }))
    await store.saveMessage(message('z', { taskId: 't2' }))
    expect((await store.readThread('t1')).messages.map((m) => m.id)).toEqual(['a', 'b'])
  })

  it("lists every task's changes, oldest first", async () => {
    const store = localChatStore()
    await store.saveChange(change('c2', { taskId: 't2', updatedAt: 2 }))
    await store.saveChange(change('c1'))
    expect((await store.listChanges()).map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  it('lists task-less chats newest first, titled by the first question', async () => {
    const store = localChatStore()
    await store.saveMessage(message('task', { createdAt: 99 }))
    await store.saveMessage(message('a1', { taskId: PROJECT_THREAD_ID, createdAt: 1, parts: [{ type: 'text', text: 'x'.repeat(200) }] }))
    await store.saveMessage(message('a2', { taskId: PROJECT_THREAD_ID, createdAt: 5, role: 'assistant' }))
    await store.saveMessage(message('b1', { taskId: '_chat_b', createdAt: 9, parts: [{ type: 'image', mediaType: 'image/png', imageId: 'i' }] }))
    await store.saveMessage(message('c1', { taskId: '_chat_c', createdAt: 3, role: 'assistant' }))
    expect(await store.listThreads()).toEqual([
      { id: '_chat_b', title: 'Screenshot', updatedAt: 9, messageCount: 1 },
      { id: PROJECT_THREAD_ID, title: 'x'.repeat(MAX_THREAD_TITLE), updatedAt: 5, messageCount: 2 },
      { id: '_chat_c', title: 'Chat', updatedAt: 3, messageCount: 1 },
    ])
  })

  it('lists no more threads than the server would', async () => {
    const store = localChatStore()
    for (let i = 0; i < MAX_THREADS_LISTED + 3; i++) await store.saveMessage(message(`m${i}`, { taskId: `_chat_${i}`, createdAt: i }))
    expect(await store.listThreads()).toHaveLength(MAX_THREADS_LISTED)
  })

  it('rejects for a screenshot it does not hold', async () => {
    await expect(localChatStore().readImage('t1', 'nope')).rejects.toThrow()
  })

  // An unreadable history must not lock the composer: the chat still answers.
  it('opens empty when the browser blocks storage', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db.chatMessages, 'where').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(await localChatStore().readThread('t1')).toEqual({ messages: [], changes: [] })
  })
})
