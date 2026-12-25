import type { Pin } from "@common/session";

/** Marks Zidl chrome that sits over the host page: the panel, its rail, side drawers. */
export const OCCLUDER_ATTR = "data-zidl-occluder";

/** Where Zidl chrome currently covers the page. Empty boxes (unmounted, collapsed) are skipped. */
export function occluderRects(root: ParentNode): DOMRect[] {
  return Array.from(root.querySelectorAll(`[${OCCLUDER_ATTR}]`))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}

/** The point a pin marks, in viewport coordinates. */
export function pinPoint(pin: Pin, rect: DOMRect): { x: number; y: number } {
  return {
    x: rect.left + (pin.offsetXNorm ?? 0.5) * rect.width,
    y: rect.top + (pin.offsetYNorm ?? 0.5) * rect.height,
  };
}

/** The first box covering the point, if any. */
export function coveringRect(
  point: { x: number; y: number },
  rects: DOMRect[],
): DOMRect | null {
  return (
    rects.find(
      (r) =>
        point.x >= r.left &&
        point.x <= r.left + r.width &&
        point.y >= r.top &&
        point.y <= r.top + r.height,
    ) ?? null
  );
}

/** How much of the viewport's right side the docked chrome takes up. */
export function rightInset(rects: DOMRect[], viewportW: number): number {
  if (rects.length === 0) return 0;
  const left = Math.min(...rects.map((r) => r.left));
  return Math.max(0, viewportW - left);
}
