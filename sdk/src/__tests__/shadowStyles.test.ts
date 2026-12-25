import { describe, it, expect } from 'vitest'
import { scopeRootSelectorsToHost, splitDocumentRules } from '../utils/shadowStyles'

describe('scopeRootSelectorsToHost', () => {
  it('rewrites a bare :root to :host', () => {
    expect(scopeRootSelectorsToHost(':root { --x: 1 }')).toBe(':host { --x: 1 }')
  })

  it('rewrites :root[attr] to the functional :host([attr]) form', () => {
    expect(scopeRootSelectorsToHost(":root[data-theme='light'] { --x: 1 }")).toBe(
      ":host([data-theme='light']) { --x: 1 }",
    )
  })

  it('handles a selector list mixing the bare and attribute forms', () => {
    expect(scopeRootSelectorsToHost(":root, :root[data-theme='dark'] { --x: 1 }")).toBe(
      ":host, :host([data-theme='dark']) { --x: 1 }",
    )
  })
})

describe('splitDocumentRules', () => {
  it('hoists @property, which a shadow root would silently leave unregistered', () => {
    // Worse than being ignored: it still parses, so an animation over it becomes
    // DISCRETE instead of interpolating — a sweeping angle turns into a
    // two-frame flicker. Caught in a real browser, not by any of these tests.
    const css = `@property --beam { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
.x { color: red; }`
    const { documentRules, rest } = splitDocumentRules(css)
    expect(documentRules).toContain('@property --beam')
    expect(rest).not.toContain('@property')
    expect(rest).toContain('.x { color: red; }')
  })

  it('still hoists @font-face, and both together', () => {
    const css = `@font-face { font-family: A; src: url(a.woff2); }
@property --beam { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
.y { color: blue; }`
    const { documentRules, rest } = splitDocumentRules(css)
    expect(documentRules).toContain('@font-face')
    expect(documentRules).toContain('@property --beam')
    expect(rest.trim()).toBe('.y { color: blue; }')
  })

  it('leaves css with neither untouched', () => {
    const css = '.z { color: green; }'
    expect(splitDocumentRules(css)).toEqual({ documentRules: '', rest: css })
  })
})
