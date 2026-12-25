import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchChat, fetchChatThreads, putChatChange, putChatMessage } from '@/utils/chatApi'
import type { ChatChange, ChatMessage } from '@common/chat'

const message: ChatMessage = { id: 'm1', taskId: 't1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'hi' }] }
const change: ChatChange = {
  id: 'chg_1', taskId: 't1', path: 'src/App.tsx', added: 1, removed: 0, status: 'applied', machineId: 'mc1', updatedAt: 2,
}

afterEach(() => vi.restoreAllMocks())

describe('chat api', () => {
  it('fetchChatThreads reads the threads list', async () => {
    const row = { id: '_chat_a', title: 'hi', updatedAt: 3, messageCount: 2 }
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ threads: [row] }), { status: 200 }))
    expect(await fetchChatThreads('http://api.test', 'zk_1', 'p1')).toEqual([row])
    expect(spy.mock.calls[0][0]).toBe('http://api.test/api/projects/p1/chat/threads')
    spy.mockResolvedValue(new Response(JSON.stringify({ threads: 'nope' }), { status: 200 }))
    expect(await fetchChatThreads('http://api.test', 'zk_1', 'p1')).toEqual([])
    spy.mockResolvedValue(new Response('{}', { status: 404 }))
    await expect(fetchChatThreads('http://api.test', 'zk_1', 'p1')).rejects.toThrow()
  })

  it('reads a thread', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ messages: [message], changes: [change] }), { status: 200 }))
    expect(await fetchChat('http://api.test', 'zk_1', 'p1', 't1')).toEqual({ messages: [message], changes: [change] })
    expect(spy.mock.calls[0][0]).toBe('http://api.test/api/projects/p1/tasks/t1/chat')
    expect((spy.mock.calls[0][1]?.headers as Record<string, string>)['x-zidl-activation']).toBe('zk_1')
  })

  it('puts a message and a change at their own urls', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }))
    await putChatMessage('http://api.test', 'zk_1', 'p1', message)
    await putChatChange('http://api.test', 'zk_1', 'p1', change)
    expect(spy.mock.calls[0][0]).toBe('http://api.test/api/projects/p1/tasks/t1/chat/messages/m1')
    expect(spy.mock.calls[1][0]).toBe('http://api.test/api/projects/p1/tasks/t1/chat/changes/chg_1')
    expect(JSON.parse(spy.mock.calls[0][1]?.body as string)).toEqual({ message })
    expect(JSON.parse(spy.mock.calls[1][1]?.body as string)).toEqual({ change })
  })

  it('throws a SyncError carrying the status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 403 }))
    await expect(fetchChat('http://api.test', 'zk_1', 'p1', 't1')).rejects.toMatchObject({ status: 403 })
  })

  it('normalises a malformed body to empty arrays instead of throwing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }))
    expect(await fetchChat('http://api.test', 'zk_1', 'p1', 't1')).toEqual({ messages: [], changes: [] })
  })
})
