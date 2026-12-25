import { describe, it, expect, vi } from 'vitest'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler, isAllowedOrigin, isRelayable, listUntracked, newFileDiff, parseNumstat, readRepoFile, safeRepoPath } from '../bridge.js'

const ROOT = '/repo'
const TOKEN = 'tok'
const SESSION = '3f0e9c1a-7b52-4c1e-9a54-0d6f2b8c7e11'

/** Collects what the handler wrote, so no socket is needed. */
function res() {
  const out = { status: 0, headers: {}, body: '' }
  return {
    out,
    on() {},
    writeHead(status, headers) {
      out.status = status
      out.headers = headers ?? {}
    },
    write(chunk) {
      out.body += chunk
    },
    end(chunk) {
      if (chunk) out.body += chunk
      out.ended = true
    },
  }
}

function req({ method = 'GET', url = '/health', origin = 'http://localhost:3000', token, body } = {}) {
  const headers = {}
  if (origin !== null) headers.origin = origin
  if (token) headers.authorization = `Bearer ${token}`
  const handlers = {}
  return {
    method,
    url,
    headers,
    on(event, fn) {
      handlers[event] = fn
      if (event === 'end') {
        handlers.data?.(JSON.stringify(body ?? {}))
        fn()
      }
    },
  }
}

const deps = (over = {}) => ({
  root: ROOT,
  token: TOKEN,
  claude: { installed: true, version: '2.1.273' },
  git: vi.fn(() => ''),
  readFile: vi.fn(() => ''),
  runClaude: vi.fn(),
  ...over,
})

const json = (r) => JSON.parse(r.out.body)

describe('origin pinning', () => {
  it('allows only localhost origins', () => {
    expect(isAllowedOrigin('http://localhost:3000')).toBe(true)
    expect(isAllowedOrigin('http://127.0.0.1:5173')).toBe(true)
    expect(isAllowedOrigin('https://evil.example.com')).toBe(false)
    expect(isAllowedOrigin('http://localhost.evil.com')).toBe(false)
  })

  it('refuses a request from a non-local page before looking at anything else', async () => {
    const r = res()
    await createHandler(deps())(req({ origin: 'https://evil.example.com', token: TOKEN }), r)
    expect(r.out.status).toBe(403)
  })
})

describe('GET /health', () => {
  it('leaks neither the repo path nor claude info without a token', async () => {
    const r = res()
    await createHandler(deps())(req(), r)
    expect(json(r)).toEqual({ ok: true, protocol: 1, needsToken: true })
    expect(r.out.body).not.toContain(ROOT)
  })

  it('reports the repo and claude with a valid token', async () => {
    const r = res()
    await createHandler(deps())(req({ token: TOKEN }), r)
    expect(json(r)).toMatchObject({ ok: true, repo: ROOT, claude: { installed: true, version: '2.1.273' } })
  })

  it('says it can take screenshots, so the panel can tell an older bridge apart', async () => {
    const r = res()
    await createHandler(deps())(req({ token: TOKEN }), r)
    expect(json(r).images).toBe(true)
  })

  it('says claude is missing rather than pretending the bridge is down', async () => {
    const r = res()
    await createHandler(deps({ claude: { installed: false } }))(req({ token: TOKEN }), r)
    expect(json(r).claude).toEqual({ installed: false })
    expect(json(r).ok).toBe(true)
  })
})

describe('token', () => {
  it.each([
    ['GET', '/changes'],
    ['POST', '/revert'],
    ['POST', '/run'],
  ])('rejects a bad token on %s %s', async (method, url) => {
    const r = res()
    await createHandler(deps())(req({ method, url, token: 'wrong' }), r)
    expect(r.out.status).toBe(401)
  })
})

