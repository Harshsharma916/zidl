import { describe, it, expect, beforeEach } from 'vitest'
import { absoluteChangedPath } from '@/components/DevScribePanel/modules/Chat/changedFilePath'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())

describe('absoluteChangedPath', () => {
  it('joins a learned root, the folder and the file', () => {
    writeSlice('sourceRoots', { roots: { shop: '/Users/ann/code' }, override: '' })
    expect(absoluteChangedPath('shop', 'src/App.tsx')).toBe('/Users/ann/code/shop/src/App.tsx')
  })

  it('uses a typed override, trimming a trailing folder name and slashes', () => {
    writeSlice('sourceRoots', { roots: {}, override: '/Users/bo/code/shop/' })
    expect(absoluteChangedPath('shop', 'src/App.tsx')).toBe('/Users/bo/code/shop/src/App.tsx')
  })

  it('falls back to the repo-relative path when this machine cannot place the repo', () => {
    expect(absoluteChangedPath('shop', 'src/App.tsx')).toBe('src/App.tsx')
    expect(absoluteChangedPath(null, 'src/App.tsx')).toBe('src/App.tsx')
  })
})
