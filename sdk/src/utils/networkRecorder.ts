import { BRIDGE_BASE } from './bridge'

// Records the host page's fetch/XHR calls while the chat's record button is
// on, so the next message can show the model what the page actually sent and
// got back. Wraps only while recording; a module singleton so collapsing the
// panel (which unmounts the chat) keeps the take, and mirrored to
// sessionStorage so a reload of the tab does too.

export interface NetworkEntry {
  method: string
  url: string
  /** null when the request never got a response. */
  status: number | null
  ms: number
  error?: string
  requestBody?: string
  responseBody?: string
  /** A marker, not a call: the page reloaded here mid-recording. */
  reload?: true
}

export const MAX_ENTRIES = 50
export const MAX_REQUEST_BODY = 1000
export const MAX_RESPONSE_BODY = 2000
export const MAX_LOG = 12000

// Zidl's own traffic: the model would mostly be reading about itself.
const OWN_ORIGINS = [
  BRIDGE_BASE,
  'https://api.anthropic.com',
  'https://api.openai.com',
  'https://openrouter.ai',
  'https://cdn.zidl.io',
]
const SECRET_PARAM = /token|key|secret|pass|auth|session|sig|code|jwt/i
const READABLE = /json|text\/(?!event-stream)|xml|javascript|x-www-form-urlencoded/i

const STORE_KEY = 'zidl.network'

let recording = false
let entries: NetworkEntry[] = []
let hydrated = false
/** The tab reloaded while recording; resumeNetworkRecording picks it back up. */
let resumePending = false
let storage: Storage | null = null
let ignored = new Set<string>()
const listeners = new Set<() => void>()
let restore: (() => void) | null = null

function save() {
  try {
    storage?.setItem(STORE_KEY, JSON.stringify({ recording, entries }))
  } catch {
    /* blocked or full storage: the take just will not survive a reload */
  }
}

/** Reads what a previous load of this tab left, once. */
function hydrate(win: Window = window) {
  if (hydrated) return
  hydrated = true
  try {
    storage = win.sessionStorage
    const raw = storage.getItem(STORE_KEY)
    if (!raw) return
    const stored = JSON.parse(raw) as { recording?: boolean; entries?: NetworkEntry[] }
    if (Array.isArray(stored.entries)) entries = stored.entries.slice(-MAX_ENTRIES)
    resumePending = Boolean(stored.recording)
  } catch {
    storage = null
  }
}

const notify = () => {
  save()
  listeners.forEach((fn) => fn())
}

