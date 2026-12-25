export function getRoute(win: Window): string {
  const { pathname, search } = win.location
  if (!search || search === '?') return pathname
  const keys = [...new Set([...new URLSearchParams(search).keys()])]
  return keys.length ? `${pathname}?${keys.join(',')}` : pathname
}

interface RouteWatchState {
  callbacks: Set<(route: string) => void>
  origPush: History['pushState']
  origReplace: History['replaceState']
  onPopstate: () => void
}

// Two independent callers (useHostRoute and the recorder) both watch the
// route, so the pushState/replaceState monkey-patch has to be idempotent and
// reference-counted: patch once on the first subscriber, and restore the true
// original only once the last one unsubscribes. Restoring per-subscriber
// (each caller saving and putting back "the original it saw") breaks the
// moment two subscriptions overlap and unsubscribe in registration order —
// wrapper A wraps native, wrapper B wraps A; A's cleanup restores native
// (discarding B), then B's cleanup restores A — leaving pushState permanently
// wrapped and calling into a caller that already unsubscribed.
const watchers = new WeakMap<Window, RouteWatchState>()

export function watchRoute(win: Window, cb: (route: string) => void): () => void {
  let state = watchers.get(win)
  if (!state) {
    const origPush = win.history.pushState
    const origReplace = win.history.replaceState
    const callbacks = new Set<(route: string) => void>()
    const onPopstate = () => {
      const route = getRoute(win)
      for (const c of callbacks) c(route)
    }
    win.history.pushState = function (this: History, ...args: Parameters<History['pushState']>) {
      origPush.apply(this, args)
      onPopstate()
    }
    win.history.replaceState = function (
      this: History,
      ...args: Parameters<History['replaceState']>
    ) {
      origReplace.apply(this, args)
      onPopstate()
    }
    win.addEventListener('popstate', onPopstate)
    state = { callbacks, origPush, origReplace, onPopstate }
    watchers.set(win, state)
  }
  state.callbacks.add(cb)

  return () => {
    const current = watchers.get(win)
    if (!current || !current.callbacks.has(cb)) return
    current.callbacks.delete(cb)
    if (current.callbacks.size === 0) {
      win.history.pushState = current.origPush
      win.history.replaceState = current.origReplace
      win.removeEventListener('popstate', current.onPopstate)
      watchers.delete(win)
    }
  }
}
