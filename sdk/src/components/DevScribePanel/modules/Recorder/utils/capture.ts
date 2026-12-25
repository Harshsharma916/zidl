import { newId } from '@common/id'
import { buildCssSelector, buildLocator } from '@/utils/locator'
import type { Step, StepKind } from '@common/session'

// All capture policy lives here: which events become steps, what a step is
// called, and what is deliberately not recorded. Pure and side-effect free, so
// every rule is unit-testable in jsdom — the recorder module only wires it up.

/** Everything a step needs that the event itself cannot supply. */
export interface StepContext {
  tabId: string
  url: string
  route: string
  viewContext: string
}

const KEYS_WORTH_RECORDING = new Set(['Enter', 'Escape'])

/** A short human name for an element: its accessible name, else its tag. */
export function elementName(el: Element): string {
  const aria = el.getAttribute('aria-label')?.trim()
  if (aria) return aria
  const labels = (el as HTMLInputElement).labels
  const labelText = labels?.[0]?.textContent?.trim()
  if (labelText) return labelText
  const placeholder = el.getAttribute('placeholder')?.trim()
  if (placeholder) return placeholder
  const title = el.getAttribute('title')?.trim()
  if (title) return title
  const text = el.textContent?.trim().replace(/\s+/g, ' ')
  if (text && text.length <= 60) return text
  return el.tagName.toLowerCase()
}

/** 'label:Edit profile' → 'Edit profile'. Signatures are `kind:value`. */
export function readableContext(signature: string): string {
  const colon = signature.indexOf(':')
  return colon === -1 ? signature : signature.slice(colon + 1)
}

/** The sentence the panel shows. One phrasing per kind, in the past tense. */
export function describeStep(
  kind: StepKind,
  name: string,
  opts: { value?: string; key?: string } = {},
): string {
  switch (kind) {
    case 'click':
      return `Clicked ${name}`
    case 'input':
      return opts.value ? `Typed ${JSON.stringify(opts.value)} into ${name}` : `Typed into ${name}`
    case 'select':
      return opts.value ? `Selected ${JSON.stringify(opts.value)} in ${name}` : `Changed ${name}`
    case 'key':
      return `Pressed ${opts.key ?? ''}`.trim()
    case 'navigate':
      return `Navigated to ${name}`
    case 'view':
      return name
  }
}

function base(kind: StepKind, ctx: StepContext, label: string): Step {
  return {
    id: newId(),
    t: Date.now(),
    tabId: ctx.tabId,
    kind,
    label,
    url: ctx.url,
    route: ctx.route,
    viewContext: ctx.viewContext,
  }
}

// A step is worth recording even when nothing resolves: `locator` is Playwright
// syntax (querySelector throws on it) and `cssPath` is the machine-resolvable
// form, so both are kept — same reason pins carry both.
function withTarget(step: Step, el: Element): Step {
  // buildLocator's getByLabel strategy interpolates `el.id` into a selector
  // string without escaping it, then calls querySelector — on an arbitrary
  // customer DOM an id containing e.g. `"` makes that malformed CSS and
  // querySelector throws. The SDK must never throw into the host page, so a
  // throw here just means no locator, not a broken step.
  let locator: string | undefined
  let method: string | undefined
  try {
    const built = buildLocator(el)
    locator = built.locator || undefined
    method = built.locator ? built.method : undefined
  } catch {
    locator = undefined
    method = undefined
  }
  const cssPath = buildCssSelector(el)
  return {
    ...step,
    locator,
    locatorMethod: method,
    cssPath: cssPath ?? undefined,
  }
}

// The value/label half of an `input` step: everything that changes on every
// keystroke. Split out from `stepFromEvent` so the recorder can rebuild just
// this while the pending element is still being typed into, without redoing
// `withTarget`'s locator/cssPath lookup — the element and the page have not
// changed, so that part of the step can be reused as-is.
export function inputStep(el: Element, ctx: StepContext): Step {
  const input = el as HTMLInputElement
  // D8: the interaction is recorded, the secret never is.
  const secret = input.type === 'password'
  const value = secret ? undefined : (input.value ?? '')
  const name = elementName(el)
  return { ...base('input', ctx, describeStep('input', name, { value })), value }
}

function selectedLabel(el: HTMLSelectElement): string {
  const option = el.selectedOptions?.[0] ?? el.options?.[el.selectedIndex]
  return option?.textContent?.trim() || option?.value || ''
}

/**
 * The step an event produces, or null when the event is not worth recording:
 * a non-element target, anything inside the Zidl overlay, or a key press that
 * the coalesced `input` step already represents.
 */
export function stepFromEvent(e: Event, ctx: StepContext): Step | null {
  const el = e.target as Element | null
  if (!el || typeof (el as Element).closest !== 'function') return null
  // The overlay lives in a shadow root, so its events retarget to the host
  // element — one check covers the whole Zidl UI.
  if (el.closest('#zidl-root')) return null

  const name = elementName(el)

  if (e.type === 'click') {
    return withTarget(base('click', ctx, describeStep('click', name)), el)
  }

  if (e.type === 'input') {
    const step = inputStep(el, ctx)
    return { ...withTarget(step, el), value: step.value }
  }

  if (e.type === 'change' && el.tagName === 'SELECT') {
    const value = selectedLabel(el as HTMLSelectElement)
    const step = base('select', ctx, describeStep('select', name, { value }))
    return { ...withTarget(step, el), value: value || undefined }
  }

  if (e.type === 'keydown') {
    const key = (e as KeyboardEvent).key
    if (!KEYS_WORTH_RECORDING.has(key)) return null
    const step = base('key', ctx, describeStep('key', name, { key }))
    return { ...withTarget(step, el), key }
  }

  return null
}

/** A navigation, recorded with the full href so it is a real deep link. */
export function navigateStep(ctx: StepContext): Step {
  return base('navigate', ctx, describeStep('navigate', ctx.url))
}

/**
 * A modal opening or closing. "Opened the Edit profile dialog" is a genuine
 * reproduction instruction that the URL never shows.
 */
export function viewStep(prevContext: string, ctx: StepContext): Step {
  const opened = ctx.viewContext !== ''
  const which = readableContext(opened ? ctx.viewContext : prevContext)
  const verb = opened ? 'Opened' : 'Closed'
  // An unnamed dialog (or a close with no remembered context) reads as "the
  // dialog" rather than "the  dialog".
  const sentence = which ? `${verb} the ${which} dialog` : `${verb} the dialog`
  return base('view', ctx, describeStep('view', sentence))
}
