// Client for the companion bridge process that runs Claude Code locally
// (see the dispatch for the protocol). It lives on 127.0.0.1 only — a browser
// page cannot launch a local binary itself, so the bridge does it and this
// module talks to it over plain fetch/SSE.
//
// Every response body is guarded before use: this branch has shipped three
// defects from trusting an array/object shape straight out of a response.

import { readSse } from '@/agent/sse'
import { SyncError } from '@/utils/api'
import { readSlice, writeSlice } from '@/utils/store'

export const BRIDGE_BASE = 'http://127.0.0.1:4319'

export function readBridgeToken(): string | null {
  return readSlice('bridgeToken', (raw) => (typeof raw === 'string' && raw ? raw : null))
}

export function writeBridgeToken(token: string | null): void {
  writeSlice('bridgeToken', token || null)
}

function authHeaders(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export interface BridgeHealth {
  ok: boolean
  protocol: number
  needsToken: boolean
  repo?: string
  claude?: { installed: boolean; version?: string }
  /** The bridge accepts screenshots on /run (0.2.0 and later). */
  images?: boolean
}

/** A probe that never settles is worse than a failed one: it leaves the panel
 * saying "waiting" with nothing behind it. */
export const BRIDGE_TIMEOUT_MS = 4000

/** No token yet is a normal call (the unauthenticated probe), not a failure. */
export async function fetchBridgeHealth(
  token: string | null,
  base = BRIDGE_BASE,
  timeoutMs = BRIDGE_TIMEOUT_MS,
): Promise<BridgeHealth> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${base}/health`, { headers: authHeaders(token), signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) throw new SyncError(res.status, `bridge health check failed (${res.status})`)
  const body = (await res.json()) as Partial<BridgeHealth> | null
  const claude =
    body?.claude && typeof body.claude === 'object'
      ? {
          installed: Boolean((body.claude as { installed?: unknown }).installed),
          version:
            typeof (body.claude as { version?: unknown }).version === 'string'
              ? (body.claude as { version: string }).version
              : undefined,
        }
      : undefined
  return {
    ok: Boolean(body?.ok),
    protocol: typeof body?.protocol === 'number' ? body.protocol : 0,
    needsToken: Boolean(body?.needsToken),
    repo: typeof body?.repo === 'string' ? body.repo : undefined,
    claude,
    images: body?.images === true,
  }
}

export interface BridgeChangedFile {
  path: string
  added: number
  removed: number
  diff: string
  truncated?: boolean
}

export async function fetchBridgeChanges(token: string, base = BRIDGE_BASE): Promise<BridgeChangedFile[]> {
  const res = await fetch(`${base}/changes`, { headers: authHeaders(token) })
  if (!res.ok) throw new SyncError(res.status, `bridge changes fetch failed (${res.status})`)
  const body = (await res.json()) as { files?: unknown } | null
  const rows = Array.isArray(body?.files) ? (body!.files as unknown[]) : []
  return rows
    .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === 'object')
    .map((f) => ({
      path: typeof f.path === 'string' ? f.path : '',
      added: typeof f.added === 'number' ? f.added : 0,
      removed: typeof f.removed === 'number' ? f.removed : 0,
      diff: typeof f.diff === 'string' ? f.diff : '',
      truncated: f.truncated === true,
    }))
    .filter((f) => f.path.length > 0)
}

export interface BridgeRevertResult {
  ok: boolean
  error?: string
}

export async function revertBridgeFile(token: string, path: string, base = BRIDGE_BASE): Promise<BridgeRevertResult> {
  const res = await fetch(`${base}/revert`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ path }),
  })
  if (!res.ok) throw new SyncError(res.status, `bridge revert failed (${res.status})`)
  const body = (await res.json()) as { ok?: unknown; error?: unknown } | null
  return { ok: body?.ok === true, error: typeof body?.error === 'string' ? body.error : undefined }
}

/** One relayed line of Claude's own stream-json output, or the bridge's own
 * closing sentinel `{ type: 'zidl_done', code }`. Shape beyond `type` is
 * whatever Claude Code emits, so callers must guard every field they read. */
export type BridgeStreamEvent = { type: string } & Record<string, unknown>

export interface RunBridgeParams {
  prompt: string
  sessionId?: string
  /** Screenshots, base64 without the `data:` prefix. Bridges before 0.2.0 ignore them. */
  images?: { mediaType: 'image/png' | 'image/jpeg'; data: string }[]
}

/** POSTs /run and yields each relayed `data:` line, parsed. Never call this
 * from a test — it would spend the signed-in Claude subscription; stub fetch. */
export async function* streamBridgeRun(
  token: string,
  params: RunBridgeParams,
  signal: AbortSignal,
  base = BRIDGE_BASE,
): AsyncGenerator<BridgeStreamEvent> {
  const res = await fetch(`${base}/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(params),
    signal,
  })
  if (!res.ok) throw new SyncError(res.status, `bridge run failed (${res.status})`)
  if (!res.body) return
  for await (const event of readSse(res.body)) {
    if (!event.data) continue
    try {
      const parsed = JSON.parse(event.data) as unknown
      if (parsed && typeof parsed === 'object' && typeof (parsed as { type?: unknown }).type === 'string') {
        yield parsed as BridgeStreamEvent
      }
    } catch {
      // A malformed relayed line should not end the whole run.
    }
  }
}
