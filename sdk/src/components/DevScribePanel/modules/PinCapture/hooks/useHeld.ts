import { useEffect, useState } from "react";

/**
 * True once `on` has stayed true for `ms`, restarting whenever `key` changes.
 * Keeps a hint from flashing while a reveal scroll is still moving the pin.
 */
export function useHeld(on: boolean, key: unknown, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    setHeld(false);
    if (!on) return;
    const timer = setTimeout(() => setHeld(true), ms);
    return () => clearTimeout(timer);
  }, [on, key, ms]);
  return on && held;
}
