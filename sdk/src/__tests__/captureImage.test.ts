import { describe, it, expect, vi } from 'vitest'
import {
  dataUrlBytes,
  encodeWithinBudget,
  isZidlNode,
  normalizeRect,
  pageBackground,
  scaleToFit,
} from '@/capture/image'
import { CaptureError, isCaptureError } from '@/capture/errors'

/** A data URL whose decoded payload is `bytes` long. */
const urlOf = (type: string, bytes: number) => `data:${type};base64,${'A'.repeat(Math.ceil(bytes / 3) * 4)}`

function canvas(sizes: Record<string, number>) {
  const toDataURL = vi.fn((type: string, quality?: number) => {
    const key = type === 'image/png' ? 'png' : `jpeg@${quality}`
    return urlOf(type, sizes[key] ?? sizes.jpeg ?? 0)
  })
  return { width: 400, height: 300, toDataURL } as unknown as HTMLCanvasElement & { toDataURL: typeof toDataURL }
}

describe('scaleToFit', () => {
  it('leaves a small image alone', () => {
    expect(scaleToFit(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('caps the long edge and keeps the aspect ratio', () => {
    expect(scaleToFit(3136, 1000)).toEqual({ width: 1568, height: 500 })
    expect(scaleToFit(1000, 3136)).toEqual({ width: 500, height: 1568 })
  })
})

describe('normalizeRect', () => {
  const viewport = { width: 1000, height: 800 }

  it('turns any drag direction into a positive rect', () => {
    expect(normalizeRect({ x: 300, y: 200 }, { x: 100, y: 50 }, viewport)).toEqual({ x: 100, y: 50, width: 200, height: 150 })
  })

  it('clamps a drag that leaves the window', () => {
    expect(normalizeRect({ x: 900, y: 700 }, { x: 1200, y: -40 }, viewport)).toEqual({ x: 900, y: 0, width: 100, height: 700 })
  })
})

describe('dataUrlBytes', () => {
  it('counts the decoded bytes, not the characters', () => {
    expect(dataUrlBytes('data:image/png;base64,AAAA')).toBe(3)
    expect(dataUrlBytes('data:image/png;base64,AAA=')).toBe(2)
    expect(dataUrlBytes('data:image/png;base64,AA==')).toBe(1)
  })
})

describe('encodeWithinBudget', () => {
  it('keeps a PNG that fits', () => {
    const c = canvas({ png: 500 })
    expect(encodeWithinBudget(c, 1000)).toMatchObject({ mediaType: 'image/png', width: 400, height: 300 })
    expect(c.toDataURL).toHaveBeenCalledTimes(1)
  })

  it('falls back to JPEG, stepping quality down until it fits', () => {
    const c = canvas({ png: 5000, 'jpeg@0.85': 2000, 'jpeg@0.7': 900 })
    const out = encodeWithinBudget(c, 1000)
    expect(out.mediaType).toBe('image/jpeg')
    expect(out.bytes).toBeLessThanOrEqual(1000)
  })

  it('gives up with too_large when nothing fits', () => {
    const c = canvas({ png: 5000, jpeg: 5000 })
    try {
      encodeWithinBudget(c, 1000)
      expect.unreachable()
    } catch (e) {
      expect(isCaptureError(e) && e.kind).toBe('too_large')
    }
  })
})

describe('isZidlNode', () => {
  it('matches the SDK host and nothing else', () => {
    const host = document.createElement('div')
    host.id = 'zidl-root'
    expect(isZidlNode(host)).toBe(true)
    expect(isZidlNode(document.createElement('div'))).toBe(false)
    expect(isZidlNode(document.createTextNode('x'))).toBe(false)
  })
})

describe('isCaptureError', () => {
  // The chunk and the embed are separate bundles, so instanceof cannot be trusted.
  it('recognises the error by name across bundles', () => {
    expect(isCaptureError(new CaptureError('render', 'x'))).toBe(true)
    expect(isCaptureError(Object.assign(new Error('x'), { name: 'CaptureError', kind: 'load' }))).toBe(true)
    expect(isCaptureError(new Error('x'))).toBe(false)
  })
})

describe('pageBackground', () => {
  it('uses the body colour, then the html colour, then white', () => {
    document.body.style.background = ''
    document.documentElement.style.background = ''
    expect(pageBackground(window)).toBe('#fff')
    document.documentElement.style.background = 'rgb(0, 0, 255)'
    expect(pageBackground(window)).toBe('rgb(0, 0, 255)')
    document.body.style.background = 'rgb(255, 0, 0)'
    expect(pageBackground(window)).toBe('rgb(255, 0, 0)')
    document.body.style.background = ''
    document.documentElement.style.background = ''
  })
})