describe('safeRepoPath', () => {
  it('refuses anything that escapes the repo', () => {
    expect(safeRepoPath(ROOT, '../../etc/passwd')).toBeNull()
    expect(safeRepoPath(ROOT, '/etc/passwd')).toBeNull()
    expect(safeRepoPath(ROOT, 'C:\\Windows')).toBeNull()
    expect(safeRepoPath(ROOT, 'a\u0000b')).toBeNull()
    expect(safeRepoPath(ROOT, 'src/App.tsx')).toBe('/repo/src/App.tsx')
  })

  it('refuses the repo folder itself, which would revert everything', () => {
    expect(safeRepoPath(ROOT, '.')).toBeNull()
    expect(safeRepoPath(ROOT, 'src/..')).toBeNull()
  })

  it('takes names a URL would rewrite', () => {
    expect(safeRepoPath('/my work/shop', 'src/a b.ts')).toBe('/my work/shop/src/a b.ts')
    expect(safeRepoPath(ROOT, 'src/[id]#1?.tsx')).toBe('/repo/src/[id]#1?.tsx')
    expect(safeRepoPath(ROOT, '..env')).toBe('/repo/..env')
  })
})

describe('POST /revert', () => {
  it('refuses a path outside the repo and never shells out', async () => {
    const d = deps()
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/revert', token: TOKEN, body: { path: '../../etc/passwd' } }), r)
    expect(r.out.status).toBe(400)
    expect(d.git).not.toHaveBeenCalled()
  })

  it('checks the file out when the path is inside the repo', async () => {
    const d = deps()
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/revert', token: TOKEN, body: { path: 'src/App.tsx' } }), r)
    expect(d.git).toHaveBeenCalledWith(['checkout', '--', 'src/App.tsx'])
    expect(json(r)).toEqual({ ok: true })
  })
})

describe('GET /changes', () => {
  it('parses numstat and skips binary rows', () => {
    expect(parseNumstat('3\t1\tsrc/App.tsx\n-\t-\tlogo.png\n')).toEqual([
      { path: 'src/App.tsx', added: 3, removed: 1 },
    ])
  })

  it('returns one entry per changed file with its diff', async () => {
    const d = deps({
      git: vi.fn((args) =>
        args[0] === 'ls-files' ? '' : args[1] === '--numstat' ? '3\t1\tsrc/App.tsx\n' : 'diff body',
      ),
    })
    const r = res()
    await createHandler(d)(req({ url: '/changes', token: TOKEN }), r)
    expect(json(r)).toEqual({ files: [{ path: 'src/App.tsx', added: 3, removed: 1, diff: 'diff body' }] })
  })
})

/** Records the handlers the bridge attaches, so a test can fire them. */
function fakeChild() {
  const h = { stdout: {}, stderr: {}, proc: {} }
  return {
    h,
    stdout: { on: (ev, fn) => { h.stdout[ev] = fn } },
    stderr: { on: (ev, fn) => { h.stderr[ev] = fn } },
    on: (ev, fn) => { h.proc[ev] = fn },
    kill: vi.fn(),
  }
}

describe('isRelayable', () => {
  it('drops hook chatter and keeps everything the panel reads', () => {
    expect(isRelayable(JSON.stringify({ type: 'system', subtype: 'hook_started' }))).toBe(false)
    expect(isRelayable(JSON.stringify({ type: 'system', subtype: 'hook_response' }))).toBe(false)
    // init carries the session_id the panel resumes from: dropping it would put
    // every turn back on a fresh session.
    expect(isRelayable(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1' }))).toBe(true)
    expect(isRelayable(JSON.stringify({ type: 'assistant' }))).toBe(true)
    expect(isRelayable(JSON.stringify({ type: 'result' }))).toBe(true)
  })

  it('passes through what it cannot parse rather than dropping it', () => {
    expect(isRelayable('not json at all')).toBe(true)
    expect(isRelayable('{"type":"system",')).toBe(true)
  })
})

describe('POST /run relay', () => {
  it('sends Claude output on, and the hook chatter nowhere', async () => {
    const child = fakeChild()
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    child.h.stdout.data(
      [
        JSON.stringify({ type: 'system', subtype: 'hook_started', hook_name: 'SessionStart:startup' }),
        JSON.stringify({ type: 'system', subtype: 'hook_response', stdout: 'x'.repeat(4000) }),
        JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1' }),
        JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }] } }),
        '',
      ].join('\n'),
    )

    expect(r.out.body).not.toContain('hook_started')
    expect(r.out.body).not.toContain('hook_response')
    expect(r.out.body).toContain('"subtype":"init"')
    expect(r.out.body).toContain('"type":"assistant"')
  })
})

