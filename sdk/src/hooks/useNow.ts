import { useEffect, useState } from "react";

/**
 * A clock that re-renders its owner on a fixed cadence.
 *
 * One interval per list rather than one per row: a board can hold hundreds of
 * tasks, and every one of them owning a timer to redraw the same minute is the
 * kind of thing that shows up in a host page's profiler as our fault.
 */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
