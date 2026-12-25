// The user's own model key, stored per provider so switching does not lose one.
// Storage can throw in a sandboxed host, so every access is guarded.

// 'claude-code' is a fourth provider id but not a peer of the other three: it
// runs through the local bridge (see @/utils/bridge), not a browser-held key,
// so it is deliberately left out of PROVIDERS below — nothing that lists
// PROVIDERS to ask for a key should ever see it.
import { readSlice, writeSlice } from '@/utils/store'

export type ProviderId = 'anthropic' | 'openai' | 'openrouter' | 'claude-code'

export const PROVIDERS: { id: ProviderId; label: string; keyHint: string }[] = [
  { id: 'anthropic', label: 'Claude', keyHint: 'sk-ant-…' },
  { id: 'openai', label: 'OpenAI', keyHint: 'sk-…' },
  { id: 'openrouter', label: 'OpenRouter', keyHint: 'sk-or-…' },
]

/** Named in the blocked-request message, where a host CSP is the usual cause.
 * No entry for claude-code — it has no remote domain to report, and never
 * reaches the code paths that read this. */
export const PROVIDER_DOMAINS: Partial<Record<ProviderId, string>> = {
  anthropic: 'api.anthropic.com',
  openai: 'api.openai.com',
  openrouter: 'openrouter.ai',
}

export interface AiSettings {
  provider: ProviderId
  model: string | null
}

// The provider key keeps a localStorage entry of its own, outside the shared
// blob: a credential should not be parsed by every unrelated read.
const keyName = (p: ProviderId) => `zidl.ai.key.${p}`
// Claude Code is the default: it needs no key from the reader, just the bridge.
const DEFAULTS: AiSettings = { provider: 'claude-code', model: null }
const IDS = PROVIDERS.map((p) => p.id)
// Valid stored providers, including claude-code even though it is not in
// PROVIDERS (that list is for the key-picking UI only).
const ALL_IDS: ProviderId[] = [...IDS, 'claude-code']

type Origin = Pick<Location, 'protocol' | 'hostname'>

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Claude Code runs through the bridge on this machine, so it is only offered
 * where the app itself runs locally: plain http on localhost. An https page, or
 * any other host, is somebody's deployed app — not the repo the bridge serves.
 */
export function claudeCodeAvailable(origin: Origin | undefined = globalThis.location): boolean {
  if (!origin) return false
  return origin.protocol === 'http:' && LOCAL_HOSTS.has(origin.hostname)
}

/** The provider to fall back to where Claude Code is unavailable. */
const HOSTED_DEFAULT: ProviderId = PROVIDERS[0].id

export function readAiSettings(origin: Origin | undefined = globalThis.location): AiSettings {
  return readSlice('ai', (raw) => {
    const o = raw as Partial<AiSettings> | null | undefined
    const stored = ALL_IDS.includes(o?.provider as ProviderId) ? (o?.provider as ProviderId) : DEFAULTS.provider
    // A saved (or default) Claude Code choice does not travel to a hosted page.
    if (stored === 'claude-code' && !claudeCodeAvailable(origin)) {
      return { provider: HOSTED_DEFAULT, model: null }
    }
    return { provider: stored, model: typeof o?.model === 'string' ? o.model : null }
  })
}

export function writeAiSettings(patch: Partial<AiSettings>): void {
  writeSlice('ai', { ...readAiSettings(), ...patch })
}

/** Back to the default provider with nothing selected, for when the saved
 * choice is provably unusable here. Keys are left alone: they are this
 * machine's, not this repo's. */
export function resetAiSettings(): void {
  writeSlice('ai', DEFAULTS)
}

/**
 * Notice which repo is being served, and forget a model chosen in a different
 * one. One localhost origin shares one localStorage, so without this a model
 * picked while working on repo A stays selected when that same port later
 * serves repo B. The bridge's /health is the only thing that knows which repo
 * is really being served, so it is the source of truth for this.
 *
 * The provider and its key survive: both describe this machine, not this repo.
 * Returns true when the repo changed and the model was cleared.
 */
export function observeRepo(repo: string): boolean {
  if (!repo) return false
  const seen = readObservedRepo()
  writeSlice('aiRepo', repo)
  // First sighting only teaches us the repo — it must not discard a choice the
  // reader just made in it.
  if (!seen || seen === repo) return false
  writeAiSettings({ model: null })
  return true
}

/**
 * The repo /health last reported, readable synchronously.
 *
 * observeRepo writes this; the bridge only answers later, and a caller keying
 * storage by repo cannot wait for it.
 */
export function readObservedRepo(): string | null {
  return readSlice('aiRepo', (raw) => (typeof raw === 'string' && raw ? raw : null))
}

/** Whether the page's console errors may go to the model. Off until the reader turns it on. */
export function readShareConsole(): boolean {
  return readSlice('aiConsole', (raw) => raw === true)
}

export function writeShareConsole(on: boolean): void {
  writeSlice('aiConsole', on || null)
}

export function readApiKey(provider: ProviderId): string | null {
  try {
    return localStorage.getItem(keyName(provider)) || null
  } catch {
    return null
  }
}

export function writeApiKey(provider: ProviderId, key: string | null): void {
  try {
    if (key) localStorage.setItem(keyName(provider), key)
    else localStorage.removeItem(keyName(provider))
  } catch {
    /* ignore blocked storage */
  }
}

export function hasAnyApiKey(): boolean {
  return IDS.some((id) => readApiKey(id) !== null)
}
