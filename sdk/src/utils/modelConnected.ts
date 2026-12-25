// Whether the saved model can actually answer, which is stricter than "a key
// was pasted": the composer stays disabled until a model is chosen too.
//
// Its own module rather than a function on aiSettings, so that reading the
// settings — which the agent bundle does — does not drag the bridge client
// (and its SSE reader) along with it.

import { readAiSettings, readApiKey } from '@/utils/aiSettings'
import { readBridgeToken } from '@/utils/bridge'

export function isModelConnected(): boolean {
  const { provider, model } = readAiSettings()
  // Claude Code has no model list of its own; the bridge card only enables
  // Save once /health reports Claude installed and the token accepted.
  if (provider === 'claude-code') return Boolean(readBridgeToken())
  return Boolean(readApiKey(provider)) && Boolean(model)
}
