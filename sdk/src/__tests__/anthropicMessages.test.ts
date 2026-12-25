import { describe, it, expect, vi } from 'vitest'
import { anthropicMessages, toAnthropicMessages } from '@/agent/providers/anthropicMessages'
import { createProvider } from '@/agent/providers'
import type { NeutralMessage, TurnEvent } from '@/agent/messages'
import { sseStream } from './helpers/sse'

const tools = [{ name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: {} } }]

function provider(chunks: string[]) {
  const fetchImpl = vi.fn(async () => new Response(sseStream(chunks)))
  const p = anthropicMessages({ key: 'sk-ant', baseUrl: 'https://api.test', fetchImpl: fetchImpl as unknown as typeof fetch })
  return { p, fetchImpl }
}

async function drain(p: ReturnType<typeof provider>['p'], messages: NeutralMessage[] = [{ role: 'user', text: 'hi' }]) {
  const events: TurnEvent[] = []
  for await (const e of p.streamTurn({ model: 'claude-x', system: 'S', messages, tools, maxTokens: 999 }, new AbortController().signal)) {
    events.push(e)
  }
  return events
}

describe('toAnthropicMessages', () => {
  it('maps roles to content blocks and merges consecutive tool results into one user turn', () => {
    const history: NeutralMessage[] = [
      { role: 'user', text: 'fix', image: { mediaType: 'image/png', dataBase64: 'AAA' } },
      { role: 'assistant', text: 'ok', toolCalls: [{ id: 'c1', name: 'read_file', input: { path: 'a.ts' } }] },
      { role: 'tool', callId: 'c1', name: 'read_file', result: 'contents', summary: 'Read a.ts' },
      { role: 'tool', callId: 'c2', name: 'search', result: 'nope', summary: 'Searched', isError: true },
    ]
    expect(toAnthropicMessages(history)).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } },
          { type: 'text', text: 'fix' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'ok' },
          { type: 'tool_use', id: 'c1', name: 'read_file', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'c1', content: 'contents' },
          { type: 'tool_result', tool_use_id: 'c2', content: 'nope', is_error: true },
        ],
      },
    ])
  })

  it('replays the provider blocks verbatim when they came from Claude, keeping thinking intact', () => {
    const raw = [{ type: 'thinking', thinking: 'hmm', signature: 'sig' }, { type: 'text', text: 'ok' }]
    const history: NeutralMessage[] = [{ role: 'assistant', text: 'ok', toolCalls: [], provider: 'anthropic', providerRaw: raw }]
    expect(toAnthropicMessages(history)).toEqual([{ role: 'assistant', content: raw }])
  })

  it('drops another provider raw blocks rather than replaying them to Claude', () => {
    const history: NeutralMessage[] = [
      { role: 'assistant', text: 'ok', toolCalls: [], provider: 'openai', providerRaw: [{ type: 'nonsense' }] },
    ]
    expect(toAnthropicMessages(history)).toEqual([{ role: 'assistant', content: [{ type: 'text', text: 'ok' }] }])
  })
})

describe('anthropicMessages.streamTurn', () => {
  it('streams text and returns the raw blocks for replay', async () => {
    const { p } = provider([
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":7}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
    ])
    const events = await drain(p)
    expect(events[0]).toEqual({ type: 'text', delta: 'Hi' })
    expect(events.at(-1)).toEqual({
      type: 'done',
      stop: 'end',
      usage: { input: 7, output: 3 },
      providerRaw: [{ type: 'text', text: 'Hi' }],
    })
  })

  it('assembles a tool call from input_json_delta fragments', async () => {
    const { p } = provider([
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"c1","name":"read_file","input":{}}}\n\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":"}}\n\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"a.ts\\"}"}}\n\n',
      'data: {"type":"content_block_stop","index":0}\n\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":1}}\n\n',
    ])
    const events = await drain(p)
    expect(events[0]).toEqual({ type: 'tool_call', call: { id: 'c1', name: 'read_file', input: { path: 'a.ts' } } })
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'tool_calls' })
  })

  it('keeps thinking blocks out of the text stream but inside the raw blocks', async () => {
    const { p } = provider([
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"reasoning"}}\n\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}\n\n',
      'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
    ])
    const events = await drain(p)
    expect(events.filter((e) => e.type === 'text')).toEqual([])
    expect(events.at(-1)).toMatchObject({
      providerRaw: [{ type: 'thinking', thinking: 'reasoning', signature: 'sig' }],
    })
  })

  it('sends the three browser headers, the system prompt and the tool schema', async () => {
    const { p, fetchImpl } = provider(['data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n'])
    await drain(p)
    const [url, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(url).toBe('https://api.test/v1/messages')
    const headers = init.headers as Record<string, string>
    expect(headers['x-api-key']).toBe('sk-ant')
    expect(headers['anthropic-version']).toBe('2023-06-01')
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true')
    const body = JSON.parse(init.body as string)
    expect(body).toMatchObject({ model: 'claude-x', system: 'S', max_tokens: 999, stream: true })
    expect(body.tools[0]).toEqual({
      name: 'read_file',
      description: 'Read a file',
      input_schema: { type: 'object', properties: {} },
    })
  })

  it('turns a stream error event into the matching provider error kind', async () => {
    const { p } = provider(['event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"busy"}}\n\n'])
    await expect(drain(p)).rejects.toMatchObject({ name: 'ProviderError', kind: 'server' })
  })

  it('reports tool_calls as the stop reason even when the stream closes before a message_delta arrives', async () => {
    const { p } = provider([
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"c1","name":"read_file","input":{}}}\n\n',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n\n',
      'data: {"type":"content_block_stop","index":0}\n\n',
    ])
    const events = await drain(p)
    expect(events[0]).toEqual({ type: 'tool_call', call: { id: 'c1', name: 'read_file', input: { path: 'a.ts' } } })
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'tool_calls' })
  })
})

describe('anthropicMessages.listModels', () => {
  it('treats malformed data (non-array) as an empty model list', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: { nope: true } }), { status: 200 }))
    const p = anthropicMessages({ key: 'sk-ant', baseUrl: 'https://api.test', fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(p.listModels()).resolves.toEqual([])
  })
})

describe('createProvider', () => {
  it('builds each provider against its documented endpoint', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const calls = () => (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls

    await createProvider('anthropic', 'k', fetchImpl as unknown as typeof fetch).listModels()
    expect(calls()[0][0]).toBe('https://api.anthropic.com/v1/models?limit=100')

    await createProvider('openai', 'k', fetchImpl as unknown as typeof fetch).listModels()
    expect(calls()[1][0]).toBe('https://api.openai.com/v1/models')

    await createProvider('openrouter', 'k', fetchImpl as unknown as typeof fetch).listModels()
    expect(calls()[2][0]).toBe('https://openrouter.ai/api/v1/models')
    expect((calls()[2][1].headers as Record<string, string>)['X-OpenRouter-Title']).toBe('Zidl')
  })
})
