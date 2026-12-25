// A captured on-screen mark: the click location (viewport-normalized percent),
// the resolved element, and any detected React source. Shared by the SDK's pin
// capture and the app's viewer.
export interface ScreenMark {
  x: number
  y: number
  // Host page scroll offset at capture time. Lets the marker be re-anchored to
  // the document (not the viewport) so it stays on the same content on scroll.
  scrollX?: number
  scrollY?: number
  // Click position within the resolved element, as a fraction of its box —
  // for re-anchoring the marker to the live element (tracks container scroll).
  offsetXNorm?: number
  offsetYNorm?: number
  elementTag?: string
  elementId?: string
  elementClass?: string
  elementText?: string
  componentName?: string
  detectedFile?: string
  detectedLine?: number
  columnNumber?: number
  detectionMethod?:
    | 'react-debug-source'
    | 'react-debug-stack'
    | 'css-path'
    | 'locator'
    | 'none'
  /**
   * Positions in the dev bundle awaiting a source-map lookup (React 19, where
   * fibers no longer carry `_debugSource`). Transient working data: it is read
   * by `resolveMarkSource` on the way to `detectedFile` and never copied onto
   * the stored pin.
   */
  bundledFrames?: { url: string; line: number; column: number }[]
  cssPath?: string
  locator?: string
  locatorMethod?: string
  appUrl: string
  /**
   * The full href at capture time, INCLUDING query values.
   *
   * `route` deliberately keeps only param NAMES, so every visit to a screen
   * groups under one key — which is what makes a route's pins a set rather than
   * one per id. That grouping is the point, but it means the route alone can
   * never navigate back to the exact record a pin was placed on. This is kept
   * alongside it, purely so "jump to pin" can land where the pin actually is.
   *
   * NEVER shown in the panel: query values routinely carry ids, tokens and
   * customer data, and a route label is a grouping, not a location.
   */
  pinnedUrl?: string
  route?: string
  // Which surface of the host page was on screen at capture: '' for the base
  // page, or a signature of the top-most open modal. The URL does not change
  // when a modal opens, so route alone cannot scope a mark. See
  // shared/viewContext.ts.
  viewContext?: string
  commit?: string
}
