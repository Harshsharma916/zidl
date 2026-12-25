import { describe, it, expect, beforeEach } from 'vitest'
import { applyCreate, applyReplace, currentChange, revertFile } from '@/agent/workspace/edits'
import { memoryBackend } from '@/agent/workspace/backends'
import { createWorkspace } from '@/agent/workspace/workspace'
import { __resetForTests, getOriginal } from '@/utils/workspaceStore'

beforeEach(() => __resetForTests())

function setup(files: Record<string, string> = { 'src/App.tsx': 'const label = "Buy"\n' }) {
  const backend = memoryBackend(files)
  return { backend, ws: createWorkspace(backend) }
}

describe('applyReplace', () => {
  it('replaces the one match, reports counts, and keeps the original', async () => {
    const { backend, ws } = setup()
    const summary = await applyReplace(ws, 't1', 'src/App.tsx', '"Buy"', '"Buy now"')
    expect(backend.files.get('src/App.tsx')).toBe('const label = "Buy now"\n')
    expect(summary).toMatchObject({ path: 'src/App.tsx', added: 1, removed: 1 })
    expect(summary.diff).toContain('+const label = "Buy now"')
    expect((await getOriginal('t1', 'src/App.tsx'))?.original).toBe('const label = "Buy"\n')
  })

  it('refuses when the text is missing or appears more than once', async () => {
    const { ws } = setup({ 'a.ts': 'x\nx\n' })
    await expect(applyReplace(ws, 't1', 'a.ts', 'zzz', 'y')).rejects.toMatchObject({ code: 'no_match' })
    await expect(applyReplace(ws, 't1', 'a.ts', 'x', 'y')).rejects.toMatchObject({ code: 'many_matches' })
  })

  it('refuses to edit a file that does not exist', async () => {
    const { ws } = setup()
    await expect(applyReplace(ws, 't1', 'nope.ts', 'a', 'b')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('keeps the first original across two edits to the same file', async () => {
    const { ws } = setup()
    await applyReplace(ws, 't1', 'src/App.tsx', '"Buy"', '"Buy now"')
    const second = await applyReplace(ws, 't1', 'src/App.tsx', '"Buy now"', '"Purchase"')
    expect((await getOriginal('t1', 'src/App.tsx'))?.original).toBe('const label = "Buy"\n')
    expect(second.diff).toContain('+const label = "Purchase"')
  })
})

describe('applyCreate', () => {
  it('creates a file and records that it did not exist before', async () => {
    const { backend, ws } = setup()
    const summary = await applyCreate(ws, 't1', 'src/New.tsx', 'export const x = 1\n')
    expect(backend.files.get('src/New.tsx')).toBe('export const x = 1\n')
    expect(summary).toMatchObject({ added: 1, removed: 0 })
    expect(await getOriginal('t1', 'src/New.tsx')).toMatchObject({ original: null })
  })

  it('saves the original when it overwrites an existing file', async () => {
    const { ws } = setup({ 'a.ts': 'before\n' })
    await applyCreate(ws, 't1', 'a.ts', 'after\n')
    expect((await getOriginal('t1', 'a.ts'))?.original).toBe('before\n')
  })
})

describe('revertFile', () => {
  it('restores the original and forgets it', async () => {
    const { backend, ws } = setup()
    await applyReplace(ws, 't1', 'src/App.tsx', '"Buy"', '"Buy now"')
    expect(await revertFile(ws, 't1', 'src/App.tsx')).toEqual({ status: 'reverted' })
    expect(backend.files.get('src/App.tsx')).toBe('const label = "Buy"\n')
    expect(await getOriginal('t1', 'src/App.tsx')).toBeUndefined()
  })

  it('deletes a file the agent created', async () => {
    const { backend, ws } = setup()
    await applyCreate(ws, 't1', 'src/New.tsx', 'x\n')
    expect(await revertFile(ws, 't1', 'src/New.tsx')).toEqual({ status: 'reverted' })
    expect(backend.files.has('src/New.tsx')).toBe(false)
  })

  it('reports a conflict when the file changed since the agent wrote it, and forces past it', async () => {
    const { backend, ws } = setup()
    await applyReplace(ws, 't1', 'src/App.tsx', '"Buy"', '"Buy now"')
    backend.files.set('src/App.tsx', 'edited by hand\n')

    const conflict = await revertFile(ws, 't1', 'src/App.tsx')
    expect(conflict).toEqual({ status: 'conflict', current: 'edited by hand\n' })
    expect(backend.files.get('src/App.tsx')).toBe('edited by hand\n')

    expect(await revertFile(ws, 't1', 'src/App.tsx', { force: true })).toEqual({ status: 'reverted' })
    expect(backend.files.get('src/App.tsx')).toBe('const label = "Buy"\n')
  })

  it('reports nothing to revert when no original was kept', async () => {
    const { ws } = setup()
    expect(await revertFile(ws, 't1', 'src/App.tsx')).toEqual({ status: 'nothing' })
  })
})

describe('currentChange', () => {
  it('diffs the original against what is on disk now', async () => {
    const { backend, ws } = setup()
    await applyReplace(ws, 't1', 'src/App.tsx', '"Buy"', '"Buy now"')
    backend.files.set('src/App.tsx', 'const label = "Buy later"\n')
    const change = await currentChange(ws, 't1', 'src/App.tsx')
    expect(change?.diff).toContain('+const label = "Buy later"')
  })

  it('returns null when nothing was recorded for that file', async () => {
    const { ws } = setup()
    expect(await currentChange(ws, 't1', 'src/App.tsx')).toBeNull()
  })
})
