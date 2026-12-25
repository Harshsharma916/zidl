import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PROJECT_THREAD_ID } from '@common/chat'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useAgentRun } from '@/components/DevScribePanel/modules/Chat/hooks/useAgentRun'
import type { AgentGlobal } from '@/agent/global'
import type { ChatChange, ChatMessage } from '@common/chat'
import { createTask } from '@common/session'
import { __resetForTests } from '@/utils/workspaceStore'

const task = createTask({ route: '/cart', title: 'Buy button broken' })

function thread() {
  const messages: ChatMessage[] = []
  const changes: ChatChange[] = []
  return {
    messages,
    changes,
    status: 'ready' as const,
    unsaved: [],
    upsertMessage: vi.fn((m: ChatMessage) => messages.push(m)),
    upsertChange: vi.fn((c: ChatChange) => changes.push(c)),
    reload: vi.fn(),
  }
}

function agent(over: Partial<AgentGlobal> = {}): AgentGlobal {
  return {
    runAgent: vi.fn(async ({ onEvent }: any) => {
      onEvent({ type: 'text', delta: 'Fixed ' })
      onEvent({ type: 'tool_started', call: { id: 'c1', name: 'read_file', input: {} } })
      onEvent({
        type: 'tool_finished',
        call: { id: 'c1', name: 'read_file', input: {} },
        outcome: { result: 'x', isError: false, summary: 'Read Cart.tsx' },
      })
      onEvent({ type: 'text', delta: 'it' })
      return { history: [], stop: 'end', usage: { input: 1, output: 1 } }
    }),
    createProvider: vi.fn(() => ({ id: 'openai', listModels: async () => [], streamTurn: async function* () {} })),
    createWorkspace: vi.fn(() => ({}) as never),
    memoryBackend: vi.fn(() => ({}) as never),
    directoryBackend: vi.fn(() => ({}) as never),
    revertFile: vi.fn(),
    currentChange: vi.fn(),
    runTool: vi.fn(async () => ({ result: '', isError: false, summary: '' })),
    toolSpecs: [],
    buildTaskContext: vi.fn(() => '{}'),
    systemPrompt: vi.fn(() => 'S'),
    recentConsoleErrors: () => [],
    ...over,
  } as unknown as AgentGlobal
}

function mount(over: { agent?: AgentGlobal; t?: ReturnType<typeof thread>; shareConsole?: boolean } = {}) {
  const t = over.t ?? thread()
  const a = over.agent ?? agent()
  const hook = renderHook(() =>
    useAgentRun({
      thread: t,
      task,
      threadId: PROJECT_THREAD_ID,
      provider: 'openai',
      model: 'gpt-x',
      apiKey: 'sk-test',
      source: { kind: 'memory', files: { 'src/App.tsx': 'x' } },
      supportsImages: false,
      shareConsole: over.shareConsole ?? false,
      authorId: 'usr_1',
      authorName: 'Ann',
      loadAgent: async () => a,
    }),
  )
  return { ...hook, t, a }
}

beforeEach(() => __resetForTests())

