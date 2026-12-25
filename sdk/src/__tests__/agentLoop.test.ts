import { describe, it, expect, vi } from 'vitest'
import { AgentRunError, runAgent, type LoopEvent } from '@/agent/loop'
import { ProviderError } from '@/agent/errors'
import type { NeutralMessage, ToolCall } from '@/agent/messages'
import { fakeProvider } from './helpers/fakeProvider'

const tools = [{ name: 'read_file', description: 'read', parameters: { type: 'object', properties: {} } }]
const ask: NeutralMessage[] = [{ role: 'user', text: 'fix it' }]
const okTool = async (call: ToolCall) => ({ result: `ran ${call.name}`, isError: false, summary: `Ran ${call.name}` })

function run(provider: ReturnType<typeof fakeProvider>, over: Partial<Parameters<typeof runAgent>[0]> = {}) {
  const events: LoopEvent[] = []
  const promise = runAgent({
    provider,
    model: 'm',
    system: 'S',
    history: ask,
    tools,
    runTool: okTool,
    signal: new AbortController().signal,
    onEvent: (e) => events.push(e),
    sleep: async () => {},
    ...over,
  })
  return { promise, events }
}

describe('runAgent', () => {
  it('returns after a turn with no tool calls', async () => {
    const provider = fakeProvider([[{ type: 'text', delta: 'Done' }, { type: 'done', stop: 'end' }]])
    const { promise, events } = run(provider)
    const result = await promise
    expect(result.stop).toBe('end')
    expect(result.history.at(-1)).toMatchObject({ role: 'assistant', text: 'Done' })
    expect(events.filter((e) => e.type === 'text')).toHaveLength(1)
  })

  it('runs a tool, feeds the result back, and finishes on the next turn', async () => {
    const provider = fakeProvider([
      [{ type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } }, { type: 'done', stop: 'tool_calls' }],
      [{ type: 'text', delta: 'Fixed' }, { type: 'done', stop: 'end' }],
    ])
    const { promise, events } = run(provider)
    const result = await promise
    expect(result.stop).toBe('end')
    expect(result.history.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    expect(provider.requests[1].messages.at(-1)).toMatchObject({ role: 'tool', callId: 'c1', result: 'ran read_file' })
    expect(events.map((e) => e.type)).toContain('tool_finished')
  })

  it('runs every tool call in a turn, in order', async () => {
    const provider = fakeProvider([
      [
        { type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } },
        { type: 'tool_call', call: { id: 'c2', name: 'search', input: {} } },
        { type: 'done', stop: 'tool_calls' },
      ],
      [{ type: 'done', stop: 'end' }],
    ])
    const seen: string[] = []
    const { promise } = run(provider, {
      runTool: async (call) => {
        seen.push(call.id)
        return { result: 'x', isError: false, summary: 's' }
      },
    })
    await promise
    expect(seen).toEqual(['c1', 'c2'])
  })

  it('passes a failed tool back as an error result rather than stopping', async () => {
    const provider = fakeProvider([
      [{ type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } }, { type: 'done', stop: 'tool_calls' }],
      [{ type: 'done', stop: 'end' }],
    ])
    const { promise } = run(provider, {
      runTool: async () => ({ result: 'boom', isError: true, summary: 'failed' }),
    })
    const result = await promise
    expect(result.history.find((m) => m.role === 'tool')).toMatchObject({ isError: true, result: 'boom' })
  })

  it('stops at the step cap', async () => {
    const provider = fakeProvider([
      [{ type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } }, { type: 'done', stop: 'tool_calls' }],
    ])
    const result = await run(provider, { maxSteps: 3 }).promise
    expect(result.stop).toBe('max_steps')
    expect(provider.requests).toHaveLength(3)
  })

  it('keeps the partial reply when the run is aborted mid-stream', async () => {
    const controller = new AbortController()
    const provider = fakeProvider([
      () =>
        (async function* () {
          yield { type: 'text', delta: 'half ' } as const
          controller.abort()
          const error = new Error('aborted')
          error.name = 'AbortError'
          throw error
        })(),
    ])
    const result = await run(provider, { signal: controller.signal }).promise
    expect(result.stop).toBe('aborted')
    expect(result.history.at(-1)).toMatchObject({ role: 'assistant', text: 'half ', incomplete: true })
  })

  it('cancels every tool call, unrun, when aborted before the first one runs', async () => {
    const controller = new AbortController()
    const provider = fakeProvider([
      [
        { type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } },
        { type: 'tool_call', call: { id: 'c2', name: 'search', input: {} } },
        { type: 'done', stop: 'tool_calls' },
      ],
    ])
    const runTool = vi.fn(async () => ({ result: 'x', isError: false, summary: 's' }))
    const { promise } = run(provider, {
      signal: controller.signal,
      runTool,
      onEvent: (e) => {
        if (e.type === 'assistant') controller.abort()
      },
    })
    const result = await promise
    expect(result.stop).toBe('aborted')
    expect(runTool).not.toHaveBeenCalled()
    const assistant = result.history.find((m) => m.role === 'assistant')!
    const toolMessages = result.history.filter((m) => m.role === 'tool')
    expect((assistant as { toolCalls: ToolCall[] }).toolCalls.map((c) => c.id)).toEqual(
      toolMessages.map((m) => (m as { callId: string }).callId),
    )
    expect(toolMessages).toMatchObject([
      { callId: 'c1', isError: true },
      { callId: 'c2', isError: true },
    ])
  })

  it('cancels the remaining tool call when aborted after the first one completes', async () => {
    const controller = new AbortController()
    const provider = fakeProvider([
      [
        { type: 'tool_call', call: { id: 'c1', name: 'read_file', input: {} } },
        { type: 'tool_call', call: { id: 'c2', name: 'search', input: {} } },
        { type: 'done', stop: 'tool_calls' },
      ],
    ])
    const runTool = vi.fn(async (call: ToolCall) => {
      if (call.id === 'c1') {
        controller.abort()
        return { result: 'ran c1', isError: false, summary: 'Ran c1' }
      }
      throw new Error('c2 must not run once aborted')
    })
    const { promise } = run(provider, { signal: controller.signal, runTool })
    const result = await promise
    expect(result.stop).toBe('aborted')
    expect(runTool).toHaveBeenCalledTimes(1)
    const assistant = result.history.find((m) => m.role === 'assistant')!
    const toolMessages = result.history.filter((m) => m.role === 'tool')
    expect((assistant as { toolCalls: ToolCall[] }).toolCalls.map((c) => c.id)).toEqual(
      toolMessages.map((m) => (m as { callId: string }).callId),
    )
    expect(toolMessages).toMatchObject([
      { callId: 'c1', result: 'ran c1', isError: false },
      { callId: 'c2', isError: true },
    ])
  })

  it('retries a rate limit twice, then succeeds', async () => {
    let attempt = 0
    const provider = fakeProvider([
      () =>
        (async function* () {
          attempt++
          if (attempt <= 2) throw new ProviderError('rate', 'slow down')
          yield { type: 'text', delta: 'ok' } as const
          yield { type: 'done', stop: 'end' } as const
        })(),
    ])
    const sleep = vi.fn(async () => {})
    const { promise, events } = run(provider, { sleep })
    expect((await promise).stop).toBe('end')
    expect(sleep).toHaveBeenCalledTimes(2)
    expect(events.filter((e) => e.type === 'retrying')).toHaveLength(2)
  })

  it('gives up on a rejected key, keeping the history so far', async () => {
    const provider = fakeProvider([
      () =>
        (async function* () {
          throw new ProviderError('auth', 'key rejected')
          yield { type: 'done', stop: 'end' } as const
        })(),
    ])
    let error: AgentRunError | undefined
    try {
      await run(provider).promise
    } catch (e) {
      error = e as AgentRunError
    }
    expect(error).toBeInstanceOf(AgentRunError)
    expect(error!.error.kind).toBe('auth')
    expect(error!.history).toHaveLength(1)
  })

  it('shrinks old tool results once when the context is too long, then retries', async () => {
    let attempt = 0
    const provider = fakeProvider([
      () =>
        (async function* () {
          attempt++
          if (attempt === 1) throw new ProviderError('context', 'prompt is too long')
          yield { type: 'done', stop: 'end' } as const
        })(),
    ])
    const history: NeutralMessage[] = [
      { role: 'user', text: 'fix it' },
      { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'read_file', input: {} }] },
      { role: 'tool', callId: 'c1', name: 'read_file', result: 'a very long file'.repeat(100), summary: 'Read a.ts' },
    ]
    await run(provider, { history }).promise
    expect(provider.requests[1].messages.at(-1)).toMatchObject({ result: 'Read a.ts' })
  })

  it('drops images and retries once when the model cannot take them', async () => {
    let attempt = 0
    const provider = fakeProvider([
      () =>
        (async function* () {
          attempt++
          if (attempt === 1) throw new ProviderError('image_unsupported', 'no image input')
          yield { type: 'done', stop: 'end' } as const
        })(),
    ])
    const history: NeutralMessage[] = [{ role: 'user', text: 'fix', image: { mediaType: 'image/png', dataBase64: 'AAA' } }]
    await run(provider, { history }).promise
    expect(provider.requests[1].messages[0]).toEqual({ role: 'user', text: 'fix' })
  })
})
