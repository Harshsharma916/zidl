import { describe, it, expect, vi } from 'vitest'

vi.mock('@/components/DevScribePanel/modules/PinCapture/utils/reactSource', () => ({
  findReactSource: () => ({
    found: true, fileName: 'src/Checkout.tsx', lineNumber: 42, columnNumber: 3, componentName: 'Checkout',
  }),
}))
vi.mock('@/utils/locator', () => ({
  buildLocator: () => ({ locator: "getByRole('button', { name: \"Buy now\" })", method: 'role' }),
  buildCssSelector: () => 'section.checkout > button',
}))

import { captureMark } from '../components/DevScribePanel/modules/PinCapture/utils/pinCapture'

function fakeDoc(el: Element | null): Document {
  return { elementFromPoint: () => el } as unknown as Document
}

describe('captureMark', () => {

  it('builds a ScreenMark with source, locator, commit, route and normalized coords', () => {
    const el = document.createElement('button')
    el.id = 'buy'
    el.className = 'buy primary'
    el.textContent = 'Buy now'
    const mark = captureMark(fakeDoc(el), 240, 300, {
      commit: 'abc1234', route: '/checkout', viewportW: 1200, viewportH: 800,
    })
    expect(mark.x).toBeCloseTo(20) // 240/1200 * 100
    expect(mark.y).toBeCloseTo(37.5) // 300/800 * 100
    expect(mark.elementTag).toBe('button')
    expect(mark.elementId).toBe('buy')
    expect(mark.elementClass).toBe('buy')
    expect(mark.detectedFile).toBe('src/Checkout.tsx')
    expect(mark.detectedLine).toBe(42)
    expect(mark.detectionMethod).toBe('react-debug-source')
    expect(mark.locator).toBe("getByRole('button', { name: \"Buy now\" })")
    expect(mark.commit).toBe('abc1234')
    expect(mark.route).toBe('/checkout')
  })

  // The locator is Playwright syntax for every strategy but `css`, so the
  // renderer cannot querySelector it. A separate CSS path is recorded alongside
  // it, otherwise element anchoring only ever works for `css`-method pins.
  it('records a CSS path for anchoring even when the locator is not CSS', () => {
    const el = document.createElement('button')
    const mark = captureMark(fakeDoc(el), 10, 10, {
      route: '/', viewportW: 100, viewportH: 100,
    })
    expect(mark.locatorMethod).toBe('role') // locator itself is unusable as a selector
    expect(mark.cssPath).toBe('section.checkout > button')
  })

  it('omits the CSS path when no selector resolves back to the element', () => {
    const mark = captureMark(fakeDoc(null), 0, 0, { route: '/', viewportW: 100, viewportH: 100 })
    expect(mark.cssPath).toBeUndefined()
  })

  it('removes the overlay via display:none while resolving the element', () => {
    // In draw mode the draw layer sets an explicit pointer-events:auto that
    // overrides an ancestor `none`, so hiding the overlay host with
    // pointer-events is not enough — elementFromPoint would return the overlay.
    // display:none can't be overridden by a descendant, so it must be used.
    const overlay = document.createElement('div')
    overlay.id = 'zidl-root'
    document.body.appendChild(overlay)

    let displayDuringHitTest: string | undefined
    const el = document.createElement('button')
    const doc = {
      getElementById: (id: string) => (id === 'zidl-root' ? overlay : null),
      elementFromPoint: () => {
        displayDuringHitTest = overlay.style.display
        return el
      },
      defaultView: window,
    } as unknown as Document

    captureMark(doc, 10, 10, { route: '/', viewportW: 100, viewportH: 100 })

    expect(displayDuringHitTest).toBe('none') // overlay not hit-testable during resolve
    expect(overlay.style.display).toBe('') // and restored afterward

    document.body.removeChild(overlay)
  })

  it('degrades when no element/source is found', () => {
    const mark = captureMark(fakeDoc(null), 0, 0, { route: '/x', viewportW: 100, viewportH: 100 })
    expect(mark.detectionMethod).toBe('react-debug-source') // source mock still returns found
    expect(mark.locator).toBe('') // no element → no locator
    expect(mark.route).toBe('/x')
  })
})
