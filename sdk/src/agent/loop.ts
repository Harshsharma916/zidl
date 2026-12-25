import { isAbortError, ProviderError } from './errors'
import type { AssistantMessage, ChatProvider, NeutralMessage, ToolCall, ToolSpec, Usage } from './messages'
import type { ToolOutcome } from './tools'

export const MAX_STEPS = 25
export const MAX_TOKENS = 8000
const RETRY_DELAYS = [1000, 3000]

export type LoopEvent =
  | { type: 'text'; delta: string }
  | { type: 'assistant'; message: AssistantMessage }
  | { type: 'tool_started'; call: ToolCall }
  | { type: 'tool_finished'; call: ToolCall; outcome: ToolOutcome }
  | { type: 'retrying'; attempt: number; error: ProviderError }

export interface RunResult {
  history: NeutralMessage[]
  stop: 'end' | 'length' | 'max_steps' | 'aborted'
  usage: Usage
}

/** Carries the history so a partial reply can still be saved and shown. */
export class AgentRunError extends Error {
  readonly error: ProviderError
  readonly history: NeutralMessage[]

  constructor(error: ProviderError, history: NeutralMessage[]) {
    super(error.message)
    this.name = 'AgentRunError'
    this.error = error
    this.history = history
  }
}

export interface RunOptions {
  provider: ChatProvider
  model: string
  system: string
  history: NeutralMessage[]
  tools: ToolSpec[]
  runTool: (call: ToolCall) => Promise<ToolOutcome>
  signal: AbortSignal
  onEvent: (event: LoopEvent) => void
  maxSteps?: number
  maxTokens?: number
  sleep?: (ms: number) => Promise<void>
}

// An over-long history loses the bulky tool results first; their summaries stay.
function shrink(history: NeutralMessage[]): NeutralMessage[] {
  return history.map((m) => (m.role === 'tool' ? { ...m, result: m.summary } : m))
}

function stripImages(history: NeutralMessage[]): NeutralMessage[] {
  return history.map((m) => {
    if (m.role !== 'user' || !m.image) return m
    const { image, ...rest } = m
    return rest
  })
}

interface Turn {
  text: string
  calls: ToolCall[]
  stop: 'end' | 'tool_calls' | 'length'
  usage?: Usage
  providerRaw?: unknown
}

export async function runAgent(opts: RunOptions): Promise<RunResult> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const maxSteps = opts.maxSteps ?? MAX_STEPS
  let history = [...opts.history]
  const usage: Usage = { input: 0, output: 0 }

  const collect = async (messages: NeutralMessage[], onDelta: (delta: string) => void): Promise<Turn> => {
    const turn: Turn = { text: '', calls: [], stop: 'end' }
    const stream = opts.provider.streamTurn(
      { model: opts.model, system: opts.system, messages, tools: opts.tools, maxTokens: opts.maxTokens ?? MAX_TOKENS },
      opts.signal,
    )
    for await (const event of stream) {
      if (event.type === 'text') {
        turn.text += event.delta
        onDelta(event.delta)
        opts.onEvent({ type: 'text', delta: event.delta })
      } else if (event.type === 'tool_call') {
        turn.calls.push(event.call)
      } else {
        turn.stop = event.stop
        turn.usage = event.usage
        turn.providerRaw = event.providerRaw
      }
    }
    return turn
  }

  for (let step = 0; step < maxSteps; step++) {
    if (opts.signal.aborted) return { history, stop: 'aborted', usage }

    let turn: Turn | null = null
    let partial = ''
    let retries = 0
    let shrunk = false
    let strippedImages = false

    while (!turn) {
      try {
        partial = ''
        turn = await collect(history, (d) => { partial += d })
      } catch (e) {
        if (isAbortError(e) || opts.signal.aborted) {
          if (partial) history = [...history, { role: 'assistant', text: partial, toolCalls: [], incomplete: true }]
          return { history, stop: 'aborted', usage }
        }
        const error = e instanceof ProviderError ? e : new ProviderError('server', (e as Error).message)

        if ((error.kind === 'rate' || error.kind === 'server') && retries < RETRY_DELAYS.length) {
          opts.onEvent({ type: 'retrying', attempt: retries + 1, error })
          await sleep(RETRY_DELAYS[retries])
          retries++
          continue
        }
        if (error.kind === 'context' && !shrunk) {
          history = shrink(history)
          shrunk = true
          continue
        }
        if (error.kind === 'image_unsupported' && !strippedImages) {
          history = stripImages(history)
          strippedImages = true
          continue
        }
        throw new AgentRunError(error, history)
      }
    }

    if (turn.usage) {
      usage.input += turn.usage.input
      usage.output += turn.usage.output
    }

    const assistant: AssistantMessage = {
      role: 'assistant',
      text: turn.text,
      toolCalls: turn.calls,
      provider: opts.provider.id,
      providerRaw: turn.providerRaw,
    }
    history = [...history, assistant]
    opts.onEvent({ type: 'assistant', message: assistant })

    if (!turn.calls.length) return { history, stop: turn.stop === 'length' ? 'length' : 'end', usage }

    for (let i = 0; i < turn.calls.length; i++) {
      const call = turn.calls[i]
      if (opts.signal.aborted) {
        for (const c of turn.calls.slice(i)) {
          history = [
            ...history,
            { role: 'tool', callId: c.id, name: c.name, result: 'Cancelled by the user.', summary: `Cancelled ${c.name}`, isError: true },
          ]
        }
        return { history, stop: 'aborted', usage }
      }
      opts.onEvent({ type: 'tool_started', call })
      const outcome = await opts.runTool(call)
      history = [
        ...history,
        { role: 'tool', callId: call.id, name: call.name, result: outcome.result, summary: outcome.summary, isError: outcome.isError },
      ]
      opts.onEvent({ type: 'tool_finished', call, outcome })
    }
  }

  return { history, stop: 'max_steps', usage }
}
