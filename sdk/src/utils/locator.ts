export interface LocatorResult {
  locator: string
  method: string
}

// The locator string is spliced verbatim into a generated Playwright spec
// (recorder/playwright.ts), so an unescaped quote breaks the whole file's
// parse — escape backslashes first, then single quotes, so e.g. `Client's
// name` becomes a valid single-quoted string literal `Client\'s name`.
const escapeSingleQuoted = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

function getAccessibleName(el: Element): string | null {
  if (el.hasAttribute('aria-label')) return el.getAttribute('aria-label')
  if ((el as any).labels?.length) return (el as any).labels[0].textContent?.trim()
  if (el.hasAttribute('title')) return el.getAttribute('title')
  return null
}

function getRole(el: Element): string | null {
  const role = el.getAttribute('role')
  if (role) return role
  const tagRole: Record<string, string> = {
    button: 'button', a: 'link', input: 'textbox',
    select: 'combobox', textarea: 'textbox', checkbox: 'checkbox',
    radio: 'radio', nav: 'navigation', header: 'banner',
    footer: 'contentinfo', main: 'main', aside: 'complementary',
    form: 'form', table: 'table', img: 'img',
  }
  const typeRole: Record<string, string> = {
    submit: 'button', reset: 'button', button: 'button',
    checkbox: 'checkbox', radio: 'radio',
  }
  const tag = el.tagName?.toLowerCase()
  return typeRole[el.getAttribute?.('type') || ''] || tagRole[tag] || null
}

function getByRoleLocator(el: Element): string | null {
  const role = getRole(el)
  if (!role) return null
  const name = getAccessibleName(el)
  if (name) return `getByRole('${escapeSingleQuoted(role)}', { name: ${JSON.stringify(name)} })`
  return `getByRole('${escapeSingleQuoted(role)}')`
}

function getByTextLocator(el: Element): string | null {
  const text = el.textContent?.trim()
  if (!text || text.length > 60 || text.length < 2) return null
  const similar = el.ownerDocument?.querySelectorAll(`:is(${el.tagName}):not([aria-hidden])`).length ?? 0
  if (similar <= 3) return `getByText('${text.replace(/'/g, "\\'")}')`
  return null
}

function getByTestIdLocator(el: Element): string | null {
  for (const attr of ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-tid']) {
    const val = el.getAttribute(attr)
    if (val) return `getByTestId('${escapeSingleQuoted(val)}')`
  }
  return null
}

function getByLabelLocator(el: Element): string | null {
  if (el.id) {
    const label = el.ownerDocument?.querySelector(`label[for="${el.id}"]`)
    if (label && label.textContent?.trim())
      return `getByLabel('${escapeSingleQuoted(label.textContent.trim())}')`
  }
  return null
}

function getByPlaceholderLocator(el: Element): string | null {
  const ph = el.getAttribute('placeholder')
  if (ph) return `getByPlaceholder('${escapeSingleQuoted(ph)}')`
  return null
}

// An id anchors a pin only if it outlives the component that owns it, and a lot
// of them don't. React's useId mints a fresh one per mount (`:r7:`, and the
// `radix-`/`headlessui-` ids built on top of it), as does MUI's counter — there
// is nothing in those to keep. rc-* ids (antd's internals) bury a module-global
// counter between parts the author does control: `rc-tabs-1-panel-1` is tabs
// instance #1, tab key `panel-1`. Only the counter is dropped there.
const OPAQUE_ID = /:r[0-9a-z]+:|«r[0-9a-z]+»|^_r_[0-9a-z]+_$|^mui-\d+$/
// The separators are captured, not assumed: rc-tabs writes `rc-tabs-1-panel-1`
// and rc-select writes `rc_select_2`, off the same kind of counter.
const COUNTER_ID = /^(rc[-_][a-z]+(?:[-_][a-z]+)*)([-_])\d+(?:([-_])(.+))?$/

const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector)
  } catch {
    return false
  }
}

/**
 * A selector matching `id`, or null when the id carries no identity worth
 * anchoring to. Ids with a per-mount counter in them become a shape match on the
 * parts that survive a remount, which may match more than one element — callers
 * check.
 */
