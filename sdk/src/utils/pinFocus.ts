/**
 * Which pin to highlight after a jump.
 *
 * "Jump to pin" navigates the host page, which is a full document load — the
 * panel is torn down and rebuilt, so the intent cannot be held in React state.
 * sessionStorage carries it across.
 *
 * Read once and cleared immediately: the highlight belongs to the navigation
 * that asked for it. Left in place it would fire again on the next unrelated
 * reload of that tab, drawing attention to a pin nobody just asked about.
 */
const KEY = 'zidl.focusPin'

export function rememberFocusedPin(taskId: string, win: Window = window): void {
  try {
    win.sessionStorage.setItem(KEY, taskId)
  } catch {
    /* ignore blocked storage — the jump still works, just without the highlight */
  }
}

/** The pin to highlight, consumed in the same call. */
export function takeFocusedPin(win: Window = window): string | null {
  try {
    const id = win.sessionStorage.getItem(KEY)
    if (id) win.sessionStorage.removeItem(KEY)
    return id
  } catch {
    return null
  }
}
