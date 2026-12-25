import { useEffect, useRef, useState } from "react";

/**
 * Where the tucked launcher sits.
 *
 * `parking` is the moment right after the × — the sliver is still on screen, so
 * the click has a visible result and the reader learns which edge it went to.
 * `gone` is fully off. `revealed` is slid back in by the hot corner.
 */
export type LauncherPhase = "parking" | "gone" | "revealed";

/** How long the sliver stays on screen after the × before sliding fully off. */
export const PARK_MS = 2000;
/** How long the pointer must rest in the corner to count as asking for it. */
export const DWELL_MS = 1200;
/** Grace after the pointer leaves, so a clipped corner does not snatch it away. */
export const LEAVE_GRACE_MS = 400;
/** How long the × explains the hot corner before the hint fades. */
export const TUCK_HINT_MS = 5000;
/** The hot corner at the viewport's bottom-right: a narrow strip hugging the
 *  right edge, so passing near the corner does not pop it out. */
export const CORNER_W = 32;
export const CORNER_H = 120;
/**
 * The region that KEEPS it revealed — deliberately larger than the corner that
 * triggered it. Without that hysteresis the button would flicker away while the
 * pointer travels the few dozen pixels toward it.
 */
export const KEEP_W = 260;
export const KEEP_H = 160;

/** Is the pointer inside a w×h box anchored at the bottom-right corner? */
function inCorner(e: MouseEvent, w: number, h: number): boolean {
  return (
    e.clientX >= window.innerWidth - w && e.clientY >= window.innerHeight - h
  );
}

/**
 * A hot corner needs a pointer that can hover without committing. Touch has no
 * such thing, so there the launcher stops at the sliver — otherwise a tap-only
 * reader who dismisses it has no way left to bring it back.
 */
function canHover(): boolean {
  // Asked as "(hover: none)" rather than "(hover: hover)" so that a browser
  // which cannot answer falls through to the desktop behaviour, which is the
  // common case — only an explicit "no hover" opts into the tappable sliver.
  return typeof window.matchMedia === "function"
    ? !window.matchMedia("(hover: none)").matches
    : true;
}

export interface LauncherReveal {
  phase: LauncherPhase;
  /** Whether the hot corner is available, i.e. whether this pointer hovers. */
  hotCorner: boolean;
  /**
   * Whether the slide transition should be live yet.
   *
   * False until the phase actually changes. The shadow root's stylesheet is
   * injected asynchronously, so on a reload that comes back already hidden the
   * transform and the transition would land in the same style recalculation and
   * animate the button out from its resting spot — a flash of the very thing
   * the reader dismissed. Keying on a real phase change means the first paint
   * simply snaps to wherever it belongs, and every move after that slides.
   */
  animated: boolean;
}

export function useLauncherReveal(tucked: boolean): LauncherReveal {
  // Read once: a device does not grow a mouse mid-session.
  const [hotCorner] = useState(canHover);
  const [phase, setPhase] = useState<LauncherPhase>(() =>
    hotCorner ? "gone" : "parking",
  );
  // Tucking is an event, not a state: only the transition earns the sliver, so
  // a reload that comes back already tucked skips straight to `gone`.
  const wasTucked = useRef(tucked);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [animated, setAnimated] = useState(false);
  const [paintedPhase, setPaintedPhase] = useState(phase);
  // Adjusted during render, not in an effect: the transition has to be in the
  // SAME commit as the transform it animates, or the first move snaps.
  if (paintedPhase !== phase) {
    setPaintedPhase(phase);
    setAnimated(true);
  }

  useEffect(() => {
    const justTucked = tucked && !wasTucked.current;
    wasTucked.current = tucked;
    if (!justTucked) return;

    setPhase("parking");
    if (!hotCorner) return; // stays a tappable sliver; see canHover
    const t = setTimeout(() => setPhase("gone"), PARK_MS);
    return () => clearTimeout(t);
  }, [tucked, hotCorner]);

  useEffect(() => {
    // Nothing to watch for while the sliver is still on screen — it is already
    // reachable, and it is about to become `gone` on its own.
    if (!tucked || phase === "parking") return;
    const revealed = phase === "revealed";

    const clear = () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    };

    const onMove = (e: MouseEvent) => {
      const inside = revealed
        ? inCorner(e, KEEP_W, KEEP_H)
        : inCorner(e, CORNER_W, CORNER_H);
      // Revealed counts the pointer OUT; hidden counts it IN.
      if (inside === revealed) {
        clear();
        return;
      }
      if (timer.current) return; // already counting down
      timer.current = setTimeout(
        () => {
          timer.current = undefined;
          setPhase(revealed ? "gone" : "revealed");
        },
        revealed ? LEAVE_GRACE_MS : DWELL_MS,
      );
    };

    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      clear();
    };
  }, [tucked, phase]);

  return { phase, animated, hotCorner };
}
