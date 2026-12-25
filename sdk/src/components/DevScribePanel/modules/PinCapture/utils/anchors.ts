import type { Pin } from "@common/session";

// Resolving a pin to the live host element it was captured on, for the marker
// layer — which needs the box every frame.

// A stored path can be rooted in an id that did not outlive the component it was
// captured on. antd's tabs mint `rc-tabs-<counter>-panel-<key>` from a
// module-global that advances on every mount, so a pin placed inside a tabbed
// modal points at nothing the next time that modal is opened — and, because the
// counter also depends on how many tabs mounted before it, sometimes on the next
// reload alone. `buildCssSelector` no longer records these, but every pin
// captured before that does.
// The separator is captured rather than assumed: rc-tabs writes
// `rc-tabs-1-panel-1`, rc-select writes `rc_select_2`, off the same kind of
// counter. A rewrite that hardcodes one of the two produces a selector matching
// nothing, which is indistinguishable from the pin being gone.
const COUNTER_ID_IN_PATH = /#(rc[-_][a-z]+(?:[-_][a-z]+)*)([-_])\d+((?:[-_][\w-]+)?)/g;

/**
 * The same path with per-mount counters replaced by a match on the parts around
 * them, or null when it holds none. Nothing else is relaxed: the component
 * prefix, the author's own key, and the whole descendant chain still have to
 * match.
 */
function withoutMountCounters(selector: string): string | null {
  let loosened = false;
  const out = selector.replace(
    COUNTER_ID_IN_PATH,
    (_match, prefix: string, sep: string, rest: string) => {
      loosened = true;
      return rest
        ? `[id^="${prefix}${sep}"][id$="${rest}"]`
        : `[id^="${prefix}${sep}"]`;
    },
  );
  return loosened ? out : null;
}

const isRendered = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/**
 * The one element a selector names, or null when that is genuinely undecidable.
 *
 * A path is built to be unambiguous against the DOM as it stood when the pin was
 * placed, and the page it has to resolve against later is a different one. Modal
 * libraries keep a closed dialog mounted, so a session that has opened several
 * accumulates hidden copies of the same component; `querySelector` hands back the
 * first in document order, which is as likely to be a leftover as the live one. A
 * leftover measures 0×0, the pin reads as unplaceable, and it vanishes — until a
 * hard reload empties the pile and the first match is the real one again.
 *
 * Between several candidates the rendered one is the only one the developer can
 * be looking at, so that is the tiebreak. Two on screen at once is a real
 * ambiguity and resolves to nothing, per this module's no-wrong-pin rule.
 */
function resolveOne(selector: string): Element | null {
  const matches = document.querySelectorAll(selector);
  // The common path: one match, returned whether or not it is rendered — an
  // undrawn pin is anchorRect's call to make, not this one's.
  if (matches.length <= 1) return matches[0] ?? null;
  const rendered = Array.from(matches).filter(isRendered);
  return rendered.length === 1 ? rendered[0] : null;
}

// The pin's `cssPath` is the anchoring selector; `locator` is Playwright syntax
// for every strategy but `css`, so querySelector throws on it. Pins captured
// before cssPath existed still carry a usable locator when its method was `css`,
// so both are tried — the throw is caught either way.
export function resolveAnchor(p: Pin): Element | null {
  for (const selector of [p.cssPath, p.locator]) {
    if (!selector) continue;
    try {
      const el = resolveOne(selector);
      if (el) return el;
      const loosened = withoutMountCounters(selector);
      if (loosened) {
        const shaped = resolveOne(loosened);
        if (shaped) return shaped;
      }
    } catch {
      /* not a CSS selector — try the next candidate */
    }
  }
  return null;
}

/**
 * The live viewport box of the element a pin is anchored to, or null when the
 * pin cannot be placed — no offsets recorded, no element matching its selector,
 * or an element collapsed to an empty box.
 *
 * getBoundingClientRect is viewport-relative and always current, so a pin placed
 * at its recorded in-element offset stays glued to the same spot through window
 * scroll, nested-container scroll, and reflow.
 *
 * A pin with no resolvable element is deliberately NOT drawn at a guessed
 * position: the guess lands on whatever now occupies that spot, which reads as a
 * task against the wrong component.
 */
export function anchorRect(p: Pin): DOMRect | null {
  if (p.offsetXNorm == null || p.offsetYNorm == null) return null;
  const el = resolveAnchor(p);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

/** Whether a task's (or comment's) pin belongs to the surface on screen. */
export function onCurrentSurface(
  t: { route: string; pin?: Pin },
  route: string,
  viewContext: string,
): boolean {
  return (
    Boolean(t.pin) &&
    t.route === route &&
    (t.pin!.viewContext ?? "") === viewContext
  );
}
