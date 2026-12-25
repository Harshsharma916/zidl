import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import * as chatApi from '@/utils/chatApi'
import { useChatThread } from '@/components/DevScribePanel/modules/Chat/hooks/useChatThread'
import { remoteChatStore, type ChatStore } from '@/utils/chatStore'
import { PROJECT_THREAD_ID, type ChatMessage } from '@common/chat'

const storeFor = (projectId: string) => remoteChatStore({ apiBase: 'http://api.test', zidlKey: 'zk_1', projectId })
const P1 = storeFor('p1')

const message = (id: string, text: string): ChatMessage => ({
  id, taskId: 't1', role: 'user', createdAt: 1, parts: [{ type: 'text', text }],
})

const mount = (taskId = 't1') =>
  renderHook(({ task }: { task: string }) => useChatThread({ store: P1, threadId: task }), {
    initialProps: { task: taskId },
  })

beforeEach(() => {
  vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [message('m0', 'existing')], changes: [] })
  vi.spyOn(chatApi, 'putChatMessage').mockResolvedValue(undefined)
  vi.spyOn(chatApi, 'putChatChange').mockResolvedValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('useChatThread', () => {
  it('loads a project-level thread that belongs to no task', async () => {
    renderHook(() =>
      useChatThread({ store: P1, threadId: PROJECT_THREAD_ID }),
    )
    await waitFor(() =>
      expect(chatApi.fetchChat).toHaveBeenCalledWith('http://api.test', 'zk_1', 'p1', PROJECT_THREAD_ID),
    )
  })

  // No project means no account to persist to: the hook stays empty and quiet
  // rather than erroring, and ChatPanel treats that as the in-memory mode.
  it('stays idle with no project, whatever the thread id', () => {
    const { result } = renderHook(() =>
      useChatThread({ store: null, threadId: PROJECT_THREAD_ID }),
    )
    expect(result.current.status).toBe('idle')
    expect(chatApi.fetchChat).not.toHaveBeenCalled()
  })

  // The fetch that started before the message was sent must not answer for a
  // moment that is already in the past.
  it('keeps a message sent while the history was still loading', async () => {
    let settleFetch: (t: { messages: ChatMessage[]; changes: never[] }) => void = () => {}
    vi.mocked(chatApi.fetchChat).mockImplementation(
      () => new Promise((resolve) => { settleFetch = resolve as typeof settleFetch }),
    )
    const { result } = mount()
    const mine = message('m1', 'hello')
    act(() => result.current.upsertMessage(mine))
    expect(result.current.messages).toHaveLength(1)

    // The server answers with the history as it was before the PUT landed.
    await act(async () => settleFetch({ messages: [], changes: [] }))

    expect(result.current.messages.map((m) => m.id)).toEqual(['m1'])
  })

  // A row the server really does know about must not be resurrected from a
  // stale local copy — only rows still in flight are protected.
  it('takes the server history for rows that have settled', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m0'])
  })

  // The project arrives moments after the first message. Without a flush that
  // message lives only in memory and is gone for good on reload.
  it('saves what was typed before the project existed, once it does', async () => {
    const { result, rerender } = renderHook(
      ({ store }: { store: ChatStore | null }) => useChatThread({ store, threadId: 't1' }),
      { initialProps: { store: null as ChatStore | null } },
    )
    act(() => result.current.upsertMessage(message('m1', 'hello')))
    expect(chatApi.putChatMessage).not.toHaveBeenCalled()

    rerender({ store: P1 })

    await waitFor(() => expect(chatApi.putChatMessage).toHaveBeenCalledTimes(1))
    expect(vi.mocked(chatApi.putChatMessage).mock.calls[0][3].id).toBe('m1')
  })

  it('loads the thread for the task', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m0'])
  })

  it('shows a new message immediately and saves it', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => result.current.upsertMessage(message('m1', 'new')))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m0', 'm1'])
    await waitFor(() => expect(chatApi.putChatMessage).toHaveBeenCalled())
    expect(result.current.unsaved).toEqual([])
  })

  it('replaces a message with the same id rather than appending', async () => {
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => result.current.upsertMessage(message('m1', 'first')))
    await act(async () => result.current.upsertMessage(message('m1', 'second')))
    expect(result.current.messages).toHaveLength(2)
    expect(result.current.messages[1].parts[0]).toEqual({ type: 'text', text: 'second' })
  })

  it('marks a failed save unsaved and clears it on a later retry', async () => {
    vi.useFakeTimers()
    vi.spyOn(chatApi, 'putChatMessage').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    const { result } = mount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => result.current.upsertMessage(message('m1', 'new')))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.unsaved).toEqual(['m1'])
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(result.current.unsaved).toEqual([])
    vi.useRealTimers()
  })

  it('resends the latest version, not a stale closure, when the drain timer fires', async () => {
    vi.useFakeTimers()
    const calls: string[] = []
    let resolveV2: (() => void) | undefined
    vi.spyOn(chatApi, 'putChatMessage').mockImplementation((_apiBase, _zidlKey, _projectId, message) => {
      const text = (message.parts[0] as { type: 'text'; text: string }).text
      calls.push(text)
      if (text === 'v1') return Promise.reject(new Error('offline'))
      return new Promise<void>((resolve) => {
        resolveV2 = resolve
      })
    })
    const { result } = mount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    // First save fails and is recorded unsaved.
    await act(async () => result.current.upsertMessage(message('m1', 'v1')))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.unsaved).toEqual(['m1'])
    // A second save for the same id is dispatched while the first is still settling logic-wise;
    // its request is still in flight (unresolved) when the drain timer fires.
    await act(async () => result.current.upsertMessage(message('m1', 'v2')))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    // The drain must never resend the stale v1 closure.
    expect(calls.filter((t) => t === 'v1')).toHaveLength(1)
    expect(calls[calls.length - 1]).toBe('v2')
    await act(async () => {
      resolveV2?.()
      await vi.advanceTimersByTimeAsync(0)
    })
    vi.useRealTimers()
  })

  it('does not resurrect a superseded attempt that settles late', async () => {
    let rejectV1: ((err: unknown) => void) | undefined
    vi.spyOn(chatApi, 'putChatMessage').mockImplementation((_apiBase, _zidlKey, _projectId, message) => {
      const text = (message.parts[0] as { type: 'text'; text: string }).text
      if (text === 'v1') {
        return new Promise<void>((_resolve, reject) => {
          rejectV1 = reject
        })
      }
      return Promise.resolve()
    })
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    // v1 dispatched but stays in flight.
    await act(async () => result.current.upsertMessage(message('m1', 'v1')))
    // v2 supersedes it and succeeds immediately.
    await act(async () => result.current.upsertMessage(message('m1', 'v2')))
    expect(result.current.unsaved).toEqual([])
    // v1 finally settles (fails) after being superseded — it must not re-add the row.
    await act(async () => {
      rejectV1?.(new Error('late'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(result.current.unsaved).toEqual([])
  })

  it('reloads when the task changes', async () => {
    const { result, rerender } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    vi.mocked(chatApi.fetchChat).mockResolvedValue({ messages: [message('m9', 'other task')], changes: [] })
    rerender({ task: 't2' })
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual(['m9']))
  })

  it('reports an error when the thread cannot be read', async () => {
    vi.mocked(chatApi.fetchChat).mockRejectedValue(new Error('down'))
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('error'))
  })

  // reload() had zero production callers — prove it actually recovers
  // a thread stuck in 'error' rather than leaving Retry with nothing to call.
  it('reload() lets a failed thread recover', async () => {
    vi.mocked(chatApi.fetchChat).mockRejectedValueOnce(new Error('down'))
    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('error'))
    vi.mocked(chatApi.fetchChat).mockResolvedValue({ messages: [message('m0', 'existing')], changes: [] })
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.messages.map((m) => m.id)).toEqual(['m0'])
  })

  // A failed save's retry ledger (`unsaved`/`pending`) was never scoped
  // to the task that queued it, so switching tasks left "Not saved yet"
  // banner attached to the wrong conversation forever.
  it('clears a stuck unsaved ledger when the task changes, rather than carrying it to the new one', async () => {
    vi.useFakeTimers()
    vi.spyOn(chatApi, 'putChatMessage').mockRejectedValue(new Error('offline'))
    const { result, rerender } = mount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => result.current.upsertMessage(message('m1', 'new')))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.unsaved).toEqual(['m1'])

    vi.mocked(chatApi.fetchChat).mockResolvedValue({ messages: [], changes: [] })
    rerender({ task: 't2' })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(result.current.unsaved).toEqual([])

    // And the drain timer must not resurrect task t1's failed save either.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(result.current.unsaved).toEqual([])
    vi.useRealTimers()
  })
})

