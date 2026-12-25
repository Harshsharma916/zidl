import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { demoPing, isZidlHost, versionFromSrc } from '../utils/demoPing'
import { parseConfig } from '../utils/config'

const API = 'https://be.zidl.io'
const NOW = 1_790_000_000_000
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
})
afterEach(() => vi.restoreAllMocks())

const lastBody = () => JSON.parse(String((vi.mocked(fetch).mock.calls.at(-1)?.[1] as RequestInit).body))

describe('demoPing', () => {
  it('sends an anonymous id, the host and the version, without cookies', () => {
    expect(demoPing({ apiBase: API, win: window, version: '1.0.16', now: NOW })).toBe(true)
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe(`${API}/api/demo/ping`)
    expect((init as RequestInit).credentials).toBe('omit')
    const body = lastBody()
    expect(Object.keys(body).sort()).toEqual(['host', 'id', 'version'])
    expect(body.id).toMatch(/^dmo_[0-9a-f]{24}$/)
    expect(body.host).toBe(window.location.host)
    expect(body.version).toBe('1.0.16')
  })

  it('pings at most once a day, and keeps the same id', () => {
    demoPing({ apiBase: API, win: window, version: '1', now: NOW })
    const first = lastBody().id
    expect(demoPing({ apiBase: API, win: window, version: '1', now: NOW + DAY - 1 })).toBe(false)
    expect(demoPing({ apiBase: API, win: window, version: '1', now: NOW + DAY })).toBe(true)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
    expect(lastBody().id).toBe(first)
  })

  it('does nothing without an api base', () => {
    expect(demoPing({ apiBase: undefined, win: window, version: '1', now: NOW })).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('versionFromSrc', () => {
  it('reads the version out of the CDN path', () => {
    expect(versionFromSrc('https://cdn.zidl.io/v/1.0.16/embed.js')).toBe('1.0.16')
    expect(versionFromSrc('https://cdn.zidl.io/embed.js')).toBe('')
    expect(versionFromSrc(null)).toBe('')
  })
})

describe('never counting zidl.io itself', () => {
  it('recognises zidl.io and its subdomains only', () => {
    expect(isZidlHost('zidl.io')).toBe(true)
    expect(isZidlHost('www.zidl.io')).toBe(true)
    expect(isZidlHost('WWW.ZIDL.IO.')).toBe(true)
    expect(isZidlHost('notzidl.io')).toBe(false)
    expect(isZidlHost('localhost')).toBe(false)
  })

  it('reads data-demo-ping="off" from the embed tag, on by default', () => {
    const tag = (attrs: Record<string, string>) => {
      const s = document.createElement('script')
      for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v)
      return s
    }
    expect(parseConfig(tag({ 'data-demo-ping': 'off' }), window).demoPing).toBe(false)
    expect(parseConfig(tag({ 'data-demo-ping': ' OFF ' }), window).demoPing).toBe(false)
    expect(parseConfig(tag({}), window).demoPing).toBe(true)
  })
})
