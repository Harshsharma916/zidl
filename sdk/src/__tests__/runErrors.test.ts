import { describe, it, expect } from 'vitest'
import { describeRunError } from '@/components/DevScribePanel/modules/Chat/runErrors'

const runError = (kind: string) => ({ name: 'AgentRunError', error: { name: 'ProviderError', kind, message: kind } })

describe('describeRunError', () => {
  it('sends a rejected key to settings', () => {
    const view = describeRunError(runError('auth'), 'openai')
    expect(view.action).toBe('settings')
    expect(view.message).toContain('OpenAI')
  })

  it('names the domain and the CSP for a blocked request', () => {
    const view = describeRunError(runError('network'), 'anthropic')
    expect(view.message).toContain('api.anthropic.com')
    expect(view.message).toContain('connect-src')
    expect(view.action).toBe('retry')
  })

  it('offers another model when this one cannot use tools', () => {
    expect(describeRunError(runError('tools_unsupported'), 'openai').action).toBe('pick_model')
  })

  it('offers Continue at the step cap', () => {
    expect(describeRunError({ name: 'MaxSteps' }, 'openai')).toEqual({
      kind: 'max_steps',
      message: 'Stopped after 25 steps.',
      action: 'continue',
    })
  })

  it('falls back to retry for anything unrecognised', () => {
    expect(describeRunError(new Error('weird'), 'openrouter').action).toBe('retry')
  })

  // The single property the no-key-leak guarantee rests on: a provider's raw
  // response body (which can carry a redacted-but-still-sensitive key) must
  // never be echoed into the human-readable message.
  it('never echoes the provider body it was given', () => {
    const view = describeRunError(
      { name: 'AgentRunError', error: { name: 'ProviderError', kind: 'auth', message: 'Incorrect API key provided: sk-abc***XYZ' } },
      'openai',
    )
    expect(view.message).not.toContain('sk-')
  })
})
