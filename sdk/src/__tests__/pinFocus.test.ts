import { describe, it, expect, beforeEach, vi } from 'vitest'
import { rememberFocusedPin, takeFocusedPin } from '../utils/pinFocus'

beforeEach(() => sessionStorage.clear())

describe('pin focus handoff', () => {
  it('carries the id across the navigation', () => {
    rememberFocusedPin('task-1')
    expect(takeFocusedPin()).toBe('task-1')
  })

  it('is consumed on read, so an unrelated later reload does not re-highlight', () => {
    // The highlight belongs to the navigation that asked for it. Left in place
    // it would fire again the next time the tab reloaded for any reason.
    rememberFocusedPin('task-1')
    expect(takeFocusedPin()).toBe('task-1')
    expect(takeFocusedPin()).toBeNull()
  })

  it('returns null when nothing was requested', () => {
    expect(takeFocusedPin()).toBeNull()
  })

  it('degrades quietly when storage is blocked', () => {
    // Sandboxed host contexts throw on storage. The jump must still navigate —
    // losing the highlight is acceptable, throwing into the host page is not.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => rememberFocusedPin('task-1')).not.toThrow()
    expect(takeFocusedPin()).toBeNull()
    vi.restoreAllMocks()
  })
})
