import { useEffect, useState } from "react";
import { takeFocusedPin } from "@/utils/pinFocus";

/** How long the jumped-to pin stays emphasised before rejoining the others. */
export const FOCUS_MS = 4000;

/**
 * The pin a jump asked us to highlight, for a few seconds after arrival.
 *
 * Read once on mount and cleared from storage immediately, so the emphasis
 * belongs to the navigation that requested it and not to every later reload of
 * the tab. It then fades on a timer rather than persisting: the point is to
 * answer "which one of these is the one I clicked", which stops being a
 * question the moment you have seen it — and a permanently louder pin would
 * just become a second, misleading severity signal.
 */
export function useFocusedPin(): string | null {
  const [focused, setFocused] = useState<string | null>(null);

  useEffect(() => {
    const id = takeFocusedPin();
    if (!id) return;
    setFocused(id);
    const timer = setTimeout(() => setFocused(null), FOCUS_MS);
    return () => clearTimeout(timer);
  }, []);

  return focused;
}
