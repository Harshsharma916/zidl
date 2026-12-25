import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { STORE_KEY, readSlice, writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

// Every slice coerces its own raw value, so these stand in for the real ones.
const asString = (fallback: string) => (raw: unknown) => (typeof raw === 'string' ? raw : fallback)

describe('store', () => {
  it('keeps every slice under one localStorage entry', () => {
    writeSlice('theme', 'dark')
    writeSlice('ui', { open: true })

    expect(Object.keys(localStorage)).toEqual([STORE_KEY])
    expect(readSlice('theme', asString('light'))).toBe('dark')
  })

  it('coerces a missing slice to the caller default', () => {
    expect(readSlice('theme', asString('light'))).toBe('light')
  })

  it('leaves the other slices alone when one is written', () => {
    writeSlice('theme', 'dark')
    writeSlice('migrated', '1700000000')

    expect(readSlice('theme', asString('light'))).toBe('dark')
    expect(readSlice('migrated', asString(''))).toBe('1700000000')
  })

  it('drops a slice written as null', () => {
    writeSlice('activeProject', { id: 'p1' })
    writeSlice('activeProject', null)

    expect(readSlice('activeProject', (r) => r ?? null)).toBeNull()
  })

  // One bad slice used to cost one subsystem its state. Merged into a single
  // blob it must still cost exactly that, not everybody's.
  it('confines a corrupt slice to itself', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ theme: 'dark', ui: 'not-an-object' }))

    expect(readSlice('ui', (r) => (r && typeof r === 'object' ? r : { open: false }))).toEqual({ open: false })
    expect(readSlice('theme', asString('light'))).toBe('dark')
  })

  it('falls back to defaults when the blob is not JSON', () => {
    localStorage.setItem(STORE_KEY, '{ not json')
    expect(readSlice('theme', asString('light'))).toBe('light')
  })

  it('returns the default when localStorage throws on read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readSlice('theme', asString('light'))).toBe('light')
  })

  it('swallows a localStorage write that throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => writeSlice('theme', 'dark')).not.toThrow()
  })

  it('reads a slice a concurrent tab wrote, rather than a stale copy', () => {
    writeSlice('migrated', '1700000000')
    localStorage.setItem(STORE_KEY, JSON.stringify({ migrated: '1800000000' }))
    expect(readSlice('migrated', asString(''))).toBe('1800000000')
  })

  describe('legacy fold', () => {
    it('carries the old per-feature keys into the blob and removes them', () => {
      localStorage.setItem('zidl.theme', 'dark')
      localStorage.setItem('zidl.ui', JSON.stringify({ open: true }))
      localStorage.setItem('zidl.bridge.token', 'tok')

      expect(readSlice('theme', asString('light'))).toBe('dark')
      expect(readSlice('bridgeToken', asString(''))).toBe('tok')
      expect(readSlice('ui', (r) => r as { open: boolean })).toEqual({ open: true })
      expect(localStorage.getItem('zidl.theme')).toBeNull()
      expect(localStorage.getItem('zidl.ui')).toBeNull()
      expect(localStorage.getItem('zidl.bridge.token')).toBeNull()
    })

    // The provider keys are deliberately NOT folded: a credential does not ride
    // along in the blob every unrelated read parses.
    it('leaves the per-provider API keys where they are', () => {
      localStorage.setItem('zidl.ai.key.anthropic', 'sk-ant-live')
      localStorage.setItem('zidl.theme', 'dark')

      readSlice('theme', asString('light'))

      expect(localStorage.getItem('zidl.ai.key.anthropic')).toBe('sk-ant-live')
      expect(JSON.parse(localStorage.getItem(STORE_KEY)!)).not.toHaveProperty('aiKeys')
    })

    it('does not run once the blob exists, so a stale legacy key cannot win', () => {
      writeSlice('theme', 'dark')
      localStorage.setItem('zidl.theme', 'light')

      expect(readSlice('theme', asString('light'))).toBe('dark')
      expect(localStorage.getItem('zidl.theme')).toBe('light')
    })

    it('writes nothing when there is no legacy state to carry', () => {
      expect(readSlice('theme', asString('light'))).toBe('light')
      expect(localStorage.getItem(STORE_KEY)).toBeNull()
    })
  })
})
