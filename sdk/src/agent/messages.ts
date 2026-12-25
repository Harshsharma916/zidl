import type { ProviderId } from '@/utils/aiSettings'

export interface ImagePart {
  mediaType: string
  dataBase64: string
}

export interface ToolCall {
  id: string
  name: string
  input: unknown
}

export interface UserMessage {
  role: 'user'
  text: string
  image?: ImagePart
}

export interface AssistantMessage {
  role: 'assistant'
  text: string
  toolCalls: ToolCall[]
  provider?: ProviderId
  /** The provider's own content blocks, replayed verbatim on the same provider. */
  providerRaw?: unknown
  incomplete?: boolean
}

export interface ToolMessage {
  role: 'tool'
  callId: string
  name: string
  result: string
  /** One line for the UI and for shrinking an over-long history. */
  summary: string
  isError?: boolean
}

export type NeutralMessage = UserMessage | AssistantMessage | ToolMessage

export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema object. */
  parameters: Record<string, unknown>
}

export interface TurnRequest {
  model: string
  system: string
  messages: NeutralMessage[]
  tools: ToolSpec[]
  maxTokens: number
}

export interface Usage {
  input: number
  output: number
}

export type TurnEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'done'; stop: 'end' | 'tool_calls' | 'length'; usage?: Usage; providerRaw?: unknown }

export interface ModelInfo {
  id: string
  name: string
  /** Undefined when the provider's model list does not say. */
  tools?: boolean
  images?: boolean
  contextLength?: number
}

export interface ChatProvider {
  id: ProviderId
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>
  streamTurn(req: TurnRequest, signal: AbortSignal): AsyncIterable<TurnEvent>
}
