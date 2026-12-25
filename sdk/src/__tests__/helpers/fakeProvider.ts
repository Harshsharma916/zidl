import type { ProviderId } from '@/utils/aiSettings'
import type { ChatProvider, TurnEvent, TurnRequest } from '@/agent/messages'

type Turn = TurnEvent[] | (() => AsyncGenerator<TurnEvent>)

/** Scripts one turn per entry, recording what the loop sent each time. */
export function fakeProvider(script: Turn[], opts: { id?: ProviderId } = {}): ChatProvider & { requests: TurnRequest[] } {
  const requests: TurnRequest[] = []
  let turn = 0
  return {
    id: opts.id ?? 'openai',
    requests,
    async listModels() {
      return []
    },
    async *streamTurn(req) {
      requests.push(structuredClone({ ...req, messages: req.messages }) as TurnRequest)
      const entry = script[Math.min(turn++, script.length - 1)]
      if (typeof entry === 'function') yield* entry()
      else for (const event of entry) yield event
    },
  }
}
