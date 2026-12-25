import { describe, it, expect } from 'vitest'
import { isForbidden, isIgnored, normalizeRepoPath, parseGitignore, WorkspaceError } from '@/agent/workspace/paths'
import { directoryBackend, memoryBackend } from '@/agent/workspace/backends'
import { createWorkspace, MAX_READ_BYTES } from '@/agent/workspace/workspace'

const ws = (files: Record<string, string>) => createWorkspace(memoryBackend(files))

describe('path rules', () => {
  it('normalises a repo-relative path', () => {
    expect(normalizeRepoPath('./src//App.tsx')).toBe('src/App.tsx')
    expect(normalizeRepoPath('src\\App.tsx')).toBe('src/App.tsx')
  })

  it('rejects escapes, absolute paths and drive letters', () => {
    for (const bad of ['../secrets', '/etc/passwd', 'C:/Windows', 'src/../../x', '']) {
      expect(() => normalizeRepoPath(bad)).toThrow(WorkspaceError)
    }
  })

  it('never allows git internals, dependencies or env files', () => {
    expect(isForbidden('.git/config')).toBe(true)
    expect(isForbidden('node_modules/react/index.js')).toBe(true)
    expect(isForbidden('.env')).toBe(true)
    expect(isForbidden('.env.local')).toBe(true)
    expect(isForbidden('src/App.tsx')).toBe(false)
  })

  it('folds case and trailing dots so a case-insensitive filesystem cannot bypass the guard', () => {
    expect(isForbidden('.ENV')).toBe(true)
    expect(isForbidden('.Env')).toBe(true)
    expect(isForbidden('.GIT/config')).toBe(true)
    expect(isForbidden('NODE_MODULES/x')).toBe(true)
    expect(isForbidden('.git.')).toBe(true)
    expect(isForbidden('src/App.tsx')).toBe(false)
  })

  it('skips build output and gitignore patterns when listing', () => {
    const patterns = parseGitignore('# comment\n\ncoverage/\n*.log\n/tmp\n!keep.log\n')
    expect(patterns).toEqual(['coverage/', '*.log', '/tmp'])
    expect(isIgnored('dist/app.js', patterns)).toBe(true)
    expect(isIgnored('coverage/report.html', patterns)).toBe(true)
    expect(isIgnored('server.log', patterns)).toBe(true)
    expect(isIgnored('tmp/x', patterns)).toBe(true)
    expect(isIgnored('src/App.tsx', patterns)).toBe(false)
  })

  it('does not throw on a gitignore pattern starting with ?', () => {
    expect(() => isIgnored('x', ['?x'])).not.toThrow()
  })
})

describe('workspace', () => {
  it('reads a file and reports nothing for a missing one', async () => {
    const w = ws({ 'src/App.tsx': 'hello' })
    expect(await w.read('src/App.tsx')).toEqual({ content: 'hello', truncated: false })
    expect(await w.read('src/Missing.tsx')).toBeNull()
  })

  it('truncates a file over the read limit', async () => {
    const w = ws({ 'big.ts': 'x'.repeat(MAX_READ_BYTES + 10) })
    const result = await w.read('big.ts')
    expect(result?.truncated).toBe(true)
    expect(result?.content.length).toBe(MAX_READ_BYTES)
  })

  it('refuses to read or write a forbidden path', async () => {
    const w = ws({ '.env': 'SECRET=1' })
    await expect(w.read('.env')).rejects.toMatchObject({ code: 'forbidden' })
    await expect(w.write('.git/config', 'x')).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('rejects rather than throws for a forbidden readRaw or a malformed remove path', async () => {
    const w = ws({ '.env': 'SECRET=1', 'a.ts': 'one' })
    await expect(w.readRaw('.env')).rejects.toMatchObject({ code: 'forbidden' })
    await expect(w.remove('../escape.ts')).rejects.toMatchObject({ code: 'bad_path' })
  })

  it('refuses a case-bypassed forbidden path at the workspace level, not just the unit check', async () => {
    const w = ws({ '.ENV': 'SECRET=1' })
    await expect(w.readRaw('.ENV')).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('lists entries with directories marked, hiding ignored ones', async () => {
    const w = ws({
      'src/App.tsx': 'a',
      'src/util.ts': 'b',
      'dist/app.js': 'c',
      'node_modules/react/index.js': 'd',
      'README.md': 'e',
    })
    expect(await w.list()).toEqual(['README.md', 'src/'])
    expect(await w.list('src')).toEqual(['src/App.tsx', 'src/util.ts'])
  })

  it('searches file contents, skipping ignored files and capping hits', async () => {
    const w = ws({
      'src/a.ts': 'const buy = 1\nconst other = 2\n',
      'src/b.ts': 'buy()\n',
      'dist/c.js': 'buy()\n',
    })
    expect(await w.search('buy')).toEqual([
      { path: 'src/a.ts', line: 1, text: 'const buy = 1' },
      { path: 'src/b.ts', line: 1, text: 'buy()' },
    ])
  })

  it('writes and removes through the backend', async () => {
    const backend = memoryBackend({ 'a.ts': 'one' })
    const w = createWorkspace(backend)
    await w.write('a.ts', 'two')
    expect(backend.files.get('a.ts')).toBe('two')
    await w.remove('a.ts')
    expect(backend.files.has('a.ts')).toBe(false)
  })
})

describe('directory backend', () => {
  it('propagates a permission error instead of reporting the file as missing', async () => {
    const stubRoot = {
      async getFileHandle() {
        throw Object.assign(new Error('permission revoked'), { name: 'NotAllowedError' })
      },
    } as unknown as FileSystemDirectoryHandle
    const backend = directoryBackend(stubRoot)
    await expect(backend.readFile('a.ts')).rejects.toMatchObject({ name: 'NotAllowedError' })
  })
})
