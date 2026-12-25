import { useEffect, useReducer, useRef } from "react";

/**
 * How many frames to keep re-measuring for. Roughly a second at 60fps, and
 * proportionally longer on a slower device — which is the right way round, since
 * that is also where layout takes longer to settle.
 */
export const SETTLE_FRAMES = 60;

/**
 * Re-render every frame for a short window after `key` changes, stopping as soon
 * as `resolved` turns true.
 *
 * The marker layer re-measures on scroll, resize, and host DOM mutation, which
 * covers an element arriving or moving. It does not cover an element that is
 * already in the DOM and merely not measurable yet: a modal mid-open, a tab
 * panel mid-layout, an image still reserving its box. Those settle without
 * mutating anything and without scrolling, so a pin selected in that moment
 * would stay missing until something unrelated happened to the page.
 *
 * Bounded on both ends deliberately. It stops on the first frame the anchor
 * lands, so the normal case costs a frame or two; and it stops at the budget
 * either way, so a pin whose element genuinely is not there costs a second of
 * frames rather than a loop that runs for as long as the task stays selected.
 */
export function useAnchorSettle(key: string | null, resolved: boolean): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  // Read through a ref: the loop is started once per key, and needs the value
  // from the frame it is on, not the one captured when it started.
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;

  useEffect(() => {
    if (!key || resolvedRef.current) return;
    let frame = 0;
    let remaining = SETTLE_FRAMES;
    const step = () => {
      if (resolvedRef.current || remaining-- <= 0) return;
      tick();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key]);
}
