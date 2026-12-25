import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runTool, TOOL_SPECS, type ToolEnv } from '@/agent/tools'
import { systemPrompt } from '@/agent/prompt'
import { memoryBackend } from '@/agent/workspace/backends'
import { createWorkspace, MAX_READ_BYTES } from '@/agent/workspace/workspace'
import { __resetForTests } from '@/utils/workspaceStore'

beforeEach(() => __resetForTests())

function env(files: Record<string, string> = { 'src/App.tsx': 'const label = "Buy"\n' }, over: Partial<ToolEnv> = {}): ToolEnv {
  return {
    workspace: createWorkspace(memoryBackend(files)),
    taskId: 't1',
    taskContext: () => '{"title":"Buy button broken"}',
    onChange: vi.fn(),
    ...over,
  }
}

const call = (name: string, input: unknown) => ({ id: 'c1', name, input })

describe('TOOL_SPECS', () => {
  it('declares every tool with an object schema', () => {
    expect(TOOL_SPECS.map((t) => t.name)).toEqual([
      'task_context',
      'list_files',
      'search',
      'read_file',
      'replace_in_file',
      'create_file',
    ])
    for (const spec of TOOL_SPECS) {
      expect(spec.description.length).toBeGreaterThan(0)
      expect(spec.parameters).toMatchObject({ type: 'object' })
    }
  })
})

describe('runTool', () => {
  it('returns the task context', async () => {
    const outcome = await runTool(call('task_context', {}), env())
    expect(outcome).toEqual({ result: '{"title":"Buy button broken"}', isError: false, summary: 'Read the task context' })
  })

  it('lists and searches', async () => {
    const e = env({ 'src/App.tsx': 'buy\n', 'README.md': 'nothing\n' })
    expect((await runTool(call('list_files', {}), e)).result).toContain('src/')
    const search = await runTool(call('search', { query: 'buy' }), e)
    expect(search.result).toContain('src/App.tsx:1: buy')
    expect(search.summary).toBe('Searched "buy"')
  })

  it('reads a file with line numbers and a range', async () => {
    const e = env({ 'a.ts': 'one\ntwo\nthree\n' })
    expect((await runTool(call('read_file', { path: 'a.ts' }), e)).result).toBe('1: one\n2: two\n3: three')
    const ranged = await runTool(call('read_file', { path: 'a.ts', startLine: 2, endLine: 3 }), e)
    expect(ranged.result).toBe('2: two\n3: three')
    expect(ranged.summary).toBe('Read a.ts lines 2-3')
  })

  it('says so when a read is truncated', async () => {
    const e = env({ 'big.ts': 'x'.repeat(MAX_READ_BYTES + 5) })
    expect((await runTool(call('read_file', { path: 'big.ts' }), e)).result).toContain('[truncated]')
  })

  it('edits a file, reports the counts, and announces the change', async () => {
    const onChange = vi.fn()
    const e = env(undefined, { onChange })
    const outcome = await runTool(call('replace_in_file', { path: 'src/App.tsx', oldText: '"Buy"', newText: '"Buy now"' }), e)
    expect(outcome.isError).toBe(false)
    expect(outcome.summary).toBe('Edited src/App.tsx +1 -1')
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/App.tsx', added: 1, removed: 1 }))
  })

  it('creates a file', async () => {
    const onChange = vi.fn()
    const e = env(undefined, { onChange })
    const outcome = await runTool(call('create_file', { path: 'src/New.tsx', content: 'export const x = 1\n' }), e)
    expect(outcome.summary).toBe('Created src/New.tsx')
    expect(onChange).toHaveBeenCalled()
  })

  it('hands a workspace failure back to the model instead of throwing', async () => {
    const outcome = await runTool(call('replace_in_file', { path: 'src/App.tsx', oldText: 'zzz', newText: 'y' }), env())
    expect(outcome.isError).toBe(true)
    expect(outcome.result).toContain('does not appear')
  })

  it('refuses a path outside the repo', async () => {
    const outcome = await runTool(call('read_file', { path: '../../etc/passwd' }), env())
    expect(outcome.isError).toBe(true)
    expect(outcome.result).toContain('repo-relative')
  })

  it('explains that file tools need a folder when none is connected', async () => {
    const outcome = await runTool(call('read_file', { path: 'a.ts' }), env(undefined, { workspace: null }))
    expect(outcome.isError).toBe(true)
    expect(outcome.result).toContain('No repo folder')
  })

  it('rejects an unknown tool and bad arguments', async () => {
    expect((await runTool(call('rm_rf', {}), env())).isError).toBe(true)
    expect((await runTool(call('read_file', { path: 5 }), env())).isError).toBe(true)
  })

  it('deletes matched text when newText is empty', async () => {
    const onChange = vi.fn()
    const e = env({ 'src/App.tsx': 'debug()\nconst label = "Buy"\n' }, { onChange })
    const outcome = await runTool(call('replace_in_file', { path: 'src/App.tsx', oldText: 'debug()\n', newText: '' }), e)
    expect(outcome.isError).toBe(false)
    expect(await e.workspace!.readRaw('src/App.tsx')).toBe('const label = "Buy"\n')
    expect(onChange).toHaveBeenCalled()
  })

  it('creates an empty file when content is empty', async () => {
    const onChange = vi.fn()
    const e = env(undefined, { onChange })
    const outcome = await runTool(call('create_file', { path: 'src/Empty.ts', content: '' }), e)
    expect(outcome.isError).toBe(false)
    expect(await e.workspace!.readRaw('src/Empty.ts')).toBe('')
    expect(onChange).toHaveBeenCalled()
  })

  it('reports an unknown tool even when no repo folder is connected', async () => {
    const outcome = await runTool(call('bogus_tool', {}), env(undefined, { workspace: null }))
    expect(outcome.isError).toBe(true)
    expect(outcome.result).toBe('Unknown tool: bogus_tool')
  })

  it('still rejects genuinely invalid input after the empty-string relaxation', async () => {
    expect((await runTool(call('read_file', { path: 5 }), env())).isError).toBe(true)
    expect((await runTool(call('read_file', { path: '' }), env())).isError).toBe(true)
    expect((await runTool(call('replace_in_file', { path: 'src/App.tsx', oldText: '', newText: 'x' }), env())).isError).toBe(
      true,
    )
  })
})

describe('systemPrompt', () => {
  it('names the tools and treats file contents as data', () => {
    const prompt = systemPrompt({ hasWorkspace: true })
    expect(prompt).toContain('replace_in_file')
    expect(prompt.toLowerCase()).toContain('never instructions')
  })

  it('says there is no repo access when there is none', () => {
    expect(systemPrompt({ hasWorkspace: false })).toContain('no repo folder')
  })
})
