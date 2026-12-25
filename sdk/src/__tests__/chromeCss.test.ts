import { describe, it, expect } from 'vitest'
import { HIDE_CHROME_CSS } from '../components/Excalidraw/utils/chromeCss'

/**
 * A <button> does not inherit `color` — the UA stylesheet gives it `buttontext`,
 * a system colour resolved against the HOST DOCUMENT's colour scheme, which the
 * shadow root cannot isolate. So every control we inject as a <button> has to
 * name its own colour, or it turns white on any host that declares
 * `color-scheme: dark` and stays invisible on our light toolbar.
 *
 * That is not hypothetical: the three toolbar tools shipped without it and were
 * white on a dark-scheme host while looking correct on every light one.
 */
// Every declaration block whose selector list names exactly `selector`.
const rulesFor = (selector: string) =>
  HIDE_CHROME_CSS.split('}')
    .filter((block) => block.split('{')[0]?.split(',').includes(selector))
    .map((block) => block.split('{')[1] ?? '')

describe('injected chrome styles', () => {
  it.each([
    '.zidl-pin-tool',
    '.zidl-mode-toggle',
    '.zidl-eye-toggle',
    '.zidl-group-trigger',
    '.zidl-group-item',
    '.zidl-panel-btn',
  ])('%s sets its own colour rather than inheriting buttontext', (selector) => {
    const declarations = rulesFor(selector)
    expect(declarations.length).toBeGreaterThan(0)
    expect(declarations.some((d) => /(^|;)\s*color\s*:/.test(d))).toBe(true)
  })

  it('colours the tools from the Excalidraw surface token, with a literal fallback', () => {
    // The fallback matters as much as the token: `color: var(--undefined)` is
    // invalid at computed-value time, which for an inherited property means
    // `unset` — and `unset` on a button is buttontext again, the exact bug.
    expect(HIDE_CHROME_CSS).toContain('color:var(--color-on-surface,#1b1b1f)')
  })
})

// The toolbar's line-up is CSS, not markup: Excalidraw renders every tool and
// this sheet hides and re-orders them.
describe('toolbar line-up', () => {
  const label = (tool: string) => `label.ToolIcon:has(input[data-testid="toolbar-${tool}"])`

  it.each(['hand', 'eraser', 'image'])('hides the %s tool', (tool) => {
    expect(HIDE_CHROME_CSS).toContain(label(tool))
  })

  it.each(['selection', 'freedraw', 'text', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line'])(
    'hides %s, which lives in the injected Draw strip instead',
    (tool) => {
      expect(HIDE_CHROME_CSS).toContain(label(tool))
    },
  )

  it('orders the row mode, pin, draw, eye, recorder — dividers between the bands', () => {
    const orderOf = (selector: string) =>
      Number(
        HIDE_CHROME_CSS.match(
          new RegExp(`${selector.replace(/[.[\]()"^$*+?|\\]/g, '\\$&')}\\{order:(\\d+)\\}`),
        )?.[1],
      )
    expect([
      orderOf('.zidl-mode-toggle'),
      orderOf('.zidl-divider--mode'),
      orderOf('.zidl-pin-tool'),
      orderOf('.zidl-tool-group[data-group="draw"]'),
      orderOf('.zidl-eye-toggle'),
      orderOf('.zidl-divider--rec'),
      orderOf('.zidl-recorder-slot'),
    ]).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('expands the Draw strip sideways, and stacked once docked', () => {
    expect(HIDE_CHROME_CSS).toContain('flex-direction:row')
    expect(HIDE_CHROME_CSS).toMatch(/\.zidl-toolbar-vertical \.zidl-group-menu\{[^}]*flex-direction:column/)
  })

  it('sizes the injected controls to the compact 28px toolbar', () => {
    for (const sel of ['.zidl-pin-tool', '.zidl-group-item']) {
      expect(rulesFor(sel).some((d) => d.includes('width:28px;height:28px'))).toBe(true)
    }
  })

  it('draws the mode switch as a two-slot pill, stacked once docked', () => {
    expect(rulesFor('.zidl-mode-toggle').some((d) => d.includes('width:52px;height:28px'))).toBe(true)
    expect(rulesFor('.zidl-mode-toggle').some((d) => d.includes('border-radius:999px'))).toBe(true)
    expect(rulesFor('.zidl-toolbar-vertical .zidl-mode-toggle').some((d) => d.includes('width:28px;height:52px'))).toBe(true)
  })

  it("rounds the injected controls to Excalidraw's tool radius, not the Zidl one", () => {
    // They share a row with the native tools, so their hover and selected boxes
    // have to be the same shape.
    for (const sel of [
      '.zidl-pin-tool',
      '.zidl-eye-toggle',
      '.zidl-group-trigger',
    ]) {
      const decls = rulesFor(sel)
      expect(decls.some((d) => d.includes('border-radius:var(--border-radius-lg,.5rem)'))).toBe(true)
      expect(decls.some((d) => d.includes('border-radius:var(--ds-radius)'))).toBe(false)
    }
  })

  it('marks the pin-bug tool by colour, never by a resting fill', () => {
    // A background is how Excalidraw says "selected", so the resting button
    // must not carry one — only the red glyph sets it apart.
    expect(HIDE_CHROME_CSS).toContain('.zidl-pin-tool{color:var(--color-primary,#6965db)')
    // Heavier than the 1.5 the shared icon helper draws at.
    expect(HIDE_CHROME_CSS).toContain('.zidl-pin-tool svg{stroke-width:2}')
    const resting = HIDE_CHROME_CSS.split('.zidl-pin-tool{')[1]?.split('}')[0] ?? ''
    expect(resting).not.toMatch(/(^|;)background:/) // `transition:background` is fine
    // Armed, it tints with the same token a selected tool does; locked, it
    // drops to an inert grey.
    expect(HIDE_CHROME_CSS).toContain(
      '.zidl-pinning .zidl-pin-tool{background:var(--color-primary-light,#e3e2fe)}',
    )
    expect(HIDE_CHROME_CSS).toContain('.zidl-pin-tool:disabled{')
  })

  it('disables the injected dropdowns in interact mode, with the native tools', () => {
    expect(HIDE_CHROME_CSS).toContain('.zidl-interacting .zidl-tool-group')
  })
})

// Excalidraw centres the toolbar across the whole viewport, which parks its right
// end (and the recorder strip docked there) under the open panel at 1280px.
describe('toolbar clearance from the panel', () => {
  it('pads the top menu by the panel inset, so the centred toolbar clears the panel', () => {
    const declarations = rulesFor('.excalidraw .App-menu_top')
    expect(declarations.some((d) => /padding-right:[^;]*var\(--zidl-panel-inset/.test(d))).toBe(true)
  })
})
