import type { Task } from "@common/session";

/**
 * Where "jump to pin" should navigate, and how confident we are about it.
 *
 * A route key keeps only param NAMES (see getRoute) — `/orders?tab,id` — so it
 * identifies the screen but never the record. Three sources can supply the
 * missing values, in descending order of truth:
 *
 *   1. `pin.pinnedUrl`  the href captured when the pin was placed. Exact.
 *   2. a recorded step  its `url` is a real href; the last one ON THIS ROUTE is
 *                       where the tester was when they pinned. Exact.
 *   3. the pathname     right screen, default params. Everything before
 *                       pinnedUrl existed lands here.
 *
 * The precision is returned rather than hidden because the button says so: a
 * "jump" that promises a spot and silently opens the wrong record is worse than
 * one that admits it can only reach the page.
 */
export type JumpPrecision = "exact" | "route";

export interface JumpTarget {
  url: string;
  precision: JumpPrecision;
}

/** The pathname half of a route key — the part that is a real path. */
export function routePathname(route: string): string {
  const q = route.indexOf("?");
  return q === -1 ? route : route.slice(0, q);
}

/** Whether two hrefs address the same screen, ignoring query values. */
function samePathname(href: string, route: string): boolean {
  try {
    return new URL(href, window.location.origin).pathname === routePathname(route);
  } catch {
    return false;
  }
}

export function resolveJumpTarget(task: Task): JumpTarget | null {
  if (!task.pin) return null;

  if (task.pin.pinnedUrl) return { url: task.pin.pinnedUrl, precision: "exact" };

  // Steps are chronological, so the LAST one on this route is the closest to
  // the moment the pin was placed — an earlier visit may carry a different id.
  const fromSteps = [...(task.steps ?? [])]
    .reverse()
    .find((s) => s.url && samePathname(s.url, task.route));
  if (fromSteps?.url) return { url: fromSteps.url, precision: "exact" };

  return { url: routePathname(task.route), precision: "route" };
}