describe('useAgentRun', () => {
  it('saves the question, streams the reply, and saves it when the turn ends', async () => {
    const { result, t } = mount()
    await act(async () => result.current.send('fix the label'))
    await waitFor(() => expect(result.current.running).toBe(false))

    const [question, answer] = t.messages
    expect(question).toMatchObject({ role: 'user', authorName: 'Ann', parts: [{ type: 'text', text: 'fix the label' }] })
    expect(answer).toMatchObject({ role: 'assistant', provider: 'openai', model: 'gpt-x' })
    expect(answer.parts).toEqual([
      { type: 'tool', name: 'read_file', summary: 'Read Cart.tsx', isError: false },
      { type: 'text', text: 'Fixed it' },
    ])
  })

  it('shows tool steps while the turn runs', async () => {
    // Held open deliberately: a bare setTimeout(0) can settle before waitFor's
    // first poll (steps clear on completion now — see the duplicate-steps
    // fix), which would make this pass without ever observing the running
    // state. Resolving it ourselves, after asserting, closes that race.
    let finishTurn: (() => void) | undefined
    const a = agent({
      runAgent: vi.fn(async ({ onEvent }: any) => {
        onEvent({ type: 'tool_started', call: { id: 'c1', name: 'search', input: {} } })
        await new Promise<void>((resolve) => {
          finishTurn = resolve
        })
        return { history: [], stop: 'end' as const, usage: { input: 0, output: 0 } }
      }),
    })
    const { result } = mount({ agent: a })
    let pending: Promise<void>
    act(() => {
      pending = result.current.send('go')
    })
    await waitFor(() => expect(result.current.steps[0]).toMatchObject({ summary: 'search', state: 'running' }))
    finishTurn?.()
    await act(async () => pending)
    // And cleared once the turn ends, not left to render alongside the
    // now-persisted message's own tool part.
    expect(result.current.steps).toEqual([])
  })

  it.each([
    [false, undefined],
    [true, ['TypeError: boom']],
  ])('hands task_context the console errors only when shared (%s)', async (shareConsole, expected) => {
    const a = agent({
      runAgent: vi.fn(async ({ runTool }: any) => {
        await runTool({ id: 'c1', name: 'task_context', input: {} })
        return { history: [], stop: 'end' as const, usage: { input: 0, output: 0 } }
      }),
      runTool: vi.fn(async (_call: unknown, env: any) => ({ result: env.taskContext(), isError: false, summary: '' })),
      recentConsoleErrors: () => ['TypeError: boom'],
    })
    const { result } = mount({ agent: a, shareConsole })
    await act(async () => result.current.send('fix'))
    expect(a.buildTaskContext).toHaveBeenCalledWith(expect.objectContaining({ currentRoute: '/' }), document, expected)
    expect(a.systemPrompt).toHaveBeenCalledWith(expect.objectContaining({ shareConsole }))
  })

  it('sends a screenshot with the message and saves it in the thread', async () => {
    const SHOT = { mediaType: 'image/jpeg' as const, dataUrl: 'data:image/jpeg;base64,QUJD', bytes: 3, width: 1, height: 1 }
    const t = thread()
    // An older screenshot in the thread is not sent again beside the new one.
    t.messages.push({
      id: 'old', taskId: task.id, role: 'user', createdAt: 0,
      parts: [{ type: 'image', mediaType: 'image/png', imageId: 'old-img' }, { type: 'text', text: 'before' }],
    })
    const { result, a } = mount({ t })
    await act(async () => result.current.send('and now?', task, SHOT))

    const history = (a.runAgent as ReturnType<typeof vi.fn>).mock.calls[0][0].history
    expect(history[0]).toEqual({ role: 'user', text: '[screenshot shared earlier]\n\nbefore' })
    expect(history[history.length - 1]).toEqual({
      role: 'user', text: 'and now?', image: { mediaType: 'image/jpeg', dataBase64: 'QUJD' },
    })
    // The thread names the screenshot; its bytes wait in the page to be uploaded.
    const [imagePart, textPart] = t.messages[1].parts
    expect(imagePart).toEqual({ type: 'image', mediaType: 'image/jpeg', imageId: expect.any(String) })
    expect(textPart).toEqual({ type: 'text', text: 'and now?' })
    const { cachedImage } = await import('@/components/DevScribePanel/modules/Chat/chatImage')
    expect(cachedImage((imagePart as { imageId: string }).imageId)).toEqual({ mediaType: 'image/jpeg', data: 'QUJD' })
  })

  it('fetches the thread\'s latest screenshot, after a reload, to send it again', async () => {
    const { __resetImageCache, rememberImage } = await import('@/components/DevScribePanel/modules/Chat/chatImage')
    __resetImageCache()
    const t = thread()
    t.messages.push({
      id: 'old', taskId: task.id, role: 'user', createdAt: 0,
      parts: [{ type: 'image', mediaType: 'image/png', imageId: 'saved-img' }, { type: 'text', text: 'this' }],
    })
    const ensureImage = vi.fn(async (part: { imageId: string }) => rememberImage(part.imageId, { mediaType: 'image/png', data: 'U0FWRUQ=' }))
    const a = agent()
    const hook = renderHook(() =>
      useAgentRun({
        thread: t, task, threadId: PROJECT_THREAD_ID, provider: 'openai', model: 'gpt-x', apiKey: 'sk', source: null, supportsImages: true,
        shareConsole: false, loadAgent: async () => a, ensureImage,
      }),
    )
    await act(async () => hook.result.current.send('still broken?', task))

    expect(ensureImage).toHaveBeenCalledWith({ type: 'image', mediaType: 'image/png', imageId: 'saved-img' }, task.id)
    const history = (a.runAgent as ReturnType<typeof vi.fn>).mock.calls[0][0].history
    expect(history[0]).toEqual({ role: 'user', text: 'this', image: { mediaType: 'image/png', dataBase64: 'U0FWRUQ=' } })
  })

  it('records each changed file on the thread', async () => {
    const a = agent({
      runAgent: vi.fn(async ({ runTool }: any) => {
        await runTool({ id: 'c1', name: 'replace_in_file', input: {} })
        return { history: [], stop: 'end' as const, usage: { input: 0, output: 0 } }
      }),
      runTool: vi.fn(async (_call: unknown, env: any) => {
        await env.onChange({ path: 'src/App.tsx', added: 1, removed: 1, diff: '-a\n+b\n' })
        return { result: 'ok', isError: false, summary: 'Edited src/App.tsx +1 -1' }
      }),
    })
    const { result, t } = mount({ agent: a })
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(t.changes).toHaveLength(1))
    expect(t.changes[0]).toMatchObject({ path: 'src/App.tsx', status: 'applied', added: 1, removed: 1 })
  })

  it('saves a partial reply as incomplete and surfaces the error', async () => {
    const a = agent({
      runAgent: vi.fn(async ({ onEvent }: any) => {
        onEvent({ type: 'text', delta: 'half' })
        throw Object.assign(new Error('key rejected'), {
          name: 'AgentRunError',
          error: { name: 'ProviderError', kind: 'auth', message: 'key rejected' },
          history: [],
        })
      }),
    })
    const { result, t } = mount({ agent: a })
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error?.action).toBe('settings'))
    expect(t.messages.at(-1)).toMatchObject({ role: 'assistant', incomplete: true })
  })

  it('offers Continue when the loop hits the step cap', async () => {
    const a = agent({
      runAgent: vi.fn(async () => ({ history: [], stop: 'max_steps' as const, usage: { input: 0, output: 0 } })),
    })
    const { result } = mount({ agent: a })
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error?.action).toBe('continue'))
  })

  it('stop() aborts the run', async () => {
    // stop() has to reach the controller while the run is still in flight —
    // calling it after send() has already settled proves nothing, since
    // abort.current is cleared by then. Held open the same way as the tool
    // steps test, so stop() is called mid-run rather than post hoc.
    const captured: { signal: AbortSignal | null } = { signal: null }
    let finishTurn: (() => void) | undefined
    const a = agent({
      runAgent: vi.fn(async ({ signal, onEvent }: any) => {
        captured.signal = signal
        onEvent({ type: 'text', delta: 'partial' })
        await new Promise<void>((resolve) => {
          finishTurn = resolve
        })
        return { history: [], stop: 'aborted' as const, usage: { input: 0, output: 0 } }
      }),
    })
    const { result, t } = mount({ agent: a })
    let pending: Promise<void>
    act(() => {
      pending = result.current.send('fix')
    })
    await waitFor(() => expect(captured.signal).not.toBeNull())
    act(() => result.current.stop())
    expect(captured.signal?.aborted).toBe(true)
    finishTurn?.()
    await act(async () => pending)
    // The partial reply is persisted exactly once, not lost and not doubled.
    expect(t.messages.filter((m) => m.role === 'assistant')).toHaveLength(1)
  })
})
