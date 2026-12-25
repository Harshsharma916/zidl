// The browser half of Zidl cannot see or launch a local binary, so this bridge
// does it. Every route is behind a per-start token and a localhost-only origin
// check: a page that can reach this server can edit the user's repo.

import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { ZIDL_SYSTEM_PROMPT } from './systemPrompt.js'

export const MAX_DIFF = 200_000
// Claude's own last words, kept bounded: enough to explain an exit, not enough
// to flood the stream.
export const MAX_STDERR = 4000
export const PROTOCOL = 1

const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/

// Claude's hook lifecycle events. The panel reads none of them, and one
// SessionStart hook can repeat an injected skill in BOTH `output` and `stdout`
// — kilobytes per run, relayed to be parsed and thrown away.
const DROPPED_SUBTYPES = new Set(['hook_started', 'hook_response'])

/**
 * Whether a relayed stdout line is worth sending on.
 *
 * `system`/`init` stays: it carries the session_id the panel resumes from.
 * A line that does not parse is passed through untouched — a filter that
 * swallows what it cannot classify would drop real output the moment Claude's
 * event shape changes.
 */
export function isRelayable(line) {
  try {
    const event = JSON.parse(line)
    return !(event && event.type === 'system' && DROPPED_SUBTYPES.has(event.subtype))
  } catch {
    return true
  }
}

export function isAllowedOrigin(origin) {
  return typeof origin === 'string' && LOCAL_ORIGIN.test(origin)
}

/** Absolute path inside `root`, or null when the input escapes it. */
export function safeRepoPath(root, p) {
  if (typeof p !== 'string' || !p || p.includes('\0')) return null
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return null
  const abs = resolve(root, p)
  const rel = relative(root, abs)
  // Empty is the repo folder itself: reverting that would revert everything.
  return rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? abs : null
}

/** A file's text. Refuses a symlink, whose target can be outside the repo. */
export function readRepoFile(abs) {
  if (!lstatSync(abs).isFile()) throw new Error('not a regular file')
  return readFileSync(abs, 'utf8')
}

/**
 * Paths git knows nothing about yet — what Claude Code's Write tool leaves
 * behind. `git diff` cannot see these at all, so without this a run that
 * CREATES a file reports no changes whatsoever.
 *
 * ls-files exits 0. `git diff --no-index` would have given a real diff, but it
 * exits 1 by design when files differ, and the git dep throws on non-zero.
 */
