import { describe, it, expect, beforeEach } from 'vitest'
import {
  rememberLocalRoot,
  readLocalRoots,
  readRootOverride,
  writeRootOverride,
  toLocalSourcePath,
} from '@/utils/localSourceRoot'

const MINE = '/Users/dev/work/shop/src/pages/Cart.tsx'
const THEIRS = '/Users/alice/code/shop/src/pages/Cart.tsx'

beforeEach(() => localStorage.clear())

describe('rememberLocalRoot', () => {
  it('records the prefix above the repo folder, keyed by that folder', () => {
    rememberLocalRoot(MINE)
    expect(readLocalRoots()).toEqual({ shop: '/Users/dev/work' })
  })

  it('keeps a root per repo, so a machine with several checkouts works', () => {
    rememberLocalRoot(MINE)
    rememberLocalRoot('/Users/dev/side/blog/src/App.tsx')
    expect(readLocalRoots()).toEqual({ shop: '/Users/dev/work', blog: '/Users/dev/side' })
  })

  it('ignores what it cannot place: relative paths and unrecognisable ones', () => {
    rememberLocalRoot('src/pages/Cart.tsx')
    rememberLocalRoot('/Users/dev/notes/thing.tsx')
    rememberLocalRoot(undefined)
    expect(readLocalRoots()).toEqual({})
  })
})

describe('toLocalSourcePath', () => {
  it('rebases a teammate’s path onto this machine’s copy of the repo', () => {
    rememberLocalRoot(MINE)
    expect(toLocalSourcePath(THEIRS)).toBe(MINE)
  })

  it('leaves a path that is already local exactly where it is', () => {
    rememberLocalRoot(MINE)
    expect(toLocalSourcePath(MINE)).toBe(MINE)
  })

  // Nothing learned and nothing configured: the caller has to know it cannot
  // vouch for the path, because that is what sends it to the dev server first.
  it('says nothing when this machine has no root for that repo', () => {
    expect(toLocalSourcePath(THEIRS)).toBeUndefined()
  })

  it('does not touch a repo it has never seen', () => {
    rememberLocalRoot('/Users/dev/side/blog/src/App.tsx')
    expect(toLocalSourcePath(THEIRS)).toBeUndefined()
  })

  it('falls back to the root set in Settings', () => {
    writeRootOverride('/Users/dev/work')
    expect(toLocalSourcePath(THEIRS)).toBe(MINE)
  })

  // People paste the path they see in a terminal, which usually includes the
  // repo folder. Joining it verbatim would double it.
  it('accepts an override that already ends with the repo folder', () => {
    writeRootOverride('/Users/dev/work/shop/')
    expect(toLocalSourcePath(THEIRS)).toBe(MINE)
  })

  it('prefers a learned root over the override, since it was observed', () => {
    rememberLocalRoot(MINE)
    writeRootOverride('/Users/dev/somewhere-else')
    expect(toLocalSourcePath(THEIRS)).toBe(MINE)
  })

  it('has nothing to say about a relative path', () => {
    rememberLocalRoot(MINE)
    expect(toLocalSourcePath('src/pages/Cart.tsx')).toBeUndefined()
  })
})

describe('the override round-trips', () => {
  it('reads back what was written, and empty by default', () => {
    expect(readRootOverride()).toBe('')
    writeRootOverride('/Users/dev/work')
    expect(readRootOverride()).toBe('/Users/dev/work')
  })
})
