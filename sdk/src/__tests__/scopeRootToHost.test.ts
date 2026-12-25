import { describe, it, expect } from 'vitest'
import { scopeRootToHost } from '../components/Excalidraw/utils/scopeRootToHost'

describe('scopeRootToHost', () => {
  it('rewrites a standalone :root{} block to :host{} so root vars apply inside a shadow root', () => {
    const css = ':root{--zIndex-canvas: 1;--zIndex-interactiveCanvas: 2;--zIndex-layerUI: 4;}'
    expect(scopeRootToHost(css)).toBe(':host{--zIndex-canvas: 1;--zIndex-interactiveCanvas: 2;--zIndex-layerUI: 4;}')
  })

  it('handles whitespace between :root and the brace', () => {
    expect(scopeRootToHost(':root  {--a: 1;}')).toBe(':host  {--a: 1;}')
  })

  it('leaves :root[dir=...] compound selectors untouched (they target the host document, not var scope)', () => {
    const css = ':root[dir=ltr] .excalidraw .unlocked-icon{left:2px}'
    expect(scopeRootToHost(css)).toBe(css)
  })

  it('rewrites the standalone block but not the [dir] variants in the same stylesheet', () => {
    const css = ':root[dir=ltr] .excalidraw .x{left:2px}:root{--zIndex-layerUI: 4;}'
    expect(scopeRootToHost(css)).toBe(':root[dir=ltr] .excalidraw .x{left:2px}:host{--zIndex-layerUI: 4;}')
  })
})
