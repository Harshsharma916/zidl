import { useEffect, useState } from 'react'
import { getViewContext } from '@/utils/viewContext'
import { observeDom } from '../utils/domObserver'

/**
 * The host page's current view context (base page, or the top-most open modal),
 * kept live as the host mounts, unmounts, hides, and shows dialogs.
 *
 * Host modals do not announce themselves, so this observes the DOM — see
 * `domObserver.ts` for the coalescing and why the overlay can't feed back in.
 */
export function useViewContext(win: Window): string {
  const [context, setContext] = useState(() => getViewContext(win.document))

  useEffect(() => {
    const doc = win.document
    const update = () => setContext((prev) => {
      const next = getViewContext(doc)
      return prev === next ? prev : next
    })
    const stop = observeDom(win, update)
    // The host may have opened a dialog between render and effect.
    update()
    return stop
  }, [win])

  return context
}
