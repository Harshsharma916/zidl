// Exercises the real sdk/loader/embed.loader.js artifact rather than a
// reimplementation of it — the template is what gets uploaded, so it is what
// has to be correct.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const LOADER_TEMPLATE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../loader/embed.loader.js',
)

const TEMPLATE = readFileSync(LOADER_TEMPLATE, 'utf8')
const VERSION = '1.2.3'

type Win = Window & typeof globalThis & { __ZIDL_LOADED__?: number }

/** Stand in for the customer's <script src="https://cdn.zidl.io/embed.js" …>. */
function embedTag(src: string, attrs: Record<string, string> = {}): HTMLScriptElement {
  const el = document.createElement('script')
  el.src = src
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  return el
}

/**
 * Run the rendered loader with `tag` as document.currentScript. jsdom's
 * currentScript is a getter, so it has to be shadowed for the duration.
 */
function runLoader(tag: HTMLScriptElement | null, version = VERSION): void {
  Object.defineProperty(document, 'currentScript', { value: tag, configurable: true })
  try {
    new Function(TEMPLATE.split('__ZIDL_VERSION__').join(version))()
  } finally {
    Object.defineProperty(document, 'currentScript', { value: null, configurable: true })
  }
}

const injected = () =>
  [...document.querySelectorAll('script')].filter((s) => s.src.includes('/v/'))

const preloads = () =>
  [...document.querySelectorAll('link[rel="preload"]')] as HTMLLinkElement[]

/**
 * Point the loader at `hostname` (and optionally a query string). jsdom's
 * location is a getter, so it is swapped wholesale and put back afterwards —
 * the real descriptor is captured once, before any test can stub over it.
 */
const REAL_LOCATION = Object.getOwnPropertyDescriptor(window, 'location')!
function atHost(hostname: string, search = ''): void {
  Object.defineProperty(window, 'location', {
    value: { hostname, search, href: `https://${hostname}/${search}` },
    configurable: true,
  })
}

/**
 * Answer the loader's two device probes as the given device would. jsdom leaves
 * every query unmatched, so only the touch cases need a stub.
 */
const REAL_MATCH_MEDIA = window.matchMedia
function onDevice(touchOnly: boolean, w: number, h: number): void {
  window.matchMedia = ((query: string) => ({
    ...REAL_MATCH_MEDIA(query),
    matches: query.includes('pointer: coarse') ? touchOnly : w >= 600 && h >= 600,
  })) as typeof window.matchMedia
}
const onPhone = () => onDevice(true, 430, 932)
const onTablet = () => onDevice(true, 810, 1080)

beforeEach(() => {
  delete (window as Win).__ZIDL_LOADED__
  document.head.innerHTML = ''
})

afterEach(() => {
  delete (window as Win).__ZIDL_LOADED__
  document.head.innerHTML = ''
  sessionStorage.clear()
  window.matchMedia = REAL_MATCH_MEDIA
  Object.defineProperty(window, 'location', REAL_LOCATION)
})

describe('embed loader', () => {
  it('injects the versioned bundle from its own origin', () => {
    runLoader(embedTag('https://cdn.zidl.io/embed.js'))

    expect(injected()).toHaveLength(1)
    expect(injected()[0].src).toBe('https://cdn.zidl.io/v/1.2.3/embed.js')
  })

  it('resolves the version folder relative to a nested path', () => {
    runLoader(embedTag('https://example.test/assets/zidl/embed.js'))

    expect(injected()[0].src).toBe('https://example.test/assets/zidl/v/1.2.3/embed.js')
  })

  it('strips a query string along with the filename', () => {
    runLoader(embedTag('https://cdn.zidl.io/embed.js?cachebust=7'))

    expect(injected()[0].src).toBe('https://cdn.zidl.io/v/1.2.3/embed.js')
  })

  it('forwards every data-* attribute to the injected script', () => {
    runLoader(
      embedTag('https://cdn.zidl.io/embed.js', {
        'data-env': 'development',
        'data-zidl-key': 'zk_customer',
        'data-commit': 'abc123',
        'data-force': '',
      }),
    )

    const script = injected()[0]
    expect(script.getAttribute('data-env')).toBe('development')
    expect(script.getAttribute('data-zidl-key')).toBe('zk_customer')
    expect(script.getAttribute('data-commit')).toBe('abc123')
    expect(script.hasAttribute('data-force')).toBe(true)
  })

  it('does not forward non-data attributes onto the injected script', () => {
    runLoader(
      embedTag('https://cdn.zidl.io/embed.js', { async: '', defer: '', id: 'zidl-tag' }),
    )

    const script = injected()[0]
    expect(script.hasAttribute('defer')).toBe(false)
    expect(script.hasAttribute('id')).toBe(false)
    // src must be the versioned URL, never a copy of the loader's own.
    expect(script.src).toBe('https://cdn.zidl.io/v/1.2.3/embed.js')
  })

  it('preloads embed.css as a cross-origin fetch, matching injectShadowStyles', () => {
    runLoader(embedTag('https://cdn.zidl.io/embed.js'))

    const [link] = preloads()
    expect(link.href).toBe('https://cdn.zidl.io/v/1.2.3/embed.css')
    // injectShadowStyles uses fetch(), so as="style" would miss the cache and
    // download the 279KB stylesheet a second time.
    expect(link.as).toBe('fetch')
    expect(link.crossOrigin).toBe('anonymous')
  })

  it('injects nothing on a second inclusion', () => {
    runLoader(embedTag('https://cdn.zidl.io/embed.js'))
    runLoader(embedTag('https://cdn.zidl.io/embed.js'))

    expect(injected()).toHaveLength(1)
    expect(preloads()).toHaveLength(1)
  })

  it('no-ops when document.currentScript is null', () => {
    runLoader(null)

    expect(injected()).toHaveLength(0)
    // The guard flag stays unset so a later valid inclusion still works.
    expect((window as Win).__ZIDL_LOADED__).toBeUndefined()
  })

  it('still carries the placeholder the publish step substitutes', () => {
    expect(TEMPLATE).toContain('__ZIDL_VERSION__')
  })
})

