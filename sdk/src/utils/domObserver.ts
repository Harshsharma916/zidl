// One rAF-coalesced MutationObserver over the host document, shared by everything
// that has to notice the host page changing: the view-context hook and the step
// recorder. A chatty host page then costs at most one recompute per frame per
// consumer.
//
// The overlay lives in a shadow root, which an outer observer does not traverse,
// so Zidl's own re-renders can never feed back in.

/** The signals a modal opening or closing shows up as. */
export const VIEW_ATTRIBUTE_FILTER = [
  'open',
  'role',
  'aria-modal',
  'aria-hidden',
  'aria-label',
  'aria-labelledby',
  'hidden',
  'style',
  'class',
]

export function observeDom(
  win: Window,
  onChange: () => void,
  attributeFilter: string[] = VIEW_ATTRIBUTE_FILTER,
): () => void {
  const doc = win.document
  let frame = 0

  const run = () => {
    frame = 0
    onChange()
  }
  const schedule = () => {
    if (frame) return
    frame = win.requestAnimationFrame ? win.requestAnimationFrame(run) : win.setTimeout(run, 0)
  }

  const observer = new MutationObserver(schedule)
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter,
  })

  return () => {
    observer.disconnect()
    if (frame && win.cancelAnimationFrame) win.cancelAnimationFrame(frame)
    frame = 0
  }
}
