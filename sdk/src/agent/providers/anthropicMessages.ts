import { ProviderError } from '../errors'
import { getJson, openStream } from '../http'
import type { ChatProvider, ModelInfo, NeutralMessage, TurnEvent, TurnRequest, Usage } from '../messages'
import { readSse } from '../sse'

export interface AnthropicOptions {
  key: string
  baseUrl?: string
  fetchImpl?: typeof fetch
}

interface Turn {
  role: 'user' | 'assistant'
  content: unknown[]
}

// Tool results must ride in a user turn, and consecutive ones share it.
function pushMerged(out: Turn[], role: Turn['role'], content: unknown[]): void {
  const last = out[out.length - 1]
  if (last?.role === role) last.content.push(...content)
  else out.push({ role, content })
}

export function toAnthropicMessages(messages: NeutralMessage[]): Turn[] {
  const out: Turn[] = []
  for (const m of messages) {
    if (m.role === 'user') {
      pushMerged(out, 'user', [
        ...(m.image
          ? [{ type: 'image', source: { type: 'base64', media_type: m.image.mediaType, data: m.image.dataBase64 } }]
          : []),
        { type: 'text', text: m.text },
      ])
    } else if (m.role === 'assistant') {
      // Claude's own blocks carry thinking signatures it requires back verbatim.
      const content =
        m.provider === 'anthropic' && Array.isArray(m.providerRaw)
          ? (m.providerRaw as unknown[])
          : [
              ...(m.text ? [{ type: 'text', text: m.text }] : []),
              ...m.toolCalls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input ?? {} })),
            ]
      if (content.length) out.push({ role: 'assistant', content })
    } else {
      pushMerged(out, 'user', [
        { type: 'tool_result', tool_use_id: m.callId, content: m.result, ...(m.isError ? { is_error: true } : {}) },
      ])
    }
  }
  return out
}

function parseArgs(raw: string): unknown {
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    return { __invalidJson: raw }
  }
}

function streamError(error: { type?: string; message?: string }): ProviderError {
  const message = error.message ?? 'Stream failed'
  if (error.type === 'overloaded_error' || error.type === 'api_error') return new ProviderError('server', message)
  if (error.type === 'rate_limit_error') return new ProviderError('rate', message)
  if (error.type === 'authentication_error' || error.type === 'permission_error') return new ProviderError('auth', message)
  if (/too long|context/i.test(message)) return new ProviderError('context', message)
  return new ProviderError('bad_request', message)
}

export function anthropicMessages(opts: AnthropicOptions): ChatProvider {
  const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis)
  const baseUrl = opts.baseUrl ?? 'https://api.anthropic.com'
  const headers = {
    'x-api-key': opts.key,
    'anthropic-version': '2023-06-01',
    // Without this the browser request is rejected before it reaches the model.
    'anthropic-dangerous-direct-browser-access': 'true',
  }

  return {
    id: 'anthropic',

    async listModels(signal) {
      const body = await getJson<{ data?: { id?: string; display_name?: string }[] }>(
        fetchImpl,
        `${baseUrl}/v1/models?limit=100`,
        headers,
        signal,
      )
      const rows = Array.isArray(body.data) ? body.data : []
      return rows
        .filter((m) => m.id)
        .map<ModelInfo>((m) => ({ id: m.id as string, name: m.display_name ?? (m.id as string), tools: true, images: true }))
    },

    async *streamTurn(req: TurnRequest, signal: AbortSignal): AsyncGenerator<TurnEvent> {
      const body = {
        model: req.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: toAnthropicMessages(req.messages),
        stream: true,
        ...(req.tools.length
          ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) }
          : {}),
      }

      const stream = await openStream(fetchImpl, `${baseUrl}/v1/messages`, { headers, body, signal })
      const blocks: Record<string, any>[] = []
      const partial = new Map<number, string>()
      let stop: 'end' | 'tool_calls' | 'length' = 'end'
      let usage: Usage = { input: 0, output: 0 }

      for await (const ev of readSse(stream)) {
        let d: Record<string, any>
        try {
          d = JSON.parse(ev.data)
        } catch {
          continue
        }
        if (d.type === 'error') throw streamError(d.error ?? {})
        if (d.type === 'message_start') usage = { ...usage, input: d.message?.usage?.input_tokens ?? 0 }
        else if (d.type === 'content_block_start') {
          blocks[d.index] = { ...d.content_block }
          if (d.content_block?.type === 'tool_use') partial.set(d.index, '')
        } else if (d.type === 'content_block_delta') {
          const block = blocks[d.index] ?? (blocks[d.index] = {})
          const delta = d.delta ?? {}
          if (delta.type === 'text_delta') {
            block.text = (block.text ?? '') + delta.text
            yield { type: 'text', delta: delta.text }
          } else if (delta.type === 'input_json_delta') {
            partial.set(d.index, (partial.get(d.index) ?? '') + delta.partial_json)
          } else if (delta.type === 'thinking_delta') {
            block.thinking = (block.thinking ?? '') + delta.thinking
          } else if (delta.type === 'signature_delta') {
            block.signature = delta.signature
          }
        } else if (d.type === 'content_block_stop') {
          if (partial.has(d.index)) blocks[d.index].input = parseArgs(partial.get(d.index) as string)
        } else if (d.type === 'message_delta') {
          if (d.delta?.stop_reason === 'tool_use') stop = 'tool_calls'
          else if (d.delta?.stop_reason === 'max_tokens') stop = 'length'
          usage = { ...usage, output: d.usage?.output_tokens ?? usage.output }
        }
      }

      const providerRaw = blocks.filter(Boolean)
      let sawToolCall = false
      for (const block of providerRaw) {
        if (block.type === 'tool_use') {
          sawToolCall = true
          yield { type: 'tool_call', call: { id: block.id, name: block.name, input: block.input ?? {} } }
        }
      }
      // A dropped or missing message_delta must not hide a tool call that already streamed.
      if (sawToolCall) stop = 'tool_calls'
      yield { type: 'done', stop, usage, providerRaw }
    },
  }
}
