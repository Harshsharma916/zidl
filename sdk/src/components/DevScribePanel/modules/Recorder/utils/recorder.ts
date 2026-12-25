import type { Step } from '@common/session'
import { getViewContext } from '@/utils/viewContext'
import { getRoute, watchRoute } from '@/utils/hostRoute'
import { getTabId } from './tabId'
import { observeDom } from '@/utils/domObserver'
import { inputStep, navigateStep, stepFromEvent, viewStep, type StepContext } from './capture'

// Listener wiring and coalescing only — every "is this worth recording, and what
// is it called" decision lives in capture.ts.
//
// Capture runs from the moment the SDK activates, not when a bug is selected:
// you do not know a bug exists until you hit it, so a recorder you must remember
// to arm is one that misses every first occurrence.

/** Same debounce useDrawLayer uses, so a burst of typing costs one write. */
export const FLUSH_MS = 300

export interface RecorderHandle {
  pause(): void
  resume(): void
  isPaused(): boolean
  /** Flush what's queued, then detach every listener. */
  stop(): void
}

export function startRecorder(win: Window, sink: (steps: Step[]) => void): RecorderHandle {
  const doc = win.document
  const tabId = getTabId(win)
  let paused = false
  let queue: Step[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  // The input step still being typed into, keyed by the element it belongs to.
  let pending: { el: Element; step: Step } | null = null
  let lastContext = getViewContext(doc)

  const context = (): StepContext => ({
    tabId,
    url: win.location.href,
    route: getRoute(win),
    viewContext: getViewContext(doc),
  })

  const flush = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    // The pending input is part of this batch: it is a real step, just one still
    // open to replacement.
    const batch = queue
    queue = []
    if (!batch.length) return
    try {
      sink(batch)
    } catch (e) {
      // Storage can be blocked or full. Degrade to memory-only rather than
      // throwing into the host page.
      console.error('[zidl] step flush failed', e)
    }
  }

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, FLUSH_MS)
  }

  const push = (step: Step) => {
    queue.push(step)
    schedule()
  }

  // Typing produces one `input` event per keystroke; they collapse into a single
  // step whose value is the final text. The pending step is replaced in place
  // (it may already be sitting in the queue), and is closed out by a step for a
  // different element, a blur, or a navigation.
  const closePending = () => {
    pending = null
  }

  const onEvent = (e: Event) => {
    if (paused) return
    // Cheap pre-filter, ahead of context() (getRoute + getViewContext — a
    // document-wide querySelectorAll and, with a dialog open, a
    // getComputedStyle ancestor walk): bail on anything stepFromEvent would
    // reject anyway, before paying for it. stepFromEvent remains the single
    // source of truth for what counts as worth recording — this only skips
    // work for events it would have discarded regardless.
    const el = e.target as Element | null
    if (!el || typeof el.closest !== 'function') return
    if (el.closest('#zidl-root')) return
    if (e.type === 'keydown') {
      const key = (e as KeyboardEvent).key
      if (key !== 'Enter' && key !== 'Escape') return
    }
    try {
      // Continuing to type into the same pending element: the element and the
      // page have not changed, so rebuild only the value/label and carry the
      // already-verified target (locator, cssPath, route, viewContext)
      // forward rather than redoing buildLocator/buildCssSelector on every
      // keystroke.
      if (e.type === 'input' && pending && pending.el === el) {
        const fresh = inputStep(el, {
          tabId,
          url: win.location.href,
          route: pending.step.route,
          viewContext: pending.step.viewContext,
        })
        const replaced: Step = {
          ...fresh,
          id: pending.step.id,
          t: pending.step.t,
          locator: pending.step.locator,
          locatorMethod: pending.step.locatorMethod,
          cssPath: pending.step.cssPath,
        }
        const at = queue.indexOf(pending.step)
        if (at === -1) queue.push(replaced)
        else queue[at] = replaced
        pending = { el, step: replaced }
        schedule()
        return
      }
      const step = stepFromEvent(e, context())
      if (!step) return
      if (step.kind === 'input') {
        // Replace the open step in place, keeping its id — whether it is still
        // in the queue or already flushed, the store's bulkPut then overwrites
        // that one row rather than adding a second.
        closePending()
        push(step)
        pending = { el, step }
        return
      }
      closePending()
      push(step)
    } catch (err) {
      // A capture rule must never break the host's own handlers.
      console.error('[zidl] step capture failed', err)
    }
  }

  const onBlur = (e: Event) => {
    // Only the pending element's own blur closes it. An unrelated focusout
    // elsewhere in the document (a tooltip, a combobox, a focus trap) must not
    // end the coalescing window for a field the user is still typing into.
    if (!paused && pending && e.target === pending.el) closePending()
  }

  const onRoute = () => {
    if (paused) return
    closePending()
    push(navigateStep(context()))
  }

  const onDom = () => {
    if (paused) return
    const next = getViewContext(doc)
    if (next === lastContext) return
    const prev = lastContext
    lastContext = next
    closePending()
    push(viewStep(prev, { ...context(), viewContext: next }))
  }

  // Capture phase: a host handler that calls stopPropagation must not blind the
  // recorder.
  const opts = { capture: true } as const
  win.addEventListener('click', onEvent, opts)
  win.addEventListener('input', onEvent, opts)
  win.addEventListener('change', onEvent, opts)
  win.addEventListener('keydown', onEvent, opts)
  win.addEventListener('focusout', onBlur, opts)
  const unwatchRoute = watchRoute(win, onRoute)
  const unobserve = observeDom(win, onDom)

  return {
    pause() {
      paused = true
      closePending()
      flush()
    },
    resume() {
      paused = false
    },
    isPaused() {
      return paused
    },
    stop() {
      closePending()
      flush()
      win.removeEventListener('click', onEvent, opts)
      win.removeEventListener('input', onEvent, opts)
      win.removeEventListener('change', onEvent, opts)
      win.removeEventListener('keydown', onEvent, opts)
      win.removeEventListener('focusout', onBlur, opts)
      unwatchRoute()
      unobserve()
    },
  }
}
