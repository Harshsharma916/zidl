import { describe, it, expect, beforeEach, vi } from 'vitest'

// Both halves of source detection report a path that is true of THIS machine —
// they read the running app's own debug data. That is the only place the SDK
// ever learns where a repo lives here, so both have to record it.
vi.mock('@/components/DevScribePanel/modules/PinCapture/utils/reactSource', () => ({
  findReactSource: () => ({
    found: true,
    fileName: '/Users/dev/work/shop/src/Checkout.tsx',
    lineNumber: 42,
    columnNumber: 3,
    componentName: 'Checkout',
  }),
}))
vi.mock('@/components/DevScribePanel/modules/PinCapture/utils/sourceMap', () => ({
  resolveFrame: async () => ({
    file: '/Users/dev/work/shop/src/pages/Cart.tsx',
    line: 7,
    column: 1,
  }),
}))
vi.mock('@/utils/locator', () => ({
  buildLocator: () => ({ locator: 'getByRole', method: 'role' }),
  buildCssSelector: () => 'button',
}))

import { captureMark } from '../components/DevScribePanel/modules/PinCapture/utils/pinCapture'
import { resolveMarkSource } from '../components/DevScribePanel/modules/PinCapture/utils/resolveMarkSource'
import { readLocalRoots } from '@/utils/localSourceRoot'
import type { ScreenMark } from '@/utils/mark'

const doc = (el: Element | null) => ({ elementFromPoint: () => el }) as unknown as Document

beforeEach(() => localStorage.clear())

describe('learning this machine’s repo root', () => {
  it('records it when a pin is captured here', () => {
    captureMark(doc(document.createElement('button')), 10, 10, {
      route: '/checkout',
      viewportW: 1200,
      viewportH: 800,
    })

    expect(readLocalRoots()).toEqual({ shop: '/Users/dev/work' })
  })

  // React 19 reports positions in the bundle, not files; the real path only
  // arrives after the source map is fetched, which is a separate code path and
  // the one that runs for most modern apps.
  it('records it when the source map resolves the file afterwards', async () => {
    const mark = {
      bundledFrames: [{ url: 'http://localhost/app.js', line: 1, column: 2 }],
    } as unknown as ScreenMark

    const resolved = await resolveMarkSource(mark)

    expect(resolved.detectedFile).toBe('/Users/dev/work/shop/src/pages/Cart.tsx')
    expect(readLocalRoots()).toEqual({ shop: '/Users/dev/work' })
  })
})
