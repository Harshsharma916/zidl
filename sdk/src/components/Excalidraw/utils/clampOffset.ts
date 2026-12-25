// Viewport clamping for the draggable Excalidraw chrome. Both the tool
// toolbar and the shape-properties panel are moved by writing a translate,
// and both have to stay on screen, so the geometry lives here rather than in
// either module.

export interface Offset {
  x: number
  y: number
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

// Pure: clamp a desired translate so the toolbar — whose zero-transform box is
// `baseRect` — stays within the viewport by `margin` px on every side. When the
// toolbar is larger than the free space on an axis, pin it to the near edge.
export function clampOffset(
  baseRect: Rect,
  desired: Offset,
  viewport: { width: number; height: number },
  margin: number,
): Offset {
  const axis = (d: number, base: number, size: number, vp: number): number => {
    const min = margin - base
    const max = vp - margin - size - base
    if (min > max) return min
    return Math.min(Math.max(d, min), max)
  }
  return {
    x: axis(desired.x, baseRect.left, baseRect.width, viewport.width),
    y: axis(desired.y, baseRect.top, baseRect.height, viewport.height),
  }
}
