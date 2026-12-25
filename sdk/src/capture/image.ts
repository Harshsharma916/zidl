import { MAX_IMAGE_BYTES } from '@/components/DevScribePanel/modules/Tasks/utils/taskForm'
import { CaptureError } from './errors'
import type { CapturedImage, Rect } from './global'

/** Long edge models are sized for; larger only costs tokens. */
export const MAX_EDGE = 1568

const JPEG_QUALITIES = [0.85, 0.7, 0.55, 0.4]

export function scaleToFit(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const long = Math.max(width, height)
  if (long <= maxEdge) return { width, height }
  const k = maxEdge / long
  return { width: Math.round(width * k), height: Math.round(height * k) }
}

const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max)

/** The rect between two drag points, clamped to the viewport. */
export function normalizeRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  viewport: { width: number; height: number },
): Rect {
  const x1 = clamp(Math.min(a.x, b.x), viewport.width)
  const y1 = clamp(Math.min(a.y, b.y), viewport.height)
  const x2 = clamp(Math.max(a.x, b.x), viewport.width)
  const y2 = clamp(Math.max(a.y, b.y), viewport.height)
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}

export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return (b64.length / 4) * 3 - padding
}

/** PNG when it fits the task image limit, else JPEG at falling quality. */
export function encodeWithinBudget(canvas: HTMLCanvasElement, budget = MAX_IMAGE_BYTES): CapturedImage {
  const out = (mediaType: CapturedImage['mediaType'], dataUrl: string): CapturedImage => ({
    mediaType,
    dataUrl,
    bytes: dataUrlBytes(dataUrl),
    width: canvas.width,
    height: canvas.height,
  })
  const png = out('image/png', canvas.toDataURL('image/png'))
  if (png.bytes <= budget) return png
  for (const q of JPEG_QUALITIES) {
    const jpeg = out('image/jpeg', canvas.toDataURL('image/jpeg', q))
    if (jpeg.bytes <= budget) return jpeg
  }
  throw new CaptureError('too_large', 'screenshot is over the image limit')
}

const TRANSPARENT = /^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/

/**
 * What shows behind the page: body, else html, else the browser's white. A
 * transparent canvas turns black once encoded as JPEG.
 */
export function pageBackground(win: Window): string {
  for (const el of [win.document.body, win.document.documentElement]) {
    const color = el ? win.getComputedStyle(el).backgroundColor : ''
    if (color && !TRANSPARENT.test(color)) return color
  }
  return '#fff'
}

/** The SDK's own host, kept out of every capture. */
export function isZidlNode(node: Node): boolean {
  return node instanceof Element && node.id === 'zidl-root'
}
