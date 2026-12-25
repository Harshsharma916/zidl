import { describe, it, expect, beforeEach } from 'vitest'
import {
  PROVIDERS,
  PROVIDER_DOMAINS,
  hasAnyApiKey,
  observeRepo,
  readAiSettings,
  resetAiSettings,
  readApiKey,
  readShareConsole,
  writeAiSettings,
  writeApiKey,
  writeShareConsole,
} from '@/utils/aiSettings'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())

describe('ai settings', () => {
  it('defaults to Claude Code with no model and no key', () => {
    expect(readAiSettings()).toEqual({ provider: 'claude-code', model: null })
    expect(readApiKey('anthropic')).toBeNull()
    expect(hasAnyApiKey()).toBe(false)
  })

  it('shares no console output until the reader turns it on, and remembers the choice', () => {
    expect(readShareConsole()).toBe(false)
    writeShareConsole(true)
    expect(readShareConsole()).toBe(true)
    // A reset of the model choice is not consent to share.
    resetAiSettings()
    expect(readShareConsole()).toBe(true)
    writeShareConsole(false)
    expect(readShareConsole()).toBe(false)
  })

  it('round-trips the provider and model', () => {
    writeAiSettings({ provider: 'openrouter', model: 'anthropic/claude-x' })
    expect(readAiSettings()).toEqual({ provider: 'openrouter', model: 'anthropic/claude-x' })
  })

  it('keeps one key per provider, and clears with null', () => {
    writeApiKey('openai', 'sk-a')
    writeApiKey('openrouter', 'sk-b')
    expect(readApiKey('openai')).toBe('sk-a')
    expect(readApiKey('openrouter')).toBe('sk-b')
    expect(hasAnyApiKey()).toBe(true)
    writeApiKey('openai', null)
    expect(readApiKey('openai')).toBeNull()
  })

  it('falls back to the default when storage holds nonsense', () => {
    writeSlice('ai', '{ not json')
    expect(readAiSettings().provider).toBe('claude-code')
    writeSlice('ai', { provider: 'gemini', model: 5 })
    expect(readAiSettings()).toEqual({ provider: 'claude-code', model: null })
  })

  it('resets to the default provider but leaves the keys alone', () => {
    writeApiKey('openai', 'sk-a')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    resetAiSettings()
    expect(readAiSettings()).toEqual({ provider: 'claude-code', model: null })
    expect(readApiKey('openai')).toBe('sk-a')
  })

  // One localhost port serves whatever repo is running on it today, and
  // localStorage does not reset between them. Only the bridge knows which.
  describe('observeRepo', () => {
    it('learns the repo without discarding the model chosen in it', () => {
      writeAiSettings({ provider: 'openai', model: 'gpt-x' })
      expect(observeRepo('/Users/me/shop')).toBe(false)
      expect(readAiSettings()).toEqual({ provider: 'openai', model: 'gpt-x' })
    })

    it('leaves the model alone while the same repo is being served', () => {
      writeAiSettings({ provider: 'openai', model: 'gpt-x' })
      observeRepo('/Users/me/shop')
      expect(observeRepo('/Users/me/shop')).toBe(false)
      expect(readAiSettings().model).toBe('gpt-x')
    })

    it('clears the model for a different repo, keeping the provider and its key', () => {
      writeApiKey('openai', 'sk-a')
      writeAiSettings({ provider: 'openai', model: 'gpt-x' })
      observeRepo('/Users/me/shop')

      expect(observeRepo('/Users/me/website')).toBe(true)
      expect(readAiSettings()).toEqual({ provider: 'openai', model: null })
      expect(readApiKey('openai')).toBe('sk-a')
    })
  })

  it('names one domain per provider, for the blocked-request message', () => {
    expect(PROVIDERS.map((p) => p.id)).toEqual(['anthropic', 'openai', 'openrouter'])
    expect(PROVIDER_DOMAINS).toEqual({
      anthropic: 'api.anthropic.com',
      openai: 'api.openai.com',
      openrouter: 'openrouter.ai',
    })
  })
})
