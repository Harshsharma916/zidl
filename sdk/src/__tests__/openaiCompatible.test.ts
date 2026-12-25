import { describe, it, expect, vi } from 'vitest'
import { openaiCompatible, toOpenAiMessages } from '@/agent/providers/openaiCompatible'
import type { NeutralMessage, TurnEvent } from '@/agent/messages'
import { sseStream } from './helpers/sse'

const tools = [{ name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: {} } }]

function provider(chunks: string[], id: 'openai' | 'openrouter' = 'openai') {
  const fetchImpl = vi.fn(async () => new Response(sseStream(chunks)))
  const p = openaiCompatible({ id, baseUrl: 'https://api.test/v1', key: 'sk-k', fetchImpl: fetchImpl as unknown as typeof fetch })
  return { p, fetchImpl }
}

async function drain(p: ReturnType<typeof provider>['p'], messages: NeutralMessage[] = [{ role: 'user', text: 'hi' }]) {
  const events: TurnEvent[] = []
  for await (const e of p.streamTurn({ model: 'm', system: 'S', messages, tools, maxTokens: 1000 }, new AbortController().signal)) {
    events.push(e)
  }
  return events
}

describe('toOpenAiMessages', () => {
  it('puts the system prompt first and maps every role', () => {
    const history: NeutralMessage[] = [
      { role: 'user', text: 'fix it', image: { mediaType: 'image/png', dataBase64: 'AAA' } },
      { role: 'assistant', text: 'looking', toolCalls: [{ id: 'c1', name: 'read_file', input: { path: 'a.ts' } }] },
      { role: 'tool', callId: 'c1', name: 'read_file', result: 'contents', summary: 'Read a.ts' },
    ]
    expect(toOpenAiMessages('S', history)).toEqual([
      { role: 'system', content: 'S' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'fix it' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
        ],
      },
      {
        role: 'assistant',
        content: 'looking',
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'contents' },
    ])
  })
})

describe('openaiCompatible.streamTurn', () => {
  it('streams text deltas and ends', async () => {
    const { p } = provider([
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}\n\n',
      'data: {"usage":{"prompt_tokens":5,"completion_tokens":2},"choices":[]}\n\n',
      'data: [DONE]\n\n',
    ])
    expect(await drain(p)).toEqual([
      { type: 'text', delta: 'Hel' },
      { type: 'text', delta: 'lo' },
      { type: 'done', stop: 'end', usage: { input: 5, output: 2 } },
    ])
  })

  it('joins tool-call arguments split across chunks', async () => {
    const { p } = provider([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read_file","arguments":"{\\"pa"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"th\\":\\"a.ts\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
      'data: [DONE]\n\n',
    ])
    expect(await drain(p)).toEqual([
      { type: 'tool_call', call: { id: 'c1', name: 'read_file', input: { path: 'a.ts' } } },
      { type: 'done', stop: 'tool_calls', usage: undefined },
    ])
  })

  it('keeps unparsable arguments rather than throwing', async () => {
    const { p } = provider([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"search","arguments":"{oops"}}]},"finish_reason":"tool_calls"}]}\n\n',
    ])
    const events = await drain(p)
    expect(events[0]).toEqual({ type: 'tool_call', call: { id: 'c1', name: 'search', input: { __invalidJson: '{oops' } } })
  })

  it('reports a truncated reply as length', async () => {
    const { p } = provider(['data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\n'])
    expect((await drain(p)).at(-1)).toMatchObject({ type: 'done', stop: 'length' })
  })

  it('sends the tools, the key, and the right token field per provider', async () => {
    const { p, fetchImpl } = provider(['data: [DONE]\n\n'])
    await drain(p)
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(url).toBe('https://api.test/v1/chat/completions')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-k')
    const body = JSON.parse(init.body as string)
    expect(body.stream).toBe(true)
    expect(body.max_completion_tokens).toBe(1000)
    expect(body.tools[0]).toEqual({
      type: 'function',
      function: { name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: {} } },
    })

    const router = provider(['data: [DONE]\n\n'], 'openrouter')
    await drain(router.p)
    const routerBody = JSON.parse(
      (router.fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as string,
    )
    expect(routerBody.max_tokens).toBe(1000)
  })

  it('turns a mid-stream error payload into a provider error', async () => {
    const { p } = provider(['data: {"error":{"message":"overloaded"}}\n\n'])
    await expect(drain(p)).rejects.toMatchObject({ name: 'ProviderError', kind: 'server' })
  })
})

describe('openaiCompatible.listModels', () => {
  it('reads OpenRouter capabilities and drops models that cannot call tools', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: 'a/one', name: 'One', supported_parameters: ['tools'], architecture: { input_modalities: ['text', 'image'] }, context_length: 100 },
              { id: 'b/two', name: 'Two', supported_parameters: [], architecture: { input_modalities: ['text'] } },
            ],
          }),
          { status: 200 },
        ),
    )
    const p = openaiCompatible({
      id: 'openrouter',
      baseUrl: 'https://api.test/v1',
      key: 'sk-k',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(await p.listModels()).toEqual([{ id: 'a/one', name: 'One', tools: true, images: true, contextLength: 100 }])
  })

  it('lists OpenAI models unfiltered, since its list says nothing about tools', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }] }), { status: 200 }))
    const p = openaiCompatible({
      id: 'openai',
      baseUrl: 'https://api.test/v1',
      key: 'sk-k',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(await p.listModels()).toEqual([
      { id: 'gpt-a', name: 'gpt-a' },
      { id: 'gpt-b', name: 'gpt-b' },
    ])
  })

  it('treats malformed data (non-array) as an empty model list', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: { nope: true } }), { status: 200 }))
    const p = openaiCompatible({
      id: 'openai',
      baseUrl: 'https://api.test/v1',
      key: 'sk-k',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(await p.listModels()).toEqual([])
  })
})

describe('openaiCompatible.streamTurn with malformed deltas', () => {
  it('skips malformed tool_calls (non-array) and completes the stream', async () => {
    const { p } = provider([
      'data: {"choices":[{"delta":{"tool_calls":{}}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"hello"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ])
    expect(await drain(p)).toEqual([
      { type: 'text', delta: 'hello' },
      { type: 'done', stop: 'end', usage: undefined },
    ])
  })
})
