import { useCallback, useEffect, useState } from "react";
import { occluderRects } from "../utils/occluders";

/** Class on the overlay container that hides the panel and drawers for a look underneath. */
export const PEEK_CLASS = "zidl-peeking";

/**
 * A look under the panel at a pin it covers. The panel and drawers are hidden,
 * not unmounted, so drafts and a running chat survive. It ends on Esc, on the
 * pointer moving back over where the panel was, on a second toggle, or when
 * `resetKey` (the selected task) changes.
 */
export function usePanelPeek(container: HTMLElement, resetKey: unknown) {
  // Left edge of the hidden chrome while peeking; null otherwise.
  const [edge, setEdge] = useState<number | null>(null);
  const peeking = edge !== null;

  const toggle = useCallback(() => {
    setEdge((current) => {
      if (current !== null) return null;
      const rects = occluderRects(container);
      return rects.length ? Math.min(...rects.map((r) => r.left)) : null;
    });
  }, [container]);

  useEffect(() => setEdge(null), [resetKey]);

  useEffect(() => {
    container.classList.toggle(PEEK_CLASS, peeking);
    return () => container.classList.remove(PEEK_CLASS);
  }, [container, peeking]);

  useEffect(() => {
    if (edge === null) return;
    const onMove = (e: PointerEvent) => {
      if (e.clientX >= edge) setEdge(null);
    };
    // Captured and stopped, so Esc only ends the peek and not the drawer under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setEdge(null);
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [edge]);

  return { peeking, toggle };
}
