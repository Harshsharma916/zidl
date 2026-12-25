import { describe, expect, it } from 'vitest'
import { displaySourcePath, splitSourceLocation, splitSourcePath } from '../sourcePath'

describe('displaySourcePath', () => {
  it('starts an absolute path at the repo folder', () => {
    expect(displaySourcePath('/Users/you/code/shop/src/pages/Cart.tsx')).toBe(
      'shop/src/pages/Cart.tsx',
    )
  })

  it('keeps the workspace above a monorepo package root', () => {
    expect(displaySourcePath('/Users/you/code/mono/apps/web/src/App.tsx')).toBe(
      'mono/apps/web/src/App.tsx',
    )
  })

  it('leaves a path already relative to the source root alone', () => {
    expect(displaySourcePath('src/pages/Cart.tsx')).toBe('src/pages/Cart.tsx')
    expect(displaySourcePath('./src/pages/Cart.tsx')).toBe('src/pages/Cart.tsx')
  })

  it('drops a bundler scheme prefix', () => {
    expect(displaySourcePath('webpack-internal:///./src/App.jsx')).toBe('src/App.jsx')
    expect(displaySourcePath('file:///Users/you/code/shop/src/App.tsx')).toBe(
      'shop/src/App.tsx',
    )
  })

  it('normalises windows separators', () => {
    expect(displaySourcePath('C:\\work\\shop\\src\\App.tsx')).toBe('shop/src/App.tsx')
  })

  it('falls back to the last few segments when no source root is recognisable', () => {
    expect(displaySourcePath('/Users/you/code/shop/ui/widgets/Cart.tsx')).toBe(
      'ui/widgets/Cart.tsx',
    )
  })

  it('matches root names whole, so a lookalike folder is not a root', () => {
    expect(displaySourcePath('/Users/you/apps-backup/shop/src/App.tsx')).toBe(
      'shop/src/App.tsx',
    )
  })

  it('returns undefined for a missing path', () => {
    expect(displaySourcePath(undefined)).toBeUndefined()
    expect(displaySourcePath('')).toBeUndefined()
  })
})

describe('splitSourcePath', () => {
  it('splits the display form into directory and filename', () => {
    expect(splitSourcePath('/Users/you/code/shop/src/pages/Cart.tsx')).toEqual({
      dir: 'shop/src/pages/',
      name: 'Cart.tsx',
    })
  })

  it('reports an empty directory for a bare filename', () => {
    expect(splitSourcePath('Cart.tsx')).toEqual({ dir: '', name: 'Cart.tsx' })
  })
})

// Splitting a stored path into the part that is one machine's business and the
// part that identifies the file anywhere — see splitSourceLocation.
describe('splitSourceLocation', () => {
  it('cuts an absolute path at the repo folder', () => {
    expect(splitSourceLocation('/Users/alice/code/shop/src/pages/Cart.tsx')).toEqual({
      prefix: '/Users/alice/code',
      repo: 'shop',
      rel: 'src/pages/Cart.tsx',
    })
  })

  it('keeps the package folder in a monorepo, since that is what says which app', () => {
    expect(splitSourceLocation('/Users/alice/mono/apps/web/src/App.tsx')).toEqual({
      prefix: '/Users/alice',
      repo: 'mono',
      rel: 'apps/web/src/App.tsx',
    })
  })

  it('handles a windows path, drive letter and backslashes alike', () => {
    expect(splitSourceLocation('C:\\Users\\alice\\shop\\src\\App.tsx')).toEqual({
      prefix: 'C:/Users/alice',
      repo: 'shop',
      rel: 'src/App.tsx',
    })
  })

  it('reports no repo for a path that already starts at the source root', () => {
    expect(splitSourceLocation('src/pages/Cart.tsx')).toEqual({
      prefix: '',
      repo: '',
      rel: 'src/pages/Cart.tsx',
    })
  })

  it('strips the schemes bundlers prepend', () => {
    expect(splitSourceLocation('file:///Users/alice/shop/src/App.tsx')?.rel).toBe('src/App.tsx')
    expect(splitSourceLocation('webpack-internal:///./src/App.tsx')?.rel).toBe('src/App.tsx')
  })

  // Without a recognisable source root there is no way to say which part of the
  // path is the machine's and which is the file's, and guessing would rebase
  // onto a path that does not exist. displaySourcePath's last-three-segments
  // fallback is fine for reading; it is not safe to reopen from.
  it('gives up rather than guess when no source root is recognisable', () => {
    expect(splitSourceLocation('/Users/alice/notes/thing.tsx')).toBeUndefined()
    expect(splitSourceLocation('')).toBeUndefined()
    expect(splitSourceLocation(undefined)).toBeUndefined()
  })
})