export function subscribeNetwork(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function isRecordingNetwork(): boolean {
  hydrate()
  return recording || resumePending
}

export function networkEntryCount(): number {
  hydrate()
  return entries.filter((e) => !e.reload).length
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}… (${text.length - max} more chars)` : text
}

function originOf(url: string, base: string): string | null {
  try {
    return new URL(url, base).origin
  } catch {
    return null
  }
}

/** Same-origin calls read as paths; secret-looking query values are blanked. */
function displayUrl(url: string, base: string): string {
  try {
    const u = new URL(url, base)
    for (const name of [...u.searchParams.keys()]) {
      if (SECRET_PARAM.test(name)) u.searchParams.set(name, 'REDACTED')
    }
    const here = new URL(base).origin
    return u.origin === here ? `${u.pathname}${u.search}` : u.href
  } catch {
    return url
  }
}

function bodyText(body: unknown): string | undefined {
  if (typeof body === 'string') return clip(body, MAX_REQUEST_BODY)
  if (body instanceof URLSearchParams) return clip(body.toString(), MAX_REQUEST_BODY)
  if (body == null) return undefined
  return `(${Object.prototype.toString.call(body).slice(8, -1)})`
}

function push(entry: NetworkEntry) {
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.shift()
  notify()
}

type RecordOptions = { ignore?: (string | undefined)[] }

export function startNetworkRecording(win: Window = window, opts: RecordOptions = {}): void {
  hydrate(win)
  if (recording) return
  resumePending = false
  entries = []
  install(win, opts)
}

/** After a reload: carries on a recording the previous page left running. */
export function resumeNetworkRecording(win: Window = window, opts: RecordOptions = {}): void {
  hydrate(win)
  if (recording || !resumePending) return
  resumePending = false
  entries.push({ method: '', url: '', status: null, ms: 0, reload: true })
  install(win, opts)
}

function install(win: Window, opts: RecordOptions): void {
  const base = win.location.href
  ignored = new Set(
    [...OWN_ORIGINS, ...(opts.ignore ?? [])].map((u) => (u ? originOf(u, base) : null)).filter(Boolean) as string[],
  )
  const skip = (url: string) => {
    const origin = originOf(url, base)
    return !origin || ignored.has(origin)
  }

  const origFetch = win.fetch
  const wrappedFetch: typeof fetch = async function (input, init) {
    if (!recording) return origFetch.call(win, input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (skip(url)) return origFetch.call(win, input, init)
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    const started = performance.now()
    const entry: NetworkEntry = { method, url: displayUrl(url, base), status: null, ms: 0, requestBody: bodyText(init?.body) }
    try {
      const res = await origFetch.call(win, input, init)
      entry.status = res.status
      entry.ms = Math.round(performance.now() - started)
      push(entry)
      // Read off a clone so the page's own read is untouched; streams are skipped.
      if (READABLE.test(res.headers.get('content-type') ?? '')) {
        res
          .clone()
          .text()
          .then((t) => {
            entry.responseBody = clip(t, MAX_RESPONSE_BODY)
            save()
          })
          .catch(() => {})
      }
      return res
    } catch (e) {
      entry.ms = Math.round(performance.now() - started)
      entry.error = e instanceof Error ? e.message : String(e)
      push(entry)
      throw e
    }
  }
  win.fetch = wrappedFetch

  const proto = (win as Window & { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest?.prototype
  const origOpen = proto?.open
  const origSend = proto?.send
  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string }>()
  if (proto && origOpen && origSend) {
    proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      meta.set(this, { method: method.toUpperCase(), url: String(url) })
      return (origOpen as (...a: unknown[]) => void).call(this, method, url, ...rest)
    } as typeof proto.open
    proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const m = meta.get(this)
      if (recording && m && !skip(m.url)) {
        const started = performance.now()
        const entry: NetworkEntry = { method: m.method, url: displayUrl(m.url, base), status: null, ms: 0, requestBody: bodyText(body) }
        this.addEventListener('loadend', () => {
          entry.ms = Math.round(performance.now() - started)
          if (this.status) entry.status = this.status
          else entry.error = 'network error'
          try {
            const type = this.responseType
            if (type === '' || type === 'text') entry.responseBody = clip(this.responseText, MAX_RESPONSE_BODY)
            else if (type === 'json') entry.responseBody = clip(JSON.stringify(this.response), MAX_RESPONSE_BODY)
          } catch {
            /* unreadable body; the status is still worth having */
          }
          push(entry)
        })
      }
      return origSend.call(this, body)
    }
  }

  restore = () => {
    // Someone may have wrapped on top of us since; then ours stays as a pass-through.
    if (win.fetch === wrappedFetch) win.fetch = origFetch
    if (proto && origOpen && origSend) {
      proto.open = origOpen
      proto.send = origSend
    }
  }
  recording = true
  notify()
}

export function stopNetworkRecording(): void {
  hydrate()
  if (resumePending) {
    // Stopped before the reloaded page resumed it: nothing is wrapped to undo.
    resumePending = false
    notify()
    return
  }
  if (!recording) return
  recording = false
  restore?.()
  restore = null
  notify()
}

export function clearNetworkLog(): void {
  hydrate()
  entries = []
  notify()
}

export function formatNetworkLog(list: NetworkEntry[]): string {
  if (!list.some((e) => !e.reload)) return ''
  const rows = list.map((e) => {
    if (e.reload) return '- (page reloaded)'
    const outcome = e.status ?? `failed${e.error ? ` (${e.error})` : ''}`
    const lines = [`- ${e.method} ${e.url} → ${outcome} (${e.ms} ms)`]
    if (e.requestBody) lines.push(`  request: ${e.requestBody}`)
    if (e.responseBody) lines.push(`  response: ${e.responseBody}`)
    return lines.join('\n')
  })
  // Newest calls are the ones the tester just made happen; drop the oldest first.
  while (rows.length > 1 && rows.join('\n').length > MAX_LOG) rows.shift()
  return `Network calls the tester recorded (oldest first):\n${clip(rows.join('\n'), MAX_LOG)}`
}

/** The recorded calls as prompt text, emptied once taken. Recording carries on if it was on. */
export function takeNetworkLog(): string {
  hydrate()
  const text = formatNetworkLog(entries)
  if (entries.length) clearNetworkLog()
  return text
}

/** Tests only. */
export function resetNetworkRecorder(): void {
  stopNetworkRecording()
  entries = []
  listeners.clear()
  try {
    storage?.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
  hydrated = false
  resumePending = false
  storage = null
}