function idSelector(el: Element): string | null {
  const id = el.id
  if (!id) return null
  if (OPAQUE_ID.test(id)) return null
  const counter = COUNTER_ID.exec(id)
  // The shape match embeds the id in a quoted attribute value, which has no
  // escape helper of its own — an id carrying a quote keeps the plain form.
  const plain = `#${CSS.escape(id)}`
  if (!counter || /["\\]/.test(id)) return plain
  const [, prefix, sep, restSep, rest] = counter
  const shape = rest
    ? `[id^="${prefix}${sep}"][id$="${restSep}${rest}"]`
    : `[id^="${prefix}${sep}"]`
  // A shape the element itself does not answer to is worse than no shape at
  // all: it is spliced into the path as a part that can never match, and
  // buildCssSelector then discards the entire path, leaving the pin with no
  // anchor. Verified against the element rather than trusted.
  return matches(el, shape) ? shape : plain
}

const isUnique = (el: Element, selector: string) =>
  el.ownerDocument?.querySelectorAll(selector).length === 1

function buildUniqueCss(el: Element): string {
  const ownId = idSelector(el)
  if (ownId && isUnique(el, ownId)) return ownId
  const parts: string[] = []
  let current: Element | null = el
  while (current && current !== document.body && current !== document.documentElement) {
    const cur: Element = current
    let tag = cur.tagName.toLowerCase()
    const curId = idSelector(cur)
    if (curId && isUnique(cur, curId)) {
      parts.unshift(curId)
      break
    }
    if (curId) {
      // A shape match that several elements answer to — two tabs instances with
      // the same tab key, say. Still the strongest thing this level has, so keep
      // it and let the ancestors tell them apart.
      tag += curId
    } else if (cur.className && typeof cur.className === 'string') {
      const classes = cur.className.trim().split(/\s+/).filter(Boolean)
      for (const cls of classes) {
        if (/^(css-|sc-[a-z]|_)/.test(cls) || /^[a-z]{1,3}$/.test(cls)) continue
        if (cur.ownerDocument?.querySelectorAll(`${tag}.${CSS.escape(cls)}`).length === 1) {
          parts.unshift(`${tag}.${CSS.escape(cls)}`)
          return parts.join(' > ')
        }
      }
      const firstClass = classes.find((c) => !/^(css-|sc-[a-z]|_)/.test(c) && !/^[a-z]{1,3}$/.test(c))
      if (firstClass) tag += `.${CSS.escape(firstClass)}`
    }
    const parent: Element | null = cur.parentElement
    if (parent) {
      const siblings = Array.from(parent.children).filter((s) => s.tagName === cur.tagName)
      if (siblings.length > 1) {
        const index = siblings.indexOf(cur) + 1
        tag += `:nth-of-type(${index})`
      }
    }
    parts.unshift(tag)
    current = parent
  }
  return parts.join(' > ')
}

/**
 * A CSS selector that resolves back to `el`, or null if none could be built.
 *
 * `buildLocator` returns Playwright syntax (`getByRole(...)`) for every strategy
 * but `css`, and `document.querySelector` throws on those — so anything that
 * needs to re-find the element in a live DOM (pin anchoring) needs this instead.
 * The resolve-back check matters: a selector that lands on a *different* element
 * would silently anchor to the wrong spot, which is worse than not anchoring.
 */
export function buildCssSelector(el: Element): string | null {
  let selector: string
  try {
    selector = buildUniqueCss(el)
  } catch {
    return null
  }
  if (!selector) return null
  try {
    return el.ownerDocument?.querySelector(selector) === el ? selector : null
  } catch {
    return null
  }
}

export function buildLocator(el: Element): LocatorResult {
  const strategies: { name: string; fn: (el: Element) => string | null }[] = [
    { name: 'testid', fn: getByTestIdLocator },
    { name: 'label', fn: getByLabelLocator },
    { name: 'placeholder', fn: getByPlaceholderLocator },
    { name: 'role', fn: getByRoleLocator },
    { name: 'text', fn: getByTextLocator },
  ]
  for (const s of strategies) {
    const r = s.fn(el)
    if (r) return { locator: r, method: s.name }
  }
  return { locator: buildUniqueCss(el), method: 'css' }
}
