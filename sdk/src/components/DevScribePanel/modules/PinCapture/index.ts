// Pinning a task to a spot on the host page, and drawing the markers back.
//
// `captureMark` runs at click time and resolves the element under the cursor
// (plus its React source, when the host is a dev build). `resolveMarkSource`
// finishes that job for React 19, where the file is only recoverable through a
// source map and therefore cannot be had synchronously. `anchors` resolves a
// stored pin back to a live element; the hooks keep that resolution current as
// the host page scrolls, reflows, mounts and unmounts.
export { default as PinMarkers } from './PinMarkers'
export { default as ElementOutline } from './ElementOutline'
export { default as ContextOutline } from './ContextOutline'
export { captureMark, hostElementAt, type MarkContext } from './utils/pinCapture'
export { resolveMarkSource } from './utils/resolveMarkSource'
export { anchorRect, onCurrentSurface, resolveAnchor } from './utils/anchors'
export { useAnchorTick } from './hooks/useAnchors'
