import { describe, it, expect, beforeEach } from 'vitest'
import { isModelConnected } from '@/utils/modelConnected'
import { writeAiSettings, writeApiKey } from '@/utils/aiSettings'
import { writeBridgeToken } from '@/utils/bridge'

beforeEach(() => localStorage.clear())

describe('isModelConnected', () => {
  it('is not connected with nothing saved', () => {
    expect(isModelConnected()).toBe(false)
  })

  // The bridge card only enables Save once /health reports ready, so a saved
  // token is already proof the whole path works.
  it('counts Claude Code as connected once its token is saved', () => {
    writeAiSettings({ provider: 'claude-code', model: null })
    expect(isModelConnected()).toBe(false)

    writeBridgeToken('tok')
    expect(isModelConnected()).toBe(true)
  })

  // A key alone cannot answer anything — the composer stays disabled until a
  // model is chosen too, so the badge must not claim otherwise.
  it('needs a key and a model for a key-based provider', () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: null })
    expect(isModelConnected()).toBe(false)

    writeAiSettings({ model: 'gpt-x' })
    expect(isModelConnected()).toBe(true)
  })

  it('ignores a key saved for a different provider', () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'anthropic', model: 'claude-x' })
    expect(isModelConnected()).toBe(false)
  })

  it('does not treat a bridge token as a key-based connection', () => {
    writeBridgeToken('tok')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    expect(isModelConnected()).toBe(false)
  })
})
