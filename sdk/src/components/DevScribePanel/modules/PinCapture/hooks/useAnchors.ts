import { useEffect, useReducer, useRef } from "react";

// Subscribe to every way an anchored element can move, arrive, or leave, and run
// `onChange` when one happens.
//
// Scroll events don't bubble, but a capture-phase listener on the window still
// sees them fire on nested scroll containers, so this catches the window OR an
// inner container scrolling (and reflow via resize).
//
// The host DOM is watched because on reload the overlay mounts *first*:
// embed.js is a classic script, so it runs ahead of the host's deferred module
// script, and the task list resolves from IndexedDB before the host has painted.
// The first measurement finds nothing to anchor to, and without this every pin
// would stay hidden until an unrelated scroll or resize happened to re-render
// it. Updates are coalesced into one animation frame, so a chatty host costs at
// most one recompute per frame — the same approach `useViewContext` takes
// against the same DOM.
function useAnchorEvents(onChange: () => void) {
  // Callers pass a fresh closure every render; the ref keeps the listeners and
  // the observer registered exactly once for the component's lifetime.
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    const fire = () => latest.current();
    window.addEventListener("scroll", fire, { capture: true, passive: true });
    window.addEventListener("resize", fire, { passive: true });

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        fire();
      });
    };
    // childList only: an element appearing or being torn down is what a
    // measurement can miss. Movement that mutates nothing already arrives as a
    // scroll or resize.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.removeEventListener("scroll", fire, { capture: true });
      window.removeEventListener("resize", fire);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
}

/** Re-render on every anchor event, for callers that re-measure each time. */
export function useAnchorTick() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useAnchorEvents(tick);
}