describe('embed loader host gate', () => {
  it('injects nothing when the page host is not in data-hosts', () => {
    atHost('acme.com')

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(0)
    expect(preloads()).toHaveLength(0)
  })

  it('leaves the guard flag unset when the host gate blocks, so a second tag can still load', () => {
    atHost('acme.com')

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))
    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'acme.com' }))

    expect(injected()).toHaveLength(1)
    expect(preloads()).toHaveLength(1)
  })

  it('injects when the page host is listed, ignoring case and port', () => {
    atHost('staging.acme.com')

    runLoader(
      embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'Staging.Acme.com:3000, other.test' }),
    )

    expect(injected()).toHaveLength(1)
    expect(preloads()).toHaveLength(1)
  })

  it('matches subdomains but not the bare domain for a *. pattern', () => {
    atHost('preview-7.vercel.app')
    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': '*.vercel.app' }))
    expect(injected()).toHaveLength(1)

    document.head.innerHTML = ''
    delete (window as Win).__ZIDL_LOADED__
    atHost('vercel.app')
    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': '*.vercel.app' }))
    expect(injected()).toHaveLength(0)
  })

  it('injects everywhere for a bare * pattern', () => {
    atHost('acme.com')

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': '*' }))

    expect(injected()).toHaveLength(1)
  })

  it('treats a data-hosts that parses to nothing as absent, leaving the rule to the bundle', () => {
    atHost('acme.com')

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': ' , ' }))

    expect(injected()).toHaveLength(1)
  })

  it('loads on an unlisted host when data-force is set', () => {
    atHost('acme.com')

    runLoader(
      embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com', 'data-force': '' }),
    )

    expect(injected()).toHaveLength(1)
  })
})

describe('embed loader device gate', () => {
  it('downloads nothing on a phone, even on an allowed host', () => {
    atHost('staging.acme.com')
    onPhone()

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(0)
    // The bytes are the point — not even the CSS preload goes out.
    expect(preloads()).toHaveLength(0)
    expect((window as Win).__ZIDL_LOADED__).toBeUndefined()
  })

  it('downloads nothing on a phone held in landscape, which is wide but short', () => {
    atHost('staging.acme.com')
    onDevice(true, 932, 430)

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(0)
  })

  it('loads on a tablet, in either orientation', () => {
    atHost('staging.acme.com')
    onTablet()
    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))
    expect(injected()).toHaveLength(1)

    document.head.innerHTML = ''
    delete (window as Win).__ZIDL_LOADED__
    onDevice(true, 1080, 810)
    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))
    expect(injected()).toHaveLength(1)
  })

  it('still applies the host rule on a tablet — the device gate is not a bypass', () => {
    atHost('acme.com')
    onTablet()

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(0)
  })

  it('still loads on a touchscreen laptop, where the primary pointer is a mouse', () => {
    atHost('staging.acme.com')
    onDevice(false, 1440, 900)

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(1)
  })

  it('loads when the browser cannot answer the query at all', () => {
    atHost('staging.acme.com')
    // @ts-expect-error - modelling a browser without matchMedia
    window.matchMedia = undefined

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-hosts': 'staging.acme.com' }))

    expect(injected()).toHaveLength(1)
  })

  it('loads on a phone when data-force is set', () => {
    atHost('acme.com')
    onPhone()

    runLoader(embedTag('https://cdn.zidl.io/embed.js', { 'data-force': '' }))

    expect(injected()).toHaveLength(1)
  })
})
