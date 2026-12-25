import type { TaskStatus } from "@common/session";

/**
 * How long a task has been waiting, and how loudly to say so.
 *
 * The chip answers one question — has anyone dealt with this? — so it measures
 * from `createdAt` and never from the last edit: editing a task is not the same
 * as resolving one, and a clock that reset on every touch would reward fiddling
 * with it.
 */
export type AgeTone = "green" | "gold" | "red" | "default";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Yellow at a day old, red at three. */
export const AGING_AFTER = 24 * HOUR;
export const STALE_AFTER = 72 * HOUR;

/**
 * Elapsed time as `hh:mm`, counting up without ever changing units — a
 * four-day-old task reads `96:02` rather than `4d`. Hours are the reader's own
 * unit here ("it's been sitting two days") and switching to days mid-life costs
 * the minutes and makes two cards hard to compare at a glance.
 *
 * Clamped at zero: a corrected host clock, or a board row written by a machine
 * running ahead, puts `reportedAt` in the future, and counting down from there
 * would render a negative age.
 */
export function formatAge(reportedAt: number, now: number = Date.now()): string {
  const elapsed = Math.max(0, now - reportedAt);
  const minutes = Math.floor(elapsed / MINUTE);
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/**
 * The colour that goes with that number. A fixed task is not waiting on anyone,
 * so it keeps its elapsed time and drops the alarm.
 */
export function ageTone(
  reportedAt: number,
  status: TaskStatus,
  now: number = Date.now(),
): AgeTone {
  if (status === "fixed") return "default";
  const elapsed = Math.max(0, now - reportedAt);
  if (elapsed >= STALE_AFTER) return "red";
  if (elapsed >= AGING_AFTER) return "gold";
  return "green";
}
