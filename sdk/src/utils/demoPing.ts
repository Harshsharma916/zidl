/**
 * The anonymous demo-mode ping. With no zidl key the panel otherwise talks to
 * no server at all, so without this a keyless install is invisible. At most
 * once a day per browser it sends three things to /api/demo/ping:
 *
 *   id       a random id this browser made up and keeps in localStorage
 *   host     the page's hostname (and port), e.g. localhost:5173
 *   version  the SDK version, read from the CDN path it was served from
 *
 * No cookies, no path or query, no page content, nothing about the person.
 * Fire-and-forget: a failure is ignored, because the SDK must never break the
 * host app over a count.
 */

const ID_KEY = 'zidl.demoInstallId'
const LAST_KEY = 'zidl.demoPingAt'
const DAY_MS = 24 * 60 * 60 * 1000
const ID = /^dmo_[A-Za-z0-9_-]{16,48}$/

/** Zidl's own pages (the live demo on zidl.io) are never counted. */
export function isZidlHost(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.$/, '')
  return name === 'zidl.io' || name.endsWith('.zidl.io')
}

/** `https://cdn.zidl.io/v/1.0.16/embed.js` → `1.0.16`; anything else → ''. */
export function versionFromSrc(src: string | null | undefined): string {
  const m = src?.match(/\/v\/([0-9A-Za-z.+-]{1,32})\//)
  return m ? m[1] : ''
}

function randomId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return 'dmo_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Sends the ping if one is due. Returns whether it sent one. */
export function demoPing(opts: {
  apiBase: string | undefined
  win: Window
  version: string
  now?: number
}): boolean {
  const { apiBase, win, version, now = Date.now() } = opts
  if (!apiBase || isZidlHost(win.location.hostname)) return false
  try {
    const store = win.localStorage
    const last = Number(store.getItem(LAST_KEY) ?? 0)
    if (now - last < DAY_MS) return false

    let id = store.getItem(ID_KEY) ?? ''
    if (!ID.test(id)) {
      id = randomId()
      store.setItem(ID_KEY, id)
    }
    store.setItem(LAST_KEY, String(now))

    void fetch(`${apiBase}/api/demo/ping`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, host: win.location.host, version }),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {})
    return true
  } catch {
    // Storage blocked (private window, sandboxed iframe): skip rather than
    // ping on every load with a fresh id.
    return false
  }
}