describe('untracked files', () => {
  it('lists what git does not know about yet', () => {
    const git = vi.fn(() => 'src/New.tsx\n  \nsrc/Other.tsx\n')
    expect(listUntracked(git)).toEqual(['src/New.tsx', 'src/Other.tsx'])
    expect(git).toHaveBeenCalledWith(['ls-files', '--others', '--exclude-standard'])
  })

  it('renders a new file as an all-additions diff', () => {
    const { added, diff } = newFileDiff('src/New.tsx', 'a\nb\n')
    expect(added).toBe(2)
    expect(diff).toBe('--- /dev/null\n+++ b/src/New.tsx\n@@ -0,0 +1,2 @@\n+a\n+b')
  })

  it('gives an empty file no diff body, just its name', () => {
    expect(newFileDiff('empty.txt', '')).toEqual({ added: 0, diff: '' })
  })

  it('says nothing about the contents of a binary file', () => {
    const { added, diff } = newFileDiff('logo.png', 'PNG\u0000\u0000')
    expect(added).toBe(0)
    expect(diff).toBe('')
  })

  // The reported gap: Claude creates a file and the panel shows no changes.
  it('reports a created file alongside the edited ones', async () => {
    const d = deps({
      git: vi.fn((args) =>
        args[0] === 'ls-files' ? 'src/New.tsx\n' : args[1] === '--numstat' ? '1\t0\tsrc/Old.tsx\n' : 'old diff',
      ),
      readFile: vi.fn(() => 'hello\n'),
    })
    const r = res()
    await createHandler(d)(req({ url: '/changes', token: TOKEN }), r)

    const { files } = json(r)
    expect(files.map((f) => f.path)).toEqual(['src/Old.tsx', 'src/New.tsx'])
    expect(files[1]).toMatchObject({ added: 1, removed: 0 })
    expect(files[1].diff).toContain('+hello')
  })

  it('still answers when a listed file cannot be read', async () => {
    const d = deps({
      git: vi.fn((args) => (args[0] === 'ls-files' ? 'gone.tsx\n' : '')),
      readFile: vi.fn(() => {
        throw new Error('ENOENT')
      }),
    })
    const r = res()
    await createHandler(d)(req({ url: '/changes', token: TOKEN }), r)

    expect(r.out.status).toBe(200)
    expect(json(r).files).toEqual([{ path: 'gone.tsx', added: 0, removed: 0, diff: '' }])
  })
})

describe('POST /run failures explain themselves', () => {
  it('relays what Claude printed to stderr with a nonzero exit', async () => {
    const child = fakeChild()
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    child.h.stderr.data('Error: something claude did not like\n')
    child.h.proc.close(1)

    const last = r.out.body.trim().split('\n').filter(Boolean).pop()
    const event = JSON.parse(last.replace(/^data: /, ''))
    expect(event).toMatchObject({ type: 'zidl_done', code: 1 })
    expect(event.reason).toContain('something claude did not like')
  })

  it('reports a failed spawn instead of throwing it into the process', async () => {
    const child = fakeChild()
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    expect(() => child.h.proc.error(new Error('spawn claude ENOENT'))).not.toThrow()
    const event = JSON.parse(r.out.body.trim().split('\n').filter(Boolean).pop().replace(/^data: /, ''))
    expect(event.type).toBe('zidl_done')
    expect(event.reason).toContain('ENOENT')
  })

  it('closes the stream once, even if close follows an error', async () => {
    const child = fakeChild()
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    child.h.proc.error(new Error('spawn claude ENOENT'))
    child.h.proc.close(1)
    expect(r.out.body.match(/zidl_done/g)).toHaveLength(1)
  })
})

