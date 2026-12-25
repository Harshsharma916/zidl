import { useEffect, useState } from "react";

const SLOT_CLASS = "zidl-recorder-slot";
const DIVIDER_CLASS = "zidl-divider zidl-divider--rec";

/**
 * A cell injected at the end of Excalidraw's tools grid for the recorder strip
 * to portal into, so the strip rides in the toolbar rather than beside it —
 * dragging, docking and the grid's `order` then apply to it for free. Null when
 * no toolbar is on screen, which leaves the strip free-standing.
 *
 * Excalidraw re-renders the toolbar, so the observer re-injects the cell and
 * hands React the new one to portal into.
 */
export function useToolbarSlot(shadowRoot: ShadowRoot): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const doc = shadowRoot.ownerDocument;
    let injected: HTMLElement[] = [];

    const sync = () => {
      const island = shadowRoot.querySelector(".App-toolbar");
      const grid =
        (island?.querySelector(".Stack_horizontal") as HTMLElement | null) ??
        (island as HTMLElement | null);
      if (!grid) {
        injected = [];
        setSlot(null);
        return;
      }
      let el = grid.querySelector(`.${SLOT_CLASS}`) as HTMLElement | null;
      if (!el) {
        const divider = doc.createElement("div");
        divider.className = DIVIDER_CLASS;
        el = doc.createElement("div");
        el.className = SLOT_CLASS;
        grid.append(divider, el);
        injected = [divider, el];
      }
      setSlot((prev) => (prev === el ? prev : el));
    };

    // Injecting is idempotent, so the mutations this makes settle on the next
    // callback rather than looping.
    const observer = new MutationObserver(sync);
    observer.observe(shadowRoot, { childList: true, subtree: true });
    sync();

    return () => {
      observer.disconnect();
      for (const el of injected) el.remove();
      setSlot(null);
    };
  }, [shadowRoot]);

  return slot;
}
