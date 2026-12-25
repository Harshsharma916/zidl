import { describe, it, expect } from 'vitest'
import { chatChangeId, MAX_DIFF_BYTES } from '../chat'

describe('chatChangeId', () => {
  it('is stable per task and path, url-safe, and distinct across paths and tasks', () => {
    const a = chatChangeId('t1', 'src/App.tsx')
    expect(a).toBe(chatChangeId('t1', 'src/App.tsx'))
    expect(a).toMatch(/^chg_[0-9a-f]{16}$/)
    expect(chatChangeId('t1', 'src/Other.tsx')).not.toBe(a)
    expect(chatChangeId('t2', 'src/App.tsx')).not.toBe(a)
  })

  it('caps stored diffs at 200KB', () => {
    expect(MAX_DIFF_BYTES).toBe(200 * 1024)
  })
})
