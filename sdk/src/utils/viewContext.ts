// A "view context" identifies which surface of the host page is currently on
// screen: the base page, or a modal/dialog layered over it.
//
// Route alone is not enough to scope marks. Opening a modal does not change the
// URL, so pins and drawings captured on the page underneath would otherwise keep
// rendering on top of the modal (and vice-versa). Every mark records the view
// context it was captured in, and only renders while that context is current.
//
// The key must be STABLE across close/reopen of the same modal — that's what
// lets a pin captured inside a dialog reappear when that dialog is reopened — so
// it is derived from identity-ish attributes (test id, id, accessible name,
// heading), never from anything generated per-open.

/** The context key for "no modal open" — the base page. */
export const BASE_VIEW_CONTEXT = ''

// Covers native dialogs plus the ARIA conventions every major React modal
// library emits (antd, MUI, Radix, Headless UI, Chakra, react-modal).
const DIALOG_SELECTOR =
  'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]'

// Class names that carry no stable identity (CSS modules, styled-components,
// emotion, atomic utilities). Same heuristic as the locator builder.
const GENERATED_CLASS = /^(css-|sc-[a-z]|_)/

function collapse(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, 60)
}

// Hidden-but-present is the normal "closed" state for most modal libraries, so
// this check is what makes a closed dialog stop defining the context. Walks
// ancestors because libraries often toggle a display:none wrapper rather than
// the dialog node itself.
function isVisible(el: Element): boolean {
  if (!el.isConnected) return false
  const doc = el.ownerDocument
  const win = doc?.defaultView
  let cur: Element | null = el
  while (cur && cur !== doc?.documentElement) {
    if (cur.getAttribute('aria-hidden') === 'true') return false
    if ((cur as HTMLElement).hidden) return false
    if (win) {
      const style = win.getComputedStyle(cur)
      // Deliberately NOT checking opacity: modals commonly animate in from
      // opacity 0, and a transition fires no mutation to re-trigger this.
      if (style.display === 'none' || style.visibility === 'hidden') return false
    }
    cur = cur.parentElement
  }
  return true
}

function stableClass(el: Element): string | null {
  const raw = typeof el.className === 'string' ? el.className : ''
  const found = raw
    .trim()
    .split(/\s+/)
    .find((c) => c && !GENERATED_CLASS.test(c) && c.length > 3)
  return found ?? null
}

// Prefers the most identity-bearing attribute available, so the same modal
// yields the same key every time it opens.
function signature(el: Element): string {
  const testId =
    el.getAttribute('data-testid') ??
    el.getAttribute('data-test-id') ??
    el.getAttribute('data-test')
  if (testId) return `testid:${collapse(testId)}`

  if (el.id) return `id:${collapse(el.id)}`

  const label = el.getAttribute('aria-label')
  if (label?.trim()) return `label:${collapse(label)}`

  const labelledBy = el.getAttribute('aria-labelledby')
  if (labelledBy) {
    const target = el.ownerDocument?.getElementById(labelledBy.split(/\s+/)[0])
    const text = target?.textContent
    if (text?.trim()) return `label:${collapse(text)}`
  }

  const heading = el.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]')
  if (heading?.textContent?.trim()) return `heading:${collapse(heading.textContent)}`

  const cls = stableClass(el)
  if (cls) return `class:${cls}`

  return `tag:${el.tagName.toLowerCase()}`
}

/**
 * The key for the surface currently on screen: a signature of the top-most open
 * dialog, or {@link BASE_VIEW_CONTEXT} when none is open.
 */
export function getViewContext(doc: Document): string {
  let matches: Element[]
  try {
    matches = Array.from(doc.querySelectorAll(DIALOG_SELECTOR))
  } catch {
    return BASE_VIEW_CONTEXT
  }

  // Document order approximates stacking order: modal libraries portal each new
  // dialog to the end of <body>, so the last match is the top-most one.
  for (let i = matches.length - 1; i >= 0; i--) {
    const el = matches[i]
    // Zidl's own UI must never define the host page's context. It lives in a
    // shadow root (invisible to this query), but guard anyway.
    if (el.closest('#zidl-root')) continue
    if (!isVisible(el)) continue
    return signature(el)
  }
  return BASE_VIEW_CONTEXT
}