describe('useChatThread screenshots', () => {
  it('uploads a message\'s screenshot before the message that names it', async () => {
    const { rememberImage } = await import('@/components/DevScribePanel/modules/Chat/chatImage')
    rememberImage('img-1', { mediaType: 'image/png', data: 'QUJD' })
    const order: string[] = []
    vi.spyOn(chatApi, 'putChatImage').mockImplementation(async () => void order.push('image'))
    vi.mocked(chatApi.putChatMessage).mockImplementation(async () => void order.push('message'))

    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() =>
      result.current.upsertMessage({
        id: 'm1', taskId: 't1', role: 'user', createdAt: 2,
        parts: [{ type: 'image', mediaType: 'image/png', imageId: 'img-1' }, { type: 'text', text: 'see' }],
      }),
    )
    await waitFor(() => expect(order).toEqual(['image', 'message']))
    expect(chatApi.putChatImage).toHaveBeenCalledWith('http://api.test', 'zk_1', 'p1', 't1', 'img-1', {
      mediaType: 'image/png',
      data: 'QUJD',
    })
  })

  it('does not save the message when its screenshot did not upload, and retries both', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { rememberImage } = await import('@/components/DevScribePanel/modules/Chat/chatImage')
    rememberImage('img-2', { mediaType: 'image/png', data: 'QUJD' })
    const put = vi.spyOn(chatApi, 'putChatImage').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)

    const { result } = mount()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() =>
      result.current.upsertMessage({
        id: 'm2', taskId: 't1', role: 'user', createdAt: 2,
        parts: [{ type: 'image', mediaType: 'image/png', imageId: 'img-2' }],
      }),
    )
    await waitFor(() => expect(result.current.unsaved).toEqual(['m2']))
    expect(chatApi.putChatMessage).not.toHaveBeenCalled()

    await act(async () => void vi.advanceTimersByTime(5000))
    await waitFor(() => expect(result.current.unsaved).toEqual([]))
    expect(put).toHaveBeenCalledTimes(2)
    expect(chatApi.putChatMessage).toHaveBeenCalledTimes(1)
  })

  it('keeps a message the browser had no room to store, and says so', async () => {
    const full = { ...P1, saveMessage: async () => { throw new DOMException('full', 'QuotaExceededError') } }
    const { result } = renderHook(() => useChatThread({ store: full, threadId: 't1' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => result.current.upsertMessage(message('m1', 'big')))
    expect(result.current.messages.map((m) => m.id)).toContain('m1')
    await waitFor(() => expect(result.current.unsaved).toEqual(['m1']))
  })
})
