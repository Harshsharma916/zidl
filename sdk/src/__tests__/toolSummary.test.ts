import { describe, it, expect } from 'vitest'
import type { ChatPart } from '@common/chat'
import { describeToolCall, groupToolRuns } from '@/components/DevScribePanel/modules/Chat/toolSummary'

const tool = (name: string, summary: string, isError?: boolean): ChatPart =>
  ({ type: 'tool', name, summary, ...(isError ? { isError } : {}) })
const text = (t: string): ChatPart => ({ type: 'text', text: t })

describe('describeToolCall', () => {
  it('names the file instead of repeating the verb', () => {
    expect(describeToolCall('Read', { file_path: '/Users/h/app/src/Cart.tsx' })).toBe('Read Cart.tsx')
  })

  it('carries the pattern, and where it searched', () => {
    expect(describeToolCall('Grep', { pattern: 'autoSize' })).toBe('Grep autoSize')
    expect(describeToolCall('Grep', { pattern: 'autoSize', path: 'src/modules' })).toBe('Grep autoSize in modules')
  })

  it('cuts a long command down to a line', () => {
    const out = describeToolCall('Bash', { command: 'x'.repeat(200) })
    expect(out.startsWith('Bash ')).toBe(true)
    expect(out.length).toBeLessThan(80)
  })

  // Claude Code reports the call before the result, and some calls carry
  // nothing worth showing.
  it('falls back to the bare name when the input says nothing', () => {
    expect(describeToolCall('Read', {})).toBe('Read')
    expect(describeToolCall('Read', undefined)).toBe('Read')
    expect(describeToolCall('Read', { file_path: 42 })).toBe('Read')
  })
})

describe('groupToolRuns', () => {
  it('folds a run of calls into one block that counts them', () => {
    const blocks = groupToolRuns([tool('Read', 'Read a.tsx'), tool('Read', 'Read b.tsx'), tool('Grep', 'Grep x')])

    expect(blocks).toHaveLength(1)
    expect(blocks[0].kind).toBe('tools')
    if (blocks[0].kind !== 'tools') throw new Error('expected a tools block')
    expect(blocks[0].run.label).toBe('Read x2 · Grep')
    expect(blocks[0].run.summaries).toEqual(['Read a.tsx', 'Read b.tsx', 'Grep x'])
  })

  // Folding one line into a summary of one line helps nobody.
  it('leaves a lone call as itself', () => {
    const blocks = groupToolRuns([tool('Read', 'Read a.tsx')])
    expect(blocks).toEqual([{ kind: 'part', at: 0, part: tool('Read', 'Read a.tsx') }])
  })

  it('keeps the order of the turn, so text breaks a run apart', () => {
    const blocks = groupToolRuns([
      tool('Read', 'R1'), tool('Read', 'R2'), text('hi'), tool('Grep', 'G1'), tool('Grep', 'G2'),
    ])
    expect(blocks.map((b) => b.kind)).toEqual(['tools', 'part', 'tools'])
  })

  it('marks a run that contains a failure', () => {
    const blocks = groupToolRuns([tool('Edit', 'Edit a', true), tool('Read', 'Read b')])
    if (blocks[0].kind !== 'tools') throw new Error('expected a tools block')
    expect(blocks[0].run.isError).toBe(true)
  })

  it('has nothing to say about an empty turn', () => {
    expect(groupToolRuns([])).toEqual([])
  })
})
