import { domToCanvas } from 'modern-screenshot'
import { CaptureError, isCaptureError } from './errors'
import type { CapturedImage, Rect } from './global'
import { encodeWithinBudget, isZidlNode, pageBackground, scaleToFit } from './image'

/**
 * Renders what is on screen inside `rect` (viewport CSS pixels) to an image.
 *
 * The viewport is rendered from the live DOM, then cropped. restoreScrollPosition
 * carries the window's and every inner scroller's offset into the clone; adding
 * a translate on top of it shifts the page twice.
 */
export async function captureRegion(win: Window, rect: Rect): Promise<CapturedImage> {
  const doc = win.document
  const dpr = win.devicePixelRatio || 1
  try {
    const viewport = await domToCanvas(doc.documentElement, {
      width: win.innerWidth,
      height: win.innerHeight,
      scale: dpr,
      filter: (node) => !isZidlNode(node),
      backgroundColor: pageBackground(win),
      features: { restoreScrollPosition: true },
    })

    const size = scaleToFit(Math.round(rect.width * dpr), Math.round(rect.height * dpr))
    const crop = doc.createElement('canvas')
    crop.width = size.width
    crop.height = size.height
    const ctx = crop.getContext('2d')
    if (!ctx) throw new CaptureError('render', 'no 2d context')
    ctx.drawImage(
      viewport,
      rect.x * dpr,
      rect.y * dpr,
      rect.width * dpr,
      rect.height * dpr,
      0,
      0,
      size.width,
      size.height,
    )
    return encodeWithinBudget(crop)
  } catch (e) {
    if (isCaptureError(e)) throw e
    throw new CaptureError('render', e instanceof Error ? e.message : String(e))
  }
}
