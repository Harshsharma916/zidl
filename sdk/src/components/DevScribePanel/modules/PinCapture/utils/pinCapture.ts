import type { ScreenMark } from '@/utils/mark'
import { findReactSource } from '@/components/DevScribePanel/modules/PinCapture/utils/reactSource'
import { buildLocator, buildCssSelector } from '@/utils/locator'
import { rememberLocalRoot } from '@/utils/localSourceRoot'
import { getViewContext } from '@/utils/viewContext'

export interface MarkContext {
  commit?: string
  route: string
  viewportW: number
  viewportH: number
}

/**
 * The host-page element under a viewport point, looking through Zidl's own
 * overlay. The one hit test behind both a pin's click and Select's hover outline.
 */
export function hostElementAt(doc: Document, clientX: number, clientY: number): Element | null {
  const overlay = doc.getElementById?.('zidl-root') as HTMLElement | null
  // The whole stack at that point, minus Zidl: cheap enough to run per frame
  // while hovering, and it leaves the overlay's layout alone.
  if (typeof doc.elementsFromPoint === 'function') {
    return (
      doc
        .elementsFromPoint(clientX, clientY)
        .find((el) => !overlay || (el !== overlay && !overlay.contains(el))) ?? null
    )
  }
  // `display:none` (not pointer-events:none): in draw mode the draw layer sets
  // an explicit pointer-events:auto that overrides an ancestor `none`, so the
  // overlay would still intercept elementFromPoint. A descendant cannot override
  // an ancestor's display:none, so it reliably removes the whole overlay.
  const prevDisplay = overlay?.style.display
  if (overlay) overlay.style.display = 'none'
  try {
    return doc.elementFromPoint(clientX, clientY)
  } finally {
    if (overlay) overlay.style.display = prevDisplay ?? ''
  }
}

export function captureMark(
  doc: Document,
  clientX: number,
  clientY: number,
  ctx: MarkContext,
): ScreenMark {
  // The annotate-mode overlay sits on top of the page; hide it from hit-testing
  // so we resolve the real app element underneath, not the Zidl host.
  // `display:none` (not pointer-events:none): in draw mode the draw layer sets
  // an explicit pointer-events:auto that overrides an ancestor `none`, so the
  // overlay would still intercept elementFromPoint. A descendant cannot override
  // an ancestor's display:none, so it reliably removes the whole overlay.
  const overlayHost = doc.getElementById?.('zidl-root') as HTMLElement | null
  const prevDisplay = overlayHost?.style.display
  if (overlayHost) overlayHost.style.display = 'none'
  const source = findReactSource(doc, clientX, clientY)
  const el = doc.elementFromPoint(clientX, clientY)
  if (overlayHost) overlayHost.style.display = prevDisplay ?? ''
  const locatorResult = el ? buildLocator(el) : { locator: '', method: '' }
  // `locator` is for humans (and Playwright); it is only a valid CSS selector
  // when the method happens to be `css`. Anchoring needs one that querySelector
  // can always resolve, so record it separately.
  const cssPath = el ? buildCssSelector(el) : null
  const cls =
    el && typeof el.className === 'string' ? el.className.split(' ')[0] : undefined

  const win = doc.defaultView
  // Where the click landed inside the resolved element, as a fraction of its
  // box — so the marker can be re-anchored to the live element (tracking
  // nested-container scroll and reflow), not just the window scroll.
  // Whatever React just told us is true of the machine this browser runs on —
  // the only chance the SDK gets to learn where this repo lives here, which is
  // what makes a teammate's pin openable later. See localSourceRoot.ts.
  if (source.found) rememberLocalRoot(source.fileName)

  const rect = el?.getBoundingClientRect()
  const offsetXNorm =
    rect && rect.width > 0 ? (clientX - rect.left) / rect.width : undefined
  const offsetYNorm =
    rect && rect.height > 0 ? (clientY - rect.top) / rect.height : undefined
  return {
    x: (clientX / ctx.viewportW) * 100,
    y: (clientY / ctx.viewportH) * 100,
    // Record the scroll at capture so the marker can be re-anchored to the
    // document position (clientX/Y are viewport-relative and drift on scroll).
    scrollX: win?.scrollX ?? 0,
    scrollY: win?.scrollY ?? 0,
    offsetXNorm,
    offsetYNorm,
    elementTag: el?.tagName?.toLowerCase() || undefined,
    elementId: el?.id || undefined,
    elementClass: cls || undefined,
    elementText: el?.textContent?.trim()?.slice(0, 80) || undefined,
    componentName: source.componentName ?? undefined,
    detectedFile: source.found ? source.fileName : undefined,
    detectedLine: source.found ? source.lineNumber : undefined,
    columnNumber: source.found ? source.columnNumber : undefined,
    detectionMethod: source.found ? 'react-debug-source' : 'none',
    // React 19 leaves this the only trace of where the element was written.
    // Carried on the mark so `resolveMarkSource` can finish the job off the
    // click path — the lookup needs the network, and this must not.
    bundledFrames: source.bundledFrames,
    locator: locatorResult.locator,
    locatorMethod: locatorResult.method,
    cssPath: cssPath ?? undefined,
    appUrl: doc.location?.origin ?? '',
    pinnedUrl: doc.location?.href,
    route: ctx.route,
    // Read from the live DOM at click time so the pin is bound to the surface
    // the user actually clicked on, not a stale render value.
    viewContext: getViewContext(doc),
    commit: ctx.commit,
  }
}
