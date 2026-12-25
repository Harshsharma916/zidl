import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { PROJECT_THREAD_ID } from '@common/chat'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useBridgeRun } from '@/components/DevScribePanel/modules/Chat/hooks/useBridgeRun'
import type { ChatChange, ChatMessage } from '@common/chat'
import { createTask } from '@common/session'
import type { Pin } from '@common/session'
import { writeBridgeToken } from '@/utils/bridge'
import { observeRepo } from '@/utils/aiSettings'
import { writeSession } from '@/utils/bridgeSession'
import { resetConsoleErrors } from '@/utils/consoleErrors'
import { sseStream } from './helpers/sse'
import { writeSlice } from '@/utils/store'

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

function mockSse(chunks: string[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(sseStream(chunks))))
}

function mount(t: ReturnType<typeof thread> = thread(), shareConsole = false) {
  const hook = renderHook(() =>
    useBridgeRun({ thread: t, task, threadId: PROJECT_THREAD_ID, authorId: 'usr_1', authorName: 'Ann', shareConsole }),
  )
  return { ...hook, t }
}

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`

beforeEach(() => {
  localStorage.clear()
  writeBridgeToken('tok')
  // /health always tells the panel which repo the bridge serves; sessions are
  // keyed by it, so the tests start from the same footing a real run does.
  observeRepo('/repo')
  // The collector is a module singleton. Without this a test could pass only
  // because an earlier one had installed it — which is exactly what happened.
  resetConsoleErrors()
})
afterEach(() => vi.unstubAllGlobals())

describe('useBridgeRun', () => {
  it('saves the question, streams text and tool events, and saves the reply', async () => {
    mockSse([
      line({ type: 'system', subtype: 'init', session_id: 's1' }),
      line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] } }),
      line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'file contents' }] } }),
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'Fixed it' }] } }),
      line({ type: 'result', subtype: 'success', session_id: 's1' }),
      line({ type: 'zidl_done', code: 0 }),
    ])
    const { result, t } = mount()
    await act(async () => result.current.send('fix the button'))
    await waitFor(() => expect(result.current.running).toBe(false))

    const [question, answer] = t.messages
    expect(question).toMatchObject({ role: 'user', authorName: 'Ann', parts: [{ type: 'text', text: 'fix the button' }] })
    expect(answer).toMatchObject({ role: 'assistant', provider: 'claude-code' })
    expect(answer.parts).toEqual([
      { type: 'tool', name: 'Read', summary: 'Read', isError: false },
      { type: 'text', text: 'Fixed it' },
    ])
    expect(result.current.error).toBeNull()
  })

  it('shows a running step while a tool call is in flight, and clears steps once the turn ends', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(
                encoder.encode(line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'search', input: {} }] } })),
              )
              await held
              controller.enqueue(
                encoder.encode(line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } })),
              )
              controller.enqueue(encoder.encode(line({ type: 'zidl_done', code: 0 })))
              controller.close()
            },
          }),
        )
      }),
    )
    const { result } = mount()
    let pending: Promise<void>
    act(() => {
      pending = result.current.send('search for it')
    })
    await waitFor(() => expect(result.current.steps[0]).toMatchObject({ summary: 'search', state: 'running' }))
    release?.()
    await act(async () => pending)
    expect(result.current.steps).toEqual([])
  })

  it('marks a failed tool_result as an error step', async () => {
    mockSse([
      line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: {} }] } }),
      line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'boom', is_error: true }] } }),
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'could not edit' }] } }),
      line({ type: 'zidl_done', code: 0 }),
    ])
    const { result, t } = mount()
    await act(async () => result.current.send('edit it'))
    await waitFor(() => expect(result.current.running).toBe(false))
    const answer = t.messages.at(-1)
    expect(answer?.parts).toContainEqual({ type: 'tool', name: 'Edit', summary: 'Edit', isError: true })
  })

  it('treats a nonzero exit code as an error and saves the reply as incomplete', async () => {
    mockSse([line({ type: 'assistant', message: { content: [{ type: 'text', text: 'partial' }] } }), line({ type: 'zidl_done', code: 1 })])
    const { result, t } = mount()
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(t.messages.at(-1)).toMatchObject({ role: 'assistant', incomplete: true })
  })

  // The reported bug: Claude Code ran, exited nonzero, and the panel called it
  // an unreachable bridge — sending a real debugging session after a bridge
  // that was answering fine. The relayed exit reason is what says why.
  it('reports a nonzero exit as Claude stopping, not as an unreachable bridge', async () => {
    mockSse([
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'partial' }] } }),
      line({ type: 'zidl_done', code: 1, reason: 'Error: credit balance is too low' }),
    ])
    const { result } = mount()
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error).not.toBeNull())

    expect(result.current.error?.kind).toBe('claude_exit')
    expect(result.current.error?.message).toContain('credit balance is too low')
    expect(result.current.error?.message).not.toMatch(/could not reach/i)
  })

  it('names Claude rather than the bridge even with no reason to show', async () => {
    mockSse([line({ type: 'zidl_done', code: 2 })])
    const { result } = mount()
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error).not.toBeNull())

    expect(result.current.error?.message).toContain('exited with code 2')
    expect(result.current.error?.message).not.toMatch(/could not reach/i)
  })

  // The other half of that fix: a bridge that really is down must still say so,
  // or the correction has just moved the lie somewhere else.
  it('still reports an unreachable bridge when the fetch itself fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const { result } = mount()
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.error).not.toBeNull())

    expect(result.current.error?.kind).toBe('network')
    expect(result.current.error?.message).toMatch(/could not reach/i)
  })

  // Three sends against scripted streams, recording what each one asked for.
  function mockSseSequence(seqs: string[][]) {
    const bodies: string[] = []
    let n = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body))
        return new Response(sseStream(seqs[n++] ?? []))
      }),
    )
    return bodies
  }

  it('does not keep a session id minted by a run that failed', async () => {
    const bodies = mockSseSequence([
      [line({ type: 'system', session_id: 's-dead' }), line({ type: 'zidl_done', code: 1, reason: 'boom' })],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const { result } = mount()
    await act(async () => result.current.send('one'))
    await act(async () => result.current.send('two'))

    expect(JSON.parse(bodies[1]).sessionId).toBeUndefined()
  })

  // The reported dead end: the id was never written to disk, so every later
  // send resumed a session that did not exist and failed the same way forever.
  it('drops a session id Claude reports as gone, so the next send starts fresh', async () => {
    const bodies = mockSseSequence([
      [line({ type: 'system', session_id: 's-ghost' }), line({ type: 'zidl_done', code: 0 })],
      [line({ type: 'zidl_done', code: 1, reason: 'No conversation found with session ID: s-ghost' })],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const { result } = mount()
    await act(async () => result.current.send('one'))
    await act(async () => result.current.send('two'))
    await act(async () => result.current.send('three'))

    expect(JSON.parse(bodies[1]).sessionId).toBe('s-ghost')
    expect(JSON.parse(bodies[2]).sessionId).toBeUndefined()
  })

  // The other half: a turn that worked must still continue its conversation.
  it('resumes the session a successful run established', async () => {
    const bodies = mockSseSequence([
      [line({ type: 'system', session_id: 's-good' }), line({ type: 'zidl_done', code: 0 })],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const { result } = mount()
    await act(async () => result.current.send('one'))
    await act(async () => result.current.send('two'))

    expect(JSON.parse(bodies[1]).sessionId).toBe('s-good')
  })

  // The headline cost regression: the id lived in a ref, so every reload
  // started a new session and paid for a fresh preamble.
  it('resumes across a remount, not just within one', async () => {
    const bodies = mockSseSequence([
      [line({ type: 'system', session_id: 's-kept' }), line({ type: 'zidl_done', code: 0 })],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const first = mount()
    await act(async () => first.result.current.send('one'))
    first.unmount()

    const second = mount()
    await act(async () => second.result.current.send('two'))

    expect(JSON.parse(bodies[1]).sessionId).toBe('s-kept')
  })

  it('starts fresh once the conversation outgrows a fresh start', async () => {
    writeSession('/repo', task.id, { id: 's-huge', updatedAt: Date.now(), contextTokens: 400_001 })
    const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
    const { result } = mount()
    await act(async () => result.current.send('one'))

    expect(JSON.parse(bodies[0]).sessionId).toBeUndefined()
  })

  it('starts fresh once the prompt cache has gone cold', async () => {
    writeSession('/repo', task.id, {
      id: 's-cold',
      updatedAt: Date.now() - 2 * 60 * 60 * 1000,
      contextTokens: 10,
    })
    const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
    const { result } = mount()
    await act(async () => result.current.send('one'))

    expect(JSON.parse(bodies[0]).sessionId).toBeUndefined()
  })

  // An id belongs to one working directory. With no repo known, sending it
  // would fail the run outright; a fresh preamble is the cheaper mistake.
  it('does not resume when no repo has been observed', async () => {
    writeSlice('aiRepo', null)
    writeBridgeToken('tok')
    const bodies = mockSseSequence([
      [line({ type: 'system', session_id: 's-x' }), line({ type: 'zidl_done', code: 0 })],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const { result } = mount()
    await act(async () => result.current.send('one'))
    await act(async () => result.current.send('two'))

    expect(JSON.parse(bodies[1]).sessionId).toBeUndefined()
  })

  it('records what a resume would replay, from the result event', async () => {
    const bodies = mockSseSequence([
      [
        line({ type: 'system', session_id: 's-big' }),
        line({ type: 'result', usage: { cache_read_input_tokens: 400_000, cache_creation_input_tokens: 2_000 } }),
        line({ type: 'zidl_done', code: 0 }),
      ],
      [line({ type: 'zidl_done', code: 0 })],
    ])
    const { result } = mount()
    await act(async () => result.current.send('one'))
    await act(async () => result.current.send('two'))

    // 402,000 replayed tokens is past the point where resuming pays.
    expect(JSON.parse(bodies[1]).sessionId).toBeUndefined()
  })

  // Claude Code cannot call the task_context tool the BYOK path relies on, so
  // without this it was handed an instruction with no task and no file.
  describe('task context', () => {
    const pinned = () =>
      createTask({
        route: '/cart',
        title: 'Buy button broken',
        description: 'Nothing happens on click.',
        pin: { locator: 'button', locatorMethod: 'css', xNorm: 0, yNorm: 0, captureW: 1, captureH: 1,
               detectedFile: 'src/Cart.tsx', detectedLine: 42 } as Pin,
      })

    it('leads a new conversation with the task, file and description', async () => {
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = mount()
      const task = pinned()
      await act(async () => result.current.send('make it smaller', task))

      const sent = JSON.parse(bodies[0]).prompt as string
      expect(sent).toContain('Zidl task: Buy button broken')
      expect(sent).toContain('File: src/Cart.tsx:42')
      expect(sent).toContain('Description: Nothing happens on click.')
      expect(sent.endsWith('make it smaller')).toBe(true)
    })

    // The header is for the model, not the reader: the thread shows what was
    // actually typed.
    it('stores the typed words in the thread, not the header', async () => {
      mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result, t } = mount()
      await act(async () => result.current.send('make it smaller', pinned()))

      expect(t.messages[0]).toMatchObject({ role: 'user', parts: [{ type: 'text', text: 'make it smaller' }] })
    })

    it('carries the pinned element and the console errors too', async () => {
      document.body.innerHTML = '<button id="buy">Buy</button>'
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = mount(thread(), true)
      // The collector goes in when the panel mounts, so the error has to come
      // after it — which is also the only order a real page can produce.
      console.error('Uncaught TypeError: cannot read x')
      const task = createTask({
        route: '/cart',
        title: 'Buy button broken',
        pin: { locator: 'button', locatorMethod: 'css', cssPath: '#buy', xNorm: 0, yNorm: 0,
               captureW: 1, captureH: 1 } as Pin,
      })
      await act(async () => result.current.send('fix it', task))

      const sent = JSON.parse(bodies[0]).prompt as string
      expect(sent).toContain('<button id="buy">Buy</button>')
      expect(sent).toContain('Uncaught TypeError: cannot read x')
    })

    it('leaves the console errors out until the reader shares them', async () => {
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = mount()
      console.error('Uncaught TypeError: cannot read x')
      await act(async () => result.current.send('fix it', pinned()))

      const sent = JSON.parse(bodies[0]).prompt as string
      expect(sent).not.toContain('cannot read x')
      expect(sent).not.toContain('Recent console errors')
    })

    it('does not repeat itself once the conversation is resumed', async () => {
      const bodies = mockSseSequence([
        [line({ type: 'system', session_id: 's-ctx' }), line({ type: 'zidl_done', code: 0 })],
        [line({ type: 'zidl_done', code: 0 })],
      ])
      const { result } = mount()
      const task = pinned()
      await act(async () => result.current.send('one', task))
      await act(async () => result.current.send('two', task))

      expect(JSON.parse(bodies[0]).prompt).toContain('Zidl task:')
      expect(JSON.parse(bodies[1]).prompt).toBe('Tester is now on route: /\n\ntwo')
      expect(JSON.parse(bodies[1]).sessionId).toBe('s-ctx')
    })
  })

  // A retired session used to take the conversation with it. The digest is what
  // makes that retirement lossless.
  describe('carrying the conversation into a fresh session', () => {
    const said = (role: 'user' | 'assistant', text: string): ChatMessage => ({
      id: `m-${role}-${text}`,
      taskId: task.id,
      role,
      createdAt: 0,
      parts: [{ type: 'text', text }],
    })

    it('re-seeds a new session with what was said before', async () => {
      const t = thread()
      t.messages.push(said('user', 'make the header red'), said('assistant', 'done, in Header.tsx'))
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = renderHook(() => useBridgeRun({ thread: t, task, threadId: PROJECT_THREAD_ID, authorId: 'u', authorName: 'A', shareConsole: false }))
      await act(async () => result.current.send('now the footer'))

      const sent = JSON.parse(bodies[0]).prompt as string
      expect(sent).toContain('Earlier in this conversation:')
      expect(sent).toContain('You: make the header red')
      expect(sent).toContain('Claude: done, in Header.tsx')
    })

    // The prompt is built before the question is added to the thread; if that
    // order ever flips, every send quotes itself back.
    it('does not quote the message being sent back at itself', async () => {
      const t = thread()
      t.messages.push(said('user', 'make the header red'))
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = renderHook(() => useBridgeRun({ thread: t, task, threadId: PROJECT_THREAD_ID, authorId: 'u', authorName: 'A', shareConsole: false }))
      await act(async () => result.current.send('now the footer'))

      const sent = JSON.parse(bodies[0]).prompt as string
      // Presence first: without it this passed with the digest deleted, since
      // one occurrence is also what you get when nothing is carried at all.
      expect(sent).toContain('Earlier in this conversation:')
      expect(sent).toContain('You: make the header red')
      expect(sent.match(/now the footer/g)).toHaveLength(1)
    })

    // Right after New chat the hook still holds the old thread until the fetch lands.
    it('carries nothing from another thread into a new chat', async () => {
      const t = thread()
      t.messages.push({ ...said('user', 'the old chat'), taskId: '_chat_old' })
      const bodies = mockSseSequence([[line({ type: 'zidl_done', code: 0 })]])
      const { result } = renderHook(() => useBridgeRun({ thread: t, task: null, threadId: '_chat_new', authorId: 'u', authorName: 'A', shareConsole: false }))
      await act(async () => result.current.send('fresh start'))

      const sent = JSON.parse(bodies[0]).prompt as string
      expect(sent).not.toContain('Earlier in this conversation:')
      expect(sent).not.toContain('the old chat')
    })

    // A resumed session already holds every word of it.
    it('sends no digest once the session is resumed', async () => {
      const t = thread()
      const bodies = mockSseSequence([
        [line({ type: 'system', session_id: 's-live' }), line({ type: 'zidl_done', code: 0 })],
        [line({ type: 'zidl_done', code: 0 })],
      ])
      const { result } = renderHook(() => useBridgeRun({ thread: t, task, threadId: PROJECT_THREAD_ID, authorId: 'u', authorName: 'A', shareConsole: false }))
      await act(async () => result.current.send('one'))
      t.messages.push(said('assistant', 'did the thing'))
      await act(async () => result.current.send('two'))

      expect(JSON.parse(bodies[1]).sessionId).toBe('s-live')
      expect(JSON.parse(bodies[1]).prompt).toBe('Tester is now on route: /\n\ntwo')
    })
  })

  // saveAnswer used to append all the text after all the tool parts, so a
  // reply rendered above calls that ran before it.
  it('records text where it happened, not all at the end', async () => {
    mockSse([
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'looking' }] } }),
      line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'src/Cart.tsx' } }] } }),
      line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }),
      line({ type: 'assistant', message: { content: [{ type: 'text', text: 'done' }] } }),
      line({ type: 'zidl_done', code: 0 }),
    ])
    const { result, t } = mount()
    await act(async () => result.current.send('fix'))
    await waitFor(() => expect(result.current.running).toBe(false))

    expect(t.messages.at(-1)?.parts).toEqual([
      { type: 'text', text: 'looking' },
      { type: 'tool', name: 'Read', summary: 'Read Cart.tsx', isError: false },
      { type: 'text', text: 'done' },
    ])
  })

  it('reports a bridge error when there is no saved token', async () => {
    writeBridgeToken(null)
    mockSse([line({ type: 'zidl_done', code: 0 })])
    const { result } = mount()
    await act(async () => result.current.send('fix'))
    expect(result.current.error).not.toBeNull()
  })

  it('stop() aborts the run without surfacing an error', async () => {
    // The fake stream enqueues one event and then leaves its next read()
    // pending, exactly like a real in-flight fetch — so aborting the signal
    // is what has to end it, not the stream closing on its own. An object
    // wrapper (not a bare `let`) avoids TS narrowing the captured signal to
    // `never` across the closure — see the identical note in useAgentRun.test.
    const captured: { signal: AbortSignal | null } = { signal: null }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        captured.signal = init.signal ?? null
        const encoder = new TextEncoder()
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(line({ type: 'assistant', message: { content: [{ type: 'text', text: 'partial' }] } })))
            init.signal?.addEventListener('abort', () => {
              controller.error(new DOMException('aborted', 'AbortError'))
            })
          },
        })
        return new Response(stream)
      }),
    )
    const { result, t } = mount()
    let pending: Promise<void>
    act(() => {
      pending = result.current.send('fix')
    })
    await waitFor(() => expect(captured.signal).not.toBeNull())
    await waitFor(() => expect(result.current.streamingText).toBe('partial'))
    act(() => result.current.stop())
    expect(captured.signal?.aborted).toBe(true)
    await act(async () => pending)
    expect(result.current.error).toBeNull()
    const answer = t.messages.find((m) => m.role === 'assistant')
    expect(answer).toMatchObject({ incomplete: true, parts: [{ type: 'text', text: 'partial' }] })
  })
})

describe('useBridgeRun screenshots', () => {
  const SHOT = { mediaType: 'image/png' as const, dataUrl: 'data:image/png;base64,QUJD', bytes: 3, width: 1, height: 1 }

  it('sends the screenshot to the bridge and keeps it in the thread', async () => {
    const bodies: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body))
        return new Response(sseStream([line({ type: 'zidl_done', code: 0 })]))
      }),
    )
    const { result, t } = mount()
    await act(async () => result.current.send('what is wrong here', task, SHOT))

    expect(JSON.parse(bodies[0]).images).toEqual([{ mediaType: 'image/png', data: 'QUJD' }])
    expect(t.messages[0].parts).toEqual([
      { type: 'image', mediaType: 'image/png', imageId: expect.any(String) },
      { type: 'text', text: 'what is wrong here' },
    ])
  })

  it('sends no images field without a screenshot', async () => {
    const bodies: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body))
        return new Response(sseStream([line({ type: 'zidl_done', code: 0 })]))
      }),
    )
    const { result } = mount()
    await act(async () => result.current.send('hi', task))
    expect(JSON.parse(bodies[0])).not.toHaveProperty('images')
  })
})
