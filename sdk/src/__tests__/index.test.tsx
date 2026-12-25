import { describe, it, expect, beforeEach, vi } from 'vitest'
import { activate, whenBodyReady } from '../index'

beforeEach(async () => {
  document.getElementById('zidl-root')?.remove()
})

describe('activate', () => {
  it('does not mount in production', () => {
    expect(activate({ env: 'production', force: false }, window, document)).toBe(false)
    expect(document.getElementById('zidl-root')).toBeNull()
  })

  it('mounts in development', () => {
    expect(activate({ env: 'development', force: false, commit: 'x' }, window, document)).toBe(true)
    expect(document.getElementById('zidl-root')).not.toBeNull()
  })
})

describe('a key in a build with no Zidl server', () => {
  it('says once why the key does nothing', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    activate({ env: 'development', force: false, apiBase: undefined, zidlKey: 'zk_1' }, window, document)
    expect(info).toHaveBeenCalledTimes(1)
    expect(String(info.mock.calls[0][0])).toContain('no Zidl server')
    info.mockRestore()
  })

  it('says nothing without a key', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    activate({ env: 'development', force: false }, window, document)
    expect(info).not.toHaveBeenCalled()
    info.mockRestore()
  })
})

describe('whenBodyReady', () => {
  it('runs the callback immediately when document.body already exists', () => {
    let called = false
    whenBodyReady(document, () => {
      called = true
    })
    expect(called).toBe(true)
  })

  it('defers the callback until DOMContentLoaded when body is missing', () => {
    let called = false
    let handler: (() => void) | undefined
    const fakeDoc = {
      body: null,
      addEventListener: (type: string, cb: () => void) => {
        if (type === 'DOMContentLoaded') handler = cb
      },
    } as unknown as Document
    whenBodyReady(fakeDoc, () => {
      called = true
    })
    expect(called).toBe(false)
    expect(handler).toBeTypeOf('function')
    handler?.()
    expect(called).toBe(true)
  })
})
