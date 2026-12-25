// Where THIS machine remembers which Claude Code conversation belongs to which
// task, so a reload resumes it instead of paying for a new one.
//
// A session id is machine-local: it names a transcript under
// ~/.claude/projects/<repo-slug>/, so it means nothing on another machine and
// nothing in another repo. That is why this is localStorage keyed by repo AND
// task, rather than the server-backed chat store.
//
// Resuming is not free either. A resumed turn replays the whole conversation,
// so its cost grows with the context while a fresh session costs a flat
// preamble. shouldResume is where that trade is decided.

import { readSlice, writeSlice } from '@/utils/store'

/** Past this much replayed context a fresh session is the cheaper way to ask
 *  the next question. Break-even sits a little above this; the gap is headroom. */
export const MAX_CONTEXT_TOKENS = 400_000

/** Claude's prompt cache is hourly. Once it is cold the whole context is
 *  re-written at write rates, and the preamble alone already costs as much as
 *  starting over — so a cold session is never worth resuming, at any size. */
export const CACHE_TTL_MS = 55 * 60 * 1000

/** Records nothing has touched in a day are dead weight, dropped on next write. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface BridgeSession {
  /** Claude Code's own session id, for `--resume`. */
  id: string
  updatedAt: number
  /** Prompt tokens the last turn replayed: what the next resume would re-read. */
  contextTokens: number
}

type Stored = Record<string, BridgeSession>

// Same shape workspaceStore uses for its composite keys: a separator that
// cannot occur in either half.
const slot = (repo: string, taskId: string) => `${repo}\u0000${taskId}`

function read(): Stored {
  return readSlice('bridgeSessions', (raw) => {
    const parsed = raw as Record<string, unknown> | null | undefined
    const out: Stored = {}
    if (!parsed || typeof parsed !== 'object') return out
    // Field by field: one bad entry must not discard the rest.
    for (const [k, v] of Object.entries(parsed)) {
      const r = v as Partial<BridgeSession> | null
      if (!r || typeof r.id !== 'string' || !r.id) continue
      if (typeof r.updatedAt !== 'number' || typeof r.contextTokens !== 'number') continue
      out[k] = { id: r.id, updatedAt: r.updatedAt, contextTokens: r.contextTokens }
    }
    return out
  })
}

function write(next: Stored): void {
  writeSlice('bridgeSessions', next)
}

export function readSession(repo: string, taskId: string): BridgeSession | null {
  if (!repo || !taskId) return null
  return read()[slot(repo, taskId)] ?? null
}

export function writeSession(repo: string, taskId: string, session: BridgeSession): void {
  if (!repo || !taskId) return
  const kept: Stored = {}
  for (const [k, v] of Object.entries(read())) {
    if (session.updatedAt - v.updatedAt < MAX_AGE_MS) kept[k] = v
  }
  kept[slot(repo, taskId)] = session
  write(kept)
}

export function clearSession(repo: string, taskId: string): void {
  if (!repo || !taskId) return
  const all = read()
  delete all[slot(repo, taskId)]
  write(all)
}

/**
 * Whether resuming this session is still cheaper than starting a new one.
 *
 * Two ways it stops being so: the conversation grew past the point where
 * replaying it costs more than a fresh preamble, or the prompt cache went cold
 * and the whole thing would be re-written rather than re-read.
 */
export function shouldResume(session: BridgeSession | null, now: number): boolean {
  if (!session) return false
  if (now - session.updatedAt > CACHE_TTL_MS) return false
  if (session.contextTokens > MAX_CONTEXT_TOKENS) return false
  return true
}