describe('POST /run', () => {
  it('refuses when claude is not installed instead of spawning', async () => {
    const d = deps({ claude: { installed: false } })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)
    expect(r.out.status).toBe(409)
    expect(d.runClaude).not.toHaveBeenCalled()
  })

  // The reported failure: --allowedTools <tools...> is variadic, so the prompt
  // that used to trail it was parsed as another tool name and never reached
  // claude, which then refused for want of any input at all.
  it('keeps the prompt clear of the variadic tools flag', async () => {
    const child = { stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, on: vi.fn(), kill: vi.fn() }
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    const args = d.runClaude.mock.calls[0][0]
    expect(args.indexOf('fix it')).toBeGreaterThan(-1)
    expect(args.indexOf('fix it')).toBeLessThan(args.indexOf('--allowedTools'))
    expect(args[args.length - 1]).not.toBe('fix it')
  })

  it('still sends the prompt when resuming a session', async () => {
    const child = { stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, on: vi.fn(), kill: vi.fn() }
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(
      req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it', sessionId: SESSION } }),
      r,
    )

    const args = d.runClaude.mock.calls[0][0]
    expect(args).toContain('fix it')
    expect(args[args.indexOf('--resume') + 1]).toBe(SESSION)
    expect(args.indexOf('fix it')).toBeLessThan(args.indexOf('--allowedTools'))
  })

  it('pre-approves edits inside the repo only, never a shell or a fetch', async () => {
    const child = { stdout: { on: vi.fn() }, on: vi.fn(), kill: vi.fn() }
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)
    const args = d.runClaude.mock.calls[0][0]
    expect(args).toContain('--allowedTools')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Edit(./**),TodoWrite,WebSearch')
    // The invariant that outlives any widening of the list above.
    expect(args.join(' ')).not.toMatch(/Bash|WebFetch|--dangerously/)
  })

  it('tells Claude how to answer, without replacing its own system prompt', async () => {
    const child = { stdout: { on: vi.fn() }, on: vi.fn(), kill: vi.fn() }
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    const args = d.runClaude.mock.calls[0][0]
    const at = args.indexOf('--append-system-prompt')
    expect(at).toBeGreaterThan(-1)
    expect(args[at + 1]).toContain('Lead with the answer')
    // --system-prompt would discard Claude Code's own tool instructions.
    expect(args).not.toContain('--system-prompt')
  })

  // The flag takes a singular <prompt>, but the tail rule is what kept /run
  // working at all: nothing may sit behind the variadic --allowedTools.
  it('keeps the appended prompt clear of the variadic tools flag', async () => {
    const child = { stdout: { on: vi.fn() }, on: vi.fn(), kill: vi.fn() }
    const d = deps({ runClaude: vi.fn(() => child) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body: { prompt: 'fix it' } }), r)

    const args = d.runClaude.mock.calls[0][0]
    // Presence first: indexOf returns -1 when the flag is absent, and -1 is
    // less than anything, so the ordering check alone passed with no flag.
    expect(args).toContain('--append-system-prompt')
    expect(args.indexOf('--append-system-prompt')).toBeLessThan(args.indexOf('--allowedTools'))
    expect(args.indexOf('--allowedTools')).toBe(args.length - 2)
  })
})

describe('POST /run with screenshots', () => {
  const PNG = { mediaType: 'image/png', data: 'iVBORw0KGgo=' }
  const child = () => {
    const handlers = {}
    return { handlers, stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, on: vi.fn((e, fn) => (handlers[e] = fn)), kill: vi.fn() }
  }
  const imageDeps = (c = child()) =>
    deps({
      runClaude: vi.fn(() => c),
      saveImages: vi.fn(() => ({ dir: '/tmp/zidl-x', paths: ['/tmp/zidl-x/1.png'] })),
      removeDir: vi.fn(),
    })
  const run = async (d, body) => {
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body }), r)
    return r
  }

  it('saves the images, lets Claude read their folder, and points the prompt at them', async () => {
    const d = imageDeps()
    await run(d, { prompt: 'fix it', images: [PNG] })

    expect(d.saveImages).toHaveBeenCalledWith([PNG])
    const args = d.runClaude.mock.calls[0][0]
    // --add-dir is variadic too, so an option must follow it.
    expect(args[args.indexOf('--add-dir') + 1]).toBe('/tmp/zidl-x')
    expect(args[args.indexOf('--add-dir') + 2]).toMatch(/^--/)
    const prompt = args[args.indexOf('-p') + 1]
    expect(prompt).toContain('fix it')
    expect(prompt).toContain('Screenshot attached: /tmp/zidl-x/1.png. Read it before answering.')
  })

  it('removes the folder once Claude exits', async () => {
    const c = child()
    const d = imageDeps(c)
    await run(d, { prompt: 'fix it', images: [PNG] })
    c.handlers.close(0)
    expect(d.removeDir).toHaveBeenCalledWith('/tmp/zidl-x')
  })

  it('leaves the arguments alone with no images', async () => {
    const d = imageDeps()
    await run(d, { prompt: 'fix it' })
    expect(d.saveImages).not.toHaveBeenCalled()
    expect(d.runClaude.mock.calls[0][0]).not.toContain('--add-dir')
  })

  it.each([
    ['more than four', { prompt: 'x', images: [PNG, PNG, PNG, PNG, PNG] }],
    ['an unsupported type', { prompt: 'x', images: [{ mediaType: 'image/gif', data: 'AAAA' }] }],
    ['data that is not base64', { prompt: 'x', images: [{ mediaType: 'image/png', data: 'data:image/png;base64,AA' }] }],
  ])('refuses %s', async (_name, body) => {
    const d = imageDeps()
    const r = await run(d, body)
    expect(r.out.status).toBe(400)
    expect(d.runClaude).not.toHaveBeenCalled()
  })

  it('answers 500 when the screenshot cannot be saved, instead of hanging', async () => {
    const d = imageDeps()
    d.saveImages.mockImplementation(() => {
      throw new Error('ENOSPC: no space left')
    })
    const r = await run(d, { prompt: 'x', images: [PNG] })
    expect(r.out.status).toBe(500)
    expect(d.runClaude).not.toHaveBeenCalled()
  })

  it('removes the folder and ends the stream when claude cannot be started', async () => {
    const d = imageDeps()
    d.runClaude.mockImplementation(() => {
      throw new Error('spawn EACCES')
    })
    const r = await run(d, { prompt: 'x', images: [PNG] })
    expect(d.removeDir).toHaveBeenCalledWith('/tmp/zidl-x')
    expect(r.out.ended).toBe(true)
    expect(r.out.body).toContain('"type":"zidl_done"')
  })

  it('answers 413 to a body over the limit instead of dropping the connection', async () => {
    const d = imageDeps()
    const r = await run(d, { prompt: 'x', images: [{ mediaType: 'image/png', data: 'A'.repeat(4_000_001) }] })
    expect(r.out.status).toBe(413)
    expect(d.runClaude).not.toHaveBeenCalled()
  })
})

describe('what a page can pass to claude', () => {
  const run = async (body) => {
    const d = deps({ runClaude: vi.fn(fakeChild) })
    const r = res()
    await createHandler(d)(req({ method: 'POST', url: '/run', token: TOKEN, body }), r)
    return { d, r }
  }

  it('refuses a session id that is really a flag', async () => {
    const { d, r } = await run({ prompt: 'fix it', sessionId: '--dangerously-skip-permissions' })
    expect(r.out.status).toBe(400)
    expect(d.runClaude).not.toHaveBeenCalled()
  })

  it('never lets a prompt be read as a flag', async () => {
    const { d } = await run({ prompt: '--dangerously-skip-permissions' })
    const args = d.runClaude.mock.calls[0][0]
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args[1].trim()).toBe('--dangerously-skip-permissions')
  })
})

describe('readRepoFile', () => {
  it('reads a file but not through a symlink, which could point anywhere', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zidl-test-'))
    try {
      writeFileSync(join(dir, 'real.txt'), 'hello')
      symlinkSync(join(dir, 'real.txt'), join(dir, 'link.txt'))
      expect(readRepoFile(join(dir, 'real.txt'))).toBe('hello')
      expect(() => readRepoFile(join(dir, 'link.txt'))).toThrow()
    } finally {
      rmSync(dir, { recursive: true })
    }
  })
})

// Over a real socket: a mocked request cannot show when Node fires 'close'.
describe('Stop', () => {
  it('stops claude when the page hangs up', async () => {
    const child = fakeChild()
    const runClaude = vi.fn(() => child)
    const server = createServer(createHandler(deps({ runClaude })))
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    try {
      const call = request({
        port: server.address().port, host: '127.0.0.1', path: '/run', method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}` },
      })
      call.on('error', () => {})
      call.end(JSON.stringify({ prompt: 'fix it' }))
      await vi.waitFor(() => expect(runClaude).toHaveBeenCalled())
      expect(child.kill).not.toHaveBeenCalled()
      call.destroy()
      await vi.waitFor(() => expect(child.kill).toHaveBeenCalled())
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
