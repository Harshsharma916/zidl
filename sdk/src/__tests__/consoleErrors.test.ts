import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ensureConsoleErrors, recentConsoleErrors, resetConsoleErrors } from '@/utils/consoleErrors'

beforeEach(() => resetConsoleErrors())
afterEach(() => resetConsoleErrors())

describe('console errors for the prompt', () => {
  it('reports nothing before anything is installed', () => {
    expect(recentConsoleErrors()).toEqual([])
  })

  it('collects what the host page logs once installed', () => {
    ensureConsoleErrors()
    console.error('Uncaught TypeError: x is not a function')
    expect(recentConsoleErrors()).toContain('Uncaught TypeError: x is not a function')
  })

  // Called on every mount, so this has to be free the second time.
  it('installs once however often it is called', () => {
    ensureConsoleErrors()
    ensureConsoleErrors()
    ensureConsoleErrors()
    console.error('boom')

    expect(recentConsoleErrors().filter((e) => e === 'boom')).toHaveLength(1)
  })

  it('leaves the host console working', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      ensureConsoleErrors()
      console.error('still forwarded')
      expect(spy).toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it('puts the console back when reset', () => {
    const before = console.error
    ensureConsoleErrors()
    expect(console.error).not.toBe(before)
    resetConsoleErrors()
    expect(console.error).toBe(before)
  })
})
