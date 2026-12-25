import { useEffect, useRef } from "react";

// Measured off top/left plus the box's own size rather than `bottom`/`right`, so
// a partially-stubbed rect reads the same as a real one. `inset` is the strip on
// the right that Zidl's own panel covers; `point` is the spot the pin marks.
function isInView(el: Element, inset: number, point?: { x: number; y: number }): boolean {
  const r = el.getBoundingClientRect();
  const onScreen =
    r.top >= 0 &&
    r.left >= 0 &&
    r.top + r.height <= window.innerHeight &&
    r.left + r.width <= window.innerWidth;
  if (!onScreen) return false;
  if (inset <= 0) return true;
  const x = point?.x ?? r.left + r.width / 2;
  return x < window.innerWidth - inset;
}

const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Bring the element a newly selected pin is anchored to onto the screen.
 *
 * The marker layer places a pin at a viewport position whether or not that
 * position is on screen, so selecting a task pinned below the fold renders a
 * perfectly correct marker that nobody can see — indistinguishable, from the
 * panel, from a pin that failed to render at all.
 *
 * Fires once per selection. `el` is null until the anchor resolves, so a pin
 * that needs the settle window to land is still revealed, on the frame it
 * arrives. An element already in view is left alone: scrolling the host page
 * when nothing was hidden is motion the developer did not ask for. "In view"
 * leaves out the strip Zidl's panel covers, since a pin under it is just as hidden.
 */
export function useRevealPin(
  key: string | null,
  el: Element | null,
  opts: {
    /** Width of the right-hand strip the panel covers, read at reveal time. */
    inset?: () => number;
    /** The marked spot, when the element is wider than the part that matters. */
    point?: () => { x: number; y: number } | null;
  } = {},
): void {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const revealedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!key) {
      revealedFor.current = null;
      return;
    }
    if (revealedFor.current === key || !el) return;
    revealedFor.current = key;
    const inset = optsRef.current.inset?.() ?? 0;
    if (isInView(el, inset, optsRef.current.point?.() ?? undefined)) return;
    // A right margin as wide as the panel makes "center" mean the centre of
    // the uncovered part. Only read during the call, so it is put straight back.
    const target = el as HTMLElement;
    const prev = target.style?.scrollMarginRight ?? "";
    if (inset > 0 && target.style) target.style.scrollMarginRight = `${inset}px`;
    try {
      el.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    } finally {
      if (inset > 0 && target.style) target.style.scrollMarginRight = prev;
    }
  }, [key, el]);
}
