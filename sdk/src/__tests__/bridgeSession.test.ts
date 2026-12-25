import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  CACHE_TTL_MS,
  MAX_CONTEXT_TOKENS,
  clearSession,
  readSession,
  shouldResume,
  writeSession,
} from '@/utils/bridgeSession'
import { writeSlice, readSlice } from '@/utils/store'

const NOW = 1_700_000_000_000
const session = (over: Partial<Parameters<typeof writeSession>[2]> = {}) => ({
  id: 's1',
  updatedAt: NOW,
  contextTokens: 1000,
  ...over,
})

beforeEach(() => localStorage.clear())

describe('bridge session storage', () => {
  it('round-trips a session per repo and task', () => {
    expect(readSession('/a', 't1')).toBeNull()
    writeSession('/a', 't1', session())
    expect(readSession('/a', 't1')).toEqual(session())
  })

  // One localhost origin serves many repos, and a session id from one of them
  // names nothing in another.
  it('keeps repos and tasks apart', () => {
    writeSession('/a', 't1', session({ id: 'a1' }))
    writeSession('/b', 't1', session({ id: 'b1' }))
    writeSession('/a', 't2', session({ id: 'a2' }))

    expect(readSession('/a', 't1')?.id).toBe('a1')
    expect(readSession('/b', 't1')?.id).toBe('b1')
    expect(readSession('/a', 't2')?.id).toBe('a2')
    expect(readSession('/b', 't2')).toBeNull()
  })

  it('clears one without touching the others', () => {
    writeSession('/a', 't1', session({ id: 'a1' }))
    writeSession('/a', 't2', session({ id: 'a2' }))
    clearSession('/a', 't1')

    expect(readSession('/a', 't1')).toBeNull()
    expect(readSession('/a', 't2')?.id).toBe('a2')
  })

  it('drops records older than a day on the next write', () => {
    writeSession('/a', 'old', session({ id: 'old', updatedAt: NOW }))
    writeSession('/a', 'new', session({ id: 'new', updatedAt: NOW + 25 * 60 * 60 * 1000 }))

    expect(readSession('/a', 'old')).toBeNull()
    expect(readSession('/a', 'new')?.id).toBe('new')
  })

  it('survives nonsense in storage rather than throwing into the host', () => {
    writeSlice('bridgeSessions', '{ not json')
    expect(readSession('/a', 't1')).toBeNull()

    writeSlice('bridgeSessions', { bad: { id: 5 }, worse: null })
    expect(readSession('/a', 't1')).toBeNull()
  })

  it('keeps the good entries when one is malformed', () => {
    writeSession('/a', 't1', session({ id: 'good' }))
    const raw = readSlice('bridgeSessions', (r) => r as Record<string, unknown>)
    raw['junk'] = { id: 7 }
    writeSlice('bridgeSessions', raw)

    expect(readSession('/a', 't1')?.id).toBe('good')
  })

  it('ignores blocked storage', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      expect(() => writeSession('/a', 't1', session())).not.toThrow()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('shouldResume', () => {
  it('resumes a small, recent session', () => {
    expect(shouldResume(session(), NOW)).toBe(true)
  })

  it('refuses when there is nothing stored', () => {
    expect(shouldResume(null, NOW)).toBe(false)
  })

  // Replaying more than this costs more than a fresh preamble would.
  it('refuses once the context outgrows a fresh start', () => {
    expect(shouldResume(session({ contextTokens: MAX_CONTEXT_TOKENS }), NOW)).toBe(true)
    expect(shouldResume(session({ contextTokens: MAX_CONTEXT_TOKENS + 1 }), NOW)).toBe(false)
  })

  // A cold cache re-writes the whole context at write rates, which loses to a
  // fresh start at any size — so this rule has no size test of its own.
  it('refuses once the prompt cache has gone cold, however small', () => {
    expect(shouldResume(session({ contextTokens: 10 }), NOW + CACHE_TTL_MS - 1)).toBe(true)
    expect(shouldResume(session({ contextTokens: 10 }), NOW + CACHE_TTL_MS + 1)).toBe(false)
  })
})