export function listUntracked(git) {
  return String(git(['ls-files', '--others', '--exclude-standard']) ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/** A new file as a diff the viewer can render: every line an addition. */
export function newFileDiff(path, body) {
  if (body.includes('\u0000')) return { added: 0, diff: '' }
  const lines = body.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  // An empty file, or one that vanished before we read it. A header with a
  // zero-line hunk is noise in the viewer; the path alone says enough.
  if (!lines.length) return { added: 0, diff: '' }
  return {
    added: lines.length,
    diff: ['--- /dev/null', `+++ b/${path}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join('\n'),
  }
}

/** `git diff --numstat` rows. A binary file reports "-" and is skipped. */
export function parseNumstat(text) {
  const out = []
  for (const line of String(text ?? '').split('\n')) {
    const row = line.trim()
    if (!row) continue
    const [added, removed, ...rest] = row.split('\t')
    const path = rest.join('\t')
    if (!path || added === '-' || removed === '-') continue
    out.push({ path, added: Number(added) || 0, removed: Number(removed) || 0 })
  }
  return out
}

const cors = (origin) => ({
  'access-control-allow-origin': origin,
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  vary: 'origin',
})

function send(res, status, origin, body) {
  res.writeHead(status, { ...cors(origin), 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

// Room for a prompt plus four screenshots, base64.
const MAX_BODY = 4_000_000
const TOO_LARGE = Symbol('too large')
const MAX_IMAGES = 4
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg' }
// The only shape Claude Code hands out. Anything else could be read as a flag.
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
// Reading inside the repo needs no approval. A bare Read or Write here would
// approve every path on the machine, and WebFetch could carry a file away.
const PRE_APPROVED = 'Edit(./**),TodoWrite,WebSearch'
const BASE64 = /^[A-Za-z0-9+/]+=*$/

function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    let over = false
    req.on('data', (c) => {
      // Keep draining rather than destroying the socket, so the page gets a 413
      // it can explain instead of a dropped connection.
      if (over) return
      raw += c
      if (raw.length > MAX_BODY) {
        over = true
        raw = ''
      }
    })
    req.on('end', () => {
      if (over) return resolve(TOO_LARGE)
      try {
        resolve(JSON.parse(raw || '{}'))
      } catch {
        resolve(null)
      }
    })
  })
}

/**
 * deps: { root, token, claude: { installed, version? }, runClaude(args), git(args),
 *         readFile(absolutePath), saveImages(images) -> { dir, paths }, removeDir(dir) }
 * `runClaude` returns a child process; `git` returns stdout as a string;
 * `readFile` reads one file so a newly created one can be shown as a diff.
 */
export function createHandler(deps) {
  return async function handle(req, res) {
    const origin = req.headers.origin
    // No origin at all is curl or a same-process probe, which we allow; a
    // browser always sends one, and a non-localhost page is refused outright.
    if (origin !== undefined && !isAllowedOrigin(origin)) {
      res.writeHead(403, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'origin not allowed' }))
      return
    }
    const allow = origin ?? '*'

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors(allow))
      res.end()
      return
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const authed = req.headers.authorization === `Bearer ${deps.token}`

    if (url.pathname === '/health' && req.method === 'GET') {
      if (!authed) return send(res, 200, allow, { ok: true, protocol: PROTOCOL, needsToken: true })
      return send(res, 200, allow, { ok: true, protocol: PROTOCOL, repo: deps.root, claude: deps.claude, images: true })
    }

    if (!authed) return send(res, 401, allow, { ok: false, error: 'bad or missing token' })

    if (url.pathname === '/changes' && req.method === 'GET') {
      try {
        const cap = (diff) =>
          diff.length > MAX_DIFF ? { diff: diff.slice(0, MAX_DIFF), truncated: true } : { diff }

        const tracked = parseNumstat(deps.git(['diff', '--numstat'])).map((f) => ({
          ...f,
          ...cap(String(deps.git(['diff', '--', f.path]) ?? '')),
        }))

        const untracked = listUntracked(deps.git).map((path) => {
          // Reuses the confinement guard: a path from ls-files is git's own
          // output, but it is still resolved rather than trusted.
          const abs = safeRepoPath(deps.root, path)
          let body = ''
          try {
            body = abs && deps.readFile ? String(deps.readFile(abs) ?? '') : ''
          } catch {
            // Vanished between the listing and the read, or unreadable.
            body = ''
          }
          const { added, diff } = newFileDiff(path, body)
          return { path, added, removed: 0, ...cap(diff) }
        })

        return send(res, 200, allow, { files: [...tracked, ...untracked] })
      } catch (e) {
        return send(res, 500, allow, { ok: false, error: shortReason(e) })
      }
    }

    if (url.pathname === '/revert' && req.method === 'POST') {
      const body = await readBody(req)
      const target = safeRepoPath(deps.root, body?.path)
      if (!target) return send(res, 400, allow, { ok: false, error: 'path is outside the repo' })
      try {
        deps.git(['checkout', '--', body.path])
        return send(res, 200, allow, { ok: true })
      } catch (e) {
        return send(res, 200, allow, { ok: false, error: shortReason(e) })
      }
    }

    if (url.pathname === '/run' && req.method === 'POST') {
      const body = await readBody(req)
      if (body === TOO_LARGE) return send(res, 413, allow, { ok: false, error: 'request is too large' })
      const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
      if (!prompt) return send(res, 400, allow, { ok: false, error: 'prompt is required' })
      const sessionId = body?.sessionId || null
      if (sessionId && !(typeof sessionId === 'string' && SESSION_ID.test(sessionId))) {
        return send(res, 400, allow, { ok: false, error: 'bad session id' })
      }
      const images = body?.images ?? []
      const badImages =
        !Array.isArray(images) ||
        images.length > MAX_IMAGES ||
        images.some((i) => !IMAGE_EXT[i?.mediaType] || typeof i?.data !== 'string' || !BASE64.test(i.data))
      if (badImages) return send(res, 400, allow, { ok: false, error: 'images must be up to 4 base64 PNG or JPEG' })
      if (!deps.claude.installed) return send(res, 409, allow, { ok: false, error: 'claude is not installed' })

      // Claude Code reads images from disk, so each screenshot becomes a file in
      // a folder of its own that it is allowed to read, removed when the run ends.
      let saved = null
      try {
        saved = images.length ? deps.saveImages(images) : null
      } catch (e) {
        return send(res, 500, allow, { ok: false, error: `could not save the screenshot: ${shortReason(e)}` })
      }
      // A leading dash would make Claude Code read the prompt as a flag.
      const safePrompt = prompt.startsWith('-') ? ` ${prompt}` : prompt
      const fullPrompt = saved
        ? [safePrompt, ...saved.paths.map((p) => `Screenshot attached: ${p}. Read it before answering.`)].join('\n\n')
        : safePrompt

      // The prompt goes here, straight after the boolean -p, and NOT at the end:
      // --allowedTools takes <tools...>, which is variadic and swallows every
      // argument after it. A prompt placed there was read as another tool name
      // and claude exited with "Input must be provided ... when using --print".
      const args = ['-p', fullPrompt, '--output-format', 'stream-json', '--verbose']
      if (sessionId) args.push('--resume', sessionId)
      // Variadic like --allowedTools; the option pushed next ends it.
      if (saved) args.push('--add-dir', saved.dir)
      // Takes a singular <prompt>, so it is safe to place here; it appends to
      // Claude Code's own system prompt instead of replacing it, which would
      // throw away its tool instructions.
      args.push('--append-system-prompt', ZIDL_SYSTEM_PROMPT)
      // No shell, ever. Kept last, with nothing following it to be mistaken
      // for a tool name.
      args.push('--allowedTools', PRE_APPROVED)

      res.writeHead(200, {
        ...cors(allow),
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      })

      let child
      try {
        child = deps.runClaude(args)
      } catch (e) {
        if (saved) deps.removeDir(saved.dir)
        res.write(`data: ${JSON.stringify({ type: 'zidl_done', code: -1, reason: shortReason(e) })}\n\n`)
        return res.end()
      }
      let buffered = ''
      // stderr was piped and never read: the one account of why Claude stopped
      // was discarded, and once the pipe buffer filled the child would block.
      let errText = ''
      child.stderr?.on('data', (chunk) => {
        errText = (errText + chunk).slice(-MAX_STDERR)
      })
      child.stdout?.on('data', (chunk) => {
        buffered += chunk
        const lines = buffered.split('\n')
        buffered = lines.pop() ?? ''
        for (const line of lines) if (line.trim() && isRelayable(line)) res.write(`data: ${line}\n\n`)
      })
      let done = false
      const finish = (code, reason) => {
        if (done) return
        done = true
        if (buffered.trim() && isRelayable(buffered)) res.write(`data: ${buffered}\n\n`)
        const why = reason ?? errText.trim().split('\n').slice(-4).join('\n')
        res.write(`data: ${JSON.stringify({ type: 'zidl_done', code, ...(why ? { reason: why } : {}) })}\n\n`)
        res.end()
      }
      const cleanup = () => {
        if (saved) deps.removeDir(saved.dir)
      }
      child.on('close', (code) => {
        cleanup()
        finish(code)
      })
      // A failed spawn emits 'error'. With no listener Node rethrows it and the
      // whole bridge dies mid-stream — which the panel then reports, correctly
      // but uselessly, as "the bridge is not running".
      child.on('error', (err) => {
        cleanup()
        finish(-1, shortReason(err))
      })
      // The response, not the request: that one closed once its body was read.
      res.on('close', () => child.kill())
      return
    }

    return send(res, 404, allow, { ok: false, error: 'no such route' })
  }
}

function shortReason(e) {
  const m = e instanceof Error ? e.message : String(e)
  return m.split('\n')[0].slice(0, 200)
}
