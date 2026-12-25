import type { Step } from "@common/session";

/**
 * Consecutive runs of steps from the same tab, numbered by first appearance.
 * A recording that hops between tabs reads as "Tab 1 … Tab 2 … Tab 1" rather
 * than one undifferentiated list.
 */
export function groupByTab(steps: Step[]): { tab: number; steps: Step[] }[] {
  const numbers = new Map<string, number>();
  const groups: { tab: number; steps: Step[] }[] = [];
  for (const step of steps) {
    if (!numbers.has(step.tabId)) numbers.set(step.tabId, numbers.size + 1);
    const tab = numbers.get(step.tabId)!;
    const last = groups[groups.length - 1];
    if (last && last.tab === tab) last.steps.push(step);
    else groups.push({ tab, steps: [step] });
  }
  return groups;
}

// Capture keeps running after an attach — the same bug stays selected and the
// strip stays on screen — so a second attach must add to what is already on
// the bug, not replace it: replacing would silently destroy the first take,
// and takeSteps() already cleared the buffer, so there is no way back.
// Duplicate ids happen legitimately (the recorder reuses a still-pending
// input's id when it replaces it), so dedupe by id, preferring the freshly
// taken copy since it carries the later value, then keep the timeline in
// chronological order.
export function mergeSteps(existing: Step[], added: Step[]): Step[] {
  const byId = new Map<string, Step>();
  for (const s of existing) byId.set(s.id, s);
  for (const s of added) byId.set(s.id, s);
  return [...byId.values()].sort((a, b) => a.t - b.t);
}
