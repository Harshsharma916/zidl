import type { ProviderId } from '@/utils/aiSettings'
import { ProviderError } from '../errors'
import { getJson, openStream } from '../http'
import type { ChatProvider, ModelInfo, NeutralMessage, TurnEvent, TurnRequest, Usage } from '../messages'
import { readSse } from '../sse'

export interface OpenAiCompatibleOptions {
  id: Extract<ProviderId, 'openai' | 'openrouter'>
  baseUrl: string
  key: string
  extraHeaders?: Record<string, string>
  fetchImpl?: typeof fetch
}

export function toOpenAiMessages(system: string, messages: NeutralMessage[]): unknown[] {
  const out: unknown[] = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({
        role: 'user',
        content: m.image
          ? [
              { type: 'text', text: m.text },
              { type: 'image_url', image_url: { url: `data:${m.image.mediaType};base64,${m.image.dataBase64}` } },
            ]
          : m.text,
      })
    } else if (m.role === 'assistant') {
      out.push({
        role: 'assistant',
        content: m.text || null,
        ...(m.toolCalls.length
          ? {
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
              })),
            }
          : {}),
      })
    } else {
      out.push({ role: 'tool', tool_call_id: m.callId, content: m.result })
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

export function openaiCompatible(opts: OpenAiCompatibleOptions): ChatProvider {
  const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis)
  const headers = { authorization: `Bearer ${opts.key}`, ...opts.extraHeaders }

  return {
    id: opts.id,

    async listModels(signal) {
      const body = await getJson<{ data?: Record<string, unknown>[] }>(fetchImpl, `${opts.baseUrl}/models`, headers, signal)
      const rows = Array.isArray(body.data) ? body.data : []
      const models: ModelInfo[] = rows.map((row) => {
        const id = String(row.id ?? '')
        if (opts.id !== 'openrouter') return { id, name: id }
        const params = row.supported_parameters
        const modalities = (row.architecture as { input_modalities?: unknown } | undefined)?.input_modalities
        return {
          id,
          name: typeof row.name === 'string' ? row.name : id,
          tools: Array.isArray(params) ? params.includes('tools') : undefined,
          images: Array.isArray(modalities) ? modalities.includes('image') : undefined,
          contextLength: typeof row.context_length === 'number' ? row.context_length : undefined,
        }
      })
      return models.filter((m) => m.id && m.tools !== false).sort((a, b) => a.name.localeCompare(b.name))
    },

    async *streamTurn(req: TurnRequest, signal: AbortSignal): AsyncGenerator<TurnEvent> {
      const body = {
        model: req.model,
        messages: toOpenAiMessages(req.system, req.messages),
        stream: true,
        ...(req.tools.length
          ? {
              tools: req.tools.map((t) => ({
                type: 'function',
                function: { name: t.name, description: t.description, parameters: t.parameters },
              })),
            }
          : {}),
        // OpenAI's newer models reject max_tokens; OpenRouter takes it.
        ...(opts.id === 'openai'
          ? { max_completion_tokens: req.maxTokens, stream_options: { include_usage: true } }
          : { max_tokens: req.maxTokens }),
      }

      const stream = await openStream(fetchImpl, `${opts.baseUrl}/chat/completions`, { headers, body, signal })
      const pending = new Map<number, { id: string; name: string; args: string }>()
      let stop: 'end' | 'tool_calls' | 'length' = 'end'
      let usage: Usage | undefined

      for await (const ev of readSse(stream)) {
        if (ev.data === '[DONE]') break
        let chunk: Record<string, any>
        try {
          chunk = JSON.parse(ev.data)
        } catch {
          continue
        }
        if (chunk.error) throw new ProviderError('server', String(chunk.error?.message ?? 'Stream failed'))
        if (chunk.usage) usage = { input: chunk.usage.prompt_tokens ?? 0, output: chunk.usage.completion_tokens ?? 0 }
        const choice = chunk.choices?.[0]
        if (!choice) continue
        const delta = choice.delta ?? {}
        if (typeof delta.content === 'string' && delta.content) yield { type: 'text', delta: delta.content }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const cur = pending.get(tc.index) ?? { id: '', name: '', args: '' }
            if (tc.id) cur.id = tc.id
            if (tc.function?.name) cur.name += tc.function.name
            if (tc.function?.arguments) cur.args += tc.function.arguments
            pending.set(tc.index, cur)
          }
        }
        if (choice.finish_reason === 'tool_calls') stop = 'tool_calls'
        else if (choice.finish_reason === 'length') stop = 'length'
      }

      const calls = [...pending.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([index, p]) => ({ id: p.id || `call_${index}`, name: p.name, input: parseArgs(p.args) }))
      for (const call of calls) yield { type: 'tool_call', call }
      if (calls.length) stop = 'tool_calls'
      yield { type: 'done', stop, usage }
    },
  }
}
