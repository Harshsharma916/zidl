import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { isPhone, parseConfig, resolveApiEnv, shouldActivate } from '../utils/config'

function scriptWith(attrs: Record<string, string>): HTMLScriptElement {
  const s = document.createElement('script')
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v)
  return s
}

beforeEach(() => {
  delete (window as unknown as { __ZILD_COMMIT__?: string }).__ZILD_COMMIT__
  document.head.querySelector('meta[name="zidl-commit"]')?.remove()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('parseConfig', () => {
  it('reads env/commit/force from data attributes', () => {
    const c = parseConfig(
      scriptWith({ 'data-env': 'staging', 'data-commit': 'sha1' }),
      window,
    )
    expect(c.env).toBe('staging')
    expect(c.commit).toBe('sha1')
    expect(c.force).toBe(false)
  })

  it('does NOT read apiBase/zidlKey from the embed snippet — env only', () => {
    // Legacy data-api/data-project must be ignored now.
    const c = parseConfig(
      scriptWith({ 'data-project': 'app', 'data-env': 'staging', 'data-api': 'https://snippet' }),
      window,
    )
    expect((c as unknown as Record<string, unknown>).project).toBeUndefined()
    expect(c.apiBase).not.toBe('https://snippet')
  })

  it('takes apiBase from the env file, but never the key', () => {
    vi.stubEnv('VITE_ZIDL_API_BASE', 'http://env.test')
    vi.stubEnv('VITE_ZIDL_KEY', 'pk_env')
    const c = parseConfig(scriptWith({ 'data-env': 'development' }), window)
    expect(c.apiBase).toBe('http://env.test')
    expect(c.zidlKey).toBeUndefined()
  })

  it('defaults env to production and force to false when absent', () => {
    expect(parseConfig(scriptWith({}), window).env).toBe('production')
  })

  it('resolves commit from window global when the attribute is absent', () => {
    ;(window as unknown as { __ZILD_COMMIT__?: string }).__ZILD_COMMIT__ = 'sha-win'
    expect(parseConfig(scriptWith({ 'data-env': 'development' }), window).commit).toBe('sha-win')
  })

  it('resolves commit from a meta tag as the last fallback', () => {
    const m = document.createElement('meta')
    m.name = 'zidl-commit'; m.content = 'sha-meta'
    document.head.appendChild(m)
    expect(parseConfig(scriptWith({}), window).commit).toBe('sha-meta')
  })

  it('sets force when data-force is present', () => {
    expect(parseConfig(scriptWith({ 'data-force': '' }), window).force).toBe(true)
  })
})

describe('resolveApiEnv', () => {
  it('reads apiBase from the VITE_ env var', () => {
    vi.stubEnv('VITE_ZIDL_API_BASE', 'http://api.example')
    expect(resolveApiEnv()).toEqual({ apiBase: 'http://api.example' })
  })

  it('returns undefined for a missing/empty var', () => {
    vi.stubEnv('VITE_ZIDL_API_BASE', '')
    expect(resolveApiEnv()).toEqual({ apiBase: undefined })
  })
})

describe('zidl key resolution', () => {
  // The key authenticates the shared board (x-zidl-activation), so parseConfig
  // must actually produce one — spreading resolveApiEnv() last must not blank
  // it out.
  it('takes the key from the embed tag when present', () => {
    vi.stubEnv('VITE_ZIDL_KEY', 'zk_from_env')
    expect(parseConfig(scriptWith({ 'data-zidl-key': 'zk_from_tag' }), window).zidlKey).toBe(
      'zk_from_tag',
    )
  })

  // A customer's script tag written before the rename must keep working; the
  // spelling change is ours to absorb, not theirs to redeploy for.
  it('accepts the pre-rename data-zild-key', () => {
    vi.stubEnv('VITE_ZIDL_KEY', 'zk_from_env')
    expect(parseConfig(scriptWith({ 'data-zild-key': 'zk_old_tag' }), window).zidlKey).toBe(
      'zk_old_tag',
    )
  })

  it('prefers the current spelling when a tag carries both', () => {
    expect(
      parseConfig(
        scriptWith({ 'data-zidl-key': 'zk_new', 'data-zild-key': 'zk_old' }),
        window,
      ).zidlKey,
    ).toBe('zk_new')
  })

  // Demo mode is the tag carrying no key: an env-file key must not stand in
  // for it, and the apiBase spread must not blank a real one.
  it('is demo (no key) without the attribute, even with an env key', () => {
    vi.stubEnv('VITE_ZIDL_API_BASE', 'http://api.example')
    vi.stubEnv('VITE_ZIDL_KEY', 'zk_from_env')
    const config = parseConfig(scriptWith({}), window)
    expect(config.zidlKey).toBeUndefined()
    expect(config.apiBase).toBe('http://api.example')
    expect(parseConfig(scriptWith({ 'data-zidl-key': 'zk_tag' }), window).zidlKey).toBe('zk_tag')
  })

  it('treats a blank or unfilled-template key as no key', () => {
    expect(parseConfig(scriptWith({ 'data-zidl-key': '' }), window).zidlKey).toBeUndefined()
    expect(parseConfig(scriptWith({ 'data-zidl-key': '   ' }), window).zidlKey).toBeUndefined()
    expect(parseConfig(scriptWith({ 'data-zidl-key': '%VITE_ZIDL_KEY%' }), window).zidlKey).toBeUndefined()
    expect(parseConfig(scriptWith({ 'data-zidl-key': ' zk_1 ' }), window).zidlKey).toBe('zk_1')
  })
})

describe('shouldActivate', () => {
  it('activates for development and staging, not production', () => {
    expect(shouldActivate({ env: 'development', force: false })).toBe(true)
    expect(shouldActivate({ env: 'staging', force: false })).toBe(true)
    expect(shouldActivate({ env: 'production', force: false })).toBe(false)
  })
  it('activates in production only when forced', () => {
    expect(shouldActivate({ env: 'production', force: true })).toBe(true)
  })
})

describe('data-hosts', () => {
  it('parses a comma list, tolerating spaces, case and a pasted port', () => {
    const c = parseConfig(
      scriptWith({ 'data-hosts': 'localhost:3000, Staging.Acme.com ,127.0.0.1' }),
      window,
    )
    expect(c.hosts).toEqual(['localhost', 'staging.acme.com', '127.0.0.1'])
  })

  // A build that interpolated nothing must not become a rule that matches
  // nothing (silently dead) or everything (overlay in front of customers) —
  // it falls back to env, which defaults to production, which is inert.
  it('treats an empty attribute as absent', () => {
    expect(parseConfig(scriptWith({ 'data-hosts': '' }), window).hosts).toBeUndefined()
    expect(parseConfig(scriptWith({ 'data-hosts': ' , ' }), window).hosts).toBeUndefined()
    expect(parseConfig(scriptWith({}), window).hosts).toBeUndefined()
  })

  it('mounts only on a listed host', () => {
    const config = { env: 'production', force: false, hosts: ['localhost', 'staging.acme.com'] }
    expect(shouldActivate(config, 'localhost')).toBe(true)
    expect(shouldActivate(config, 'staging.acme.com')).toBe(true)
    expect(shouldActivate(config, 'acme.com')).toBe(false)
    expect(shouldActivate(config, 'www.acme.com')).toBe(false)
  })

  // The point of the attribute: a staging branch built in production mode still
  // mounts, and the same tag on the real domain does not.
  it('ignores how the app was built', () => {
    const hosts = ['staging.acme.com']
    expect(shouldActivate({ env: 'production', force: false, hosts }, 'staging.acme.com')).toBe(true)
    expect(shouldActivate({ env: 'development', force: false, hosts }, 'acme.com')).toBe(false)
  })

  it('matches subdomains under a wildcard, but not the apex it protects', () => {
    const config = { env: 'production', force: false, hosts: ['*.vercel.app'] }
    expect(shouldActivate(config, 'my-app-git-feat.vercel.app')).toBe(true)
    expect(shouldActivate(config, 'deep.preview.vercel.app')).toBe(true)
    expect(shouldActivate(config, 'vercel.app')).toBe(false)
    // A near-miss that a naive endsWith would wrongly accept.
    expect(shouldActivate(config, 'notvercel.app')).toBe(false)
  })

  it('accepts a bare * for "anywhere"', () => {
    expect(shouldActivate({ env: 'production', force: false, hosts: ['*'] }, 'acme.com')).toBe(true)
  })

  it('is case- and port-insensitive at match time', () => {
    const config = { env: 'production', force: false, hosts: ['Staging.Acme.com'] }
    expect(shouldActivate(config, 'STAGING.acme.com')).toBe(true)
  })

  it('still lets force through', () => {
    const hosts = ['staging.acme.com']
    expect(shouldActivate({ env: 'production', force: true, hosts }, 'acme.com')).toBe(true)
  })

  it('leaves the env rule alone when no hosts are given', () => {
    expect(shouldActivate({ env: 'development', force: false }, 'acme.com')).toBe(true)
    expect(shouldActivate({ env: 'production', force: false }, 'localhost')).toBe(false)
  })
})

describe('device gate', () => {
  /** A window answering both gate queries as the given device would. */
  const device = (touchOnly: boolean, w: number, h: number) =>
    ({
      matchMedia: (query: string) => ({
        matches: query.includes('pointer: coarse')
          ? touchOnly
          : w >= 600 && h >= 600,
      }),
    }) as Pick<Window, 'matchMedia'>

  const phone = device(true, 430, 932)
  // Wide but short — what a bare min-width would misread as a tablet.
  const phoneLandscape = device(true, 932, 430)
  const tablet = device(true, 810, 1080)
  const tabletLandscape = device(true, 1080, 810)
  const desktop = device(false, 1440, 900)
  // Touch screen, but the mouse is still the primary pointer.
  const touchLaptop = device(false, 1440, 900)

  it('counts handsets as phones, in either orientation', () => {
    expect(isPhone(phone)).toBe(true)
    expect(isPhone(phoneLandscape)).toBe(true)
  })

  it('does not count tablets, laptops or desktops as phones', () => {
    expect(isPhone(tablet)).toBe(false)
    expect(isPhone(tabletLandscape)).toBe(false)
    expect(isPhone(touchLaptop)).toBe(false)
    expect(isPhone(desktop)).toBe(false)
  })

  it('counts a browser without matchMedia as desktop', () => {
    expect(isPhone({} as Pick<Window, 'matchMedia'>)).toBe(false)
    expect(isPhone(undefined)).toBe(false)
  })

  it('does not activate on a phone, whatever the host rule says', () => {
    const hosts = ['staging.acme.com']
    expect(shouldActivate({ env: 'development', force: false }, 'localhost', phone)).toBe(false)
    expect(shouldActivate({ env: 'production', force: false, hosts }, 'staging.acme.com', phone)).toBe(false)
    expect(shouldActivate({ env: 'production', force: false, hosts: ['*'] }, 'acme.com', phone)).toBe(false)
  })

  it('activates on a tablet exactly as it would on a desktop', () => {
    const hosts = ['staging.acme.com']
    expect(shouldActivate({ env: 'production', force: false, hosts }, 'staging.acme.com', tablet)).toBe(true)
    expect(shouldActivate({ env: 'development', force: false }, 'localhost', tablet)).toBe(true)
    // The device gate is not a bypass: the host rule still bites.
    expect(shouldActivate({ env: 'production', force: false, hosts }, 'acme.com', tablet)).toBe(false)
  })

  it('leaves the desktop rules untouched', () => {
    const hosts = ['staging.acme.com']
    expect(shouldActivate({ env: 'production', force: false, hosts }, 'staging.acme.com', desktop)).toBe(true)
    expect(shouldActivate({ env: 'development', force: false }, 'localhost', desktop)).toBe(true)
  })

  it('still lets force through on a phone', () => {
    expect(shouldActivate({ env: 'production', force: true }, 'acme.com', phone)).toBe(true)
  })
})
