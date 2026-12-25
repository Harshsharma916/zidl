import type { ProviderId } from '@/utils/aiSettings'
import type { ChatProvider } from '../messages'
import { anthropicMessages } from './anthropicMessages'
import { openaiCompatible } from './openaiCompatible'

export { toAnthropicMessages } from './anthropicMessages'
export { toOpenAiMessages } from './openaiCompatible'

export function createProvider(provider: ProviderId, key: string, fetchImpl?: typeof fetch): ChatProvider {
  if (provider === 'anthropic') return anthropicMessages({ key, fetchImpl })
  if (provider === 'openai') return openaiCompatible({ id: 'openai', baseUrl: 'https://api.openai.com/v1', key, fetchImpl })
  return openaiCompatible({
    id: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    key,
    fetchImpl,
    extraHeaders: { 'X-OpenRouter-Title': 'Zidl' },
  })
}
