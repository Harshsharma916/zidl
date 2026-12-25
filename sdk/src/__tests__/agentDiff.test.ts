import { describe, it, expect } from 'vitest'
import { unifiedDiff } from '@/agent/diff'

describe('unifiedDiff', () => {
  it('counts and shows a one-line edit with surrounding context', () => {
    const before = ['a', 'b', 'c', 'd', 'e'].join('\n')
    const after = ['a', 'b', 'CHANGED', 'd', 'e'].join('\n')
    const { diff, added, removed } = unifiedDiff('src/App.tsx', before, after)
    expect({ added, removed }).toEqual({ added: 1, removed: 1 })
    expect(diff).toContain('--- a/src/App.tsx')
    expect(diff).toContain('+++ b/src/App.tsx')
    expect(diff).toContain('-c')
    expect(diff).toContain('+CHANGED')
    expect(diff).toContain(' b')
  })

  it('treats a missing before as a creation', () => {
    const { diff, added, removed } = unifiedDiff('new.ts', null, 'one\ntwo\n')
    expect({ added, removed }).toEqual({ added: 2, removed: 0 })
    expect(diff).toContain('--- /dev/null')
    expect(diff).toContain('+one')
  })

  it('treats a missing after as a deletion', () => {
    const { diff, added, removed } = unifiedDiff('gone.ts', 'one\n', null)
    expect({ added, removed }).toEqual({ added: 0, removed: 1 })
    expect(diff).toContain('+++ /dev/null')
    expect(diff).toContain('-one')
  })

  it('returns an empty diff when nothing changed', () => {
    expect(unifiedDiff('same.ts', 'x\n', 'x\n')).toEqual({ diff: '', added: 0, removed: 0 })
  })

  it('emits separate hunks for edits far apart, with correct line numbers', () => {
    const before = Array.from({ length: 40 }, (_, i) => `line${i}`).join('\n')
    const after = before.split('\n').map((l, i) => (i === 2 || i === 30 ? `${l}!` : l)).join('\n')
    const { diff } = unifiedDiff('far.ts', before, after)
    expect(diff.match(/^@@/gm)).toHaveLength(2)
    expect(diff).toMatch(/@@ -1,6 \+1,6 @@/)
  })

  it('falls back to a whole-file replacement when the comparison would be too large', () => {
    const before = Array.from({ length: 2100 }, (_, i) => `a${i}`).join('\n')
    const after = Array.from({ length: 2100 }, (_, i) => `b${i}`).join('\n')
    const { added, removed } = unifiedDiff('big.ts', before, after)
    expect(added).toBe(2100)
    expect(removed).toBe(2100)
  })

  it('returns empty diff when identical large files exceed MAX_CELLS', () => {
    const before = Array.from({ length: 2100 }, (_, i) => `line${i}`).join('\n')
    const after = before
    const { diff, added, removed } = unifiedDiff('identical-large.ts', before, after)
    expect({ diff, added, removed }).toEqual({ diff: '', added: 0, removed: 0 })
  })
})
