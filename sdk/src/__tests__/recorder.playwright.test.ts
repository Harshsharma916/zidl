import { describe, it, expect } from 'vitest'
import type { Step } from '@common/session'
import { toPlaywright } from '../components/DevScribePanel/modules/Recorder/utils/playwright'

const BASE = 1_700_000_000_000
let n = 0
function step(over: Partial<Step>): Step {
  n += 1
  return {
    id: `s${n}`,
    t: BASE + n,
    tabId: 'tab-a',
    kind: 'click',
    label: 'Clicked something',
    url: 'http://localhost:4173/',
    route: '/',
    viewContext: '',
    ...over,
  }
}

describe('toPlaywright', () => {
  it('renders a full recording as a runnable spec', () => {
    const spec = toPlaywright([
      step({
        kind: 'click',
        label: 'Clicked Buy now',
        locator: "getByRole('button', { name: \"Buy now\" })",
        locatorMethod: 'role',
        cssPath: 'main > button',
      }),
      step({
        kind: 'navigate',
        label: 'Navigated to http://localhost:4173/orders',
        url: 'http://localhost:4173/orders',
        route: '/orders',
      }),
      step({
        kind: 'input',
        label: 'Typed "8842" into Order id',
        locator: "getByLabel('Order id')",
        locatorMethod: 'label',
        value: '8842',
      }),
      step({
        kind: 'select',
        label: 'Selected "Express" in Shipping',
        locator: "getByLabel('Shipping')",
        locatorMethod: 'label',
        value: 'Express',
      }),
      step({
        kind: 'key',
        label: 'Pressed Enter',
        locator: "getByLabel('Order id')",
        locatorMethod: 'label',
        key: 'Enter',
      }),
    ])

    expect(spec).toContain("import { test, expect } from '@playwright/test'")
    expect(spec).toContain("await page.goto('http://localhost:4173/')")
    expect(spec).toContain('await page.getByRole(\'button\', { name: "Buy now" }).click()')
    expect(spec).toContain("await page.goto('http://localhost:4173/orders')")
    expect(spec).toContain('await page.getByLabel(\'Order id\').fill("8842")')
    expect(spec).toContain('await page.getByLabel(\'Shipping\').selectOption({ label: "Express" })')
    expect(spec).toContain('await page.getByLabel(\'Order id\').press("Enter")')
  })

  it('falls back to page.locator for css-method steps', () => {
    const spec = toPlaywright([
      step({
        kind: 'click',
        label: 'Clicked div',
        locator: 'main > div:nth-of-type(2)',
        locatorMethod: 'css',
        cssPath: 'main > div:nth-of-type(2)',
      }),
    ])
    expect(spec).toContain('await page.locator("main > div:nth-of-type(2)").click()')
  })

  it('emits a TODO comment for a step with no target at all', () => {
    const spec = toPlaywright([step({ kind: 'click', label: 'Clicked div' })])
    expect(spec).toContain('// TODO: Clicked div')
    expect(spec).not.toContain('.click()')
  })

  it('renders a view step as a comment', () => {
    const spec = toPlaywright([
      step({ kind: 'view', label: 'Opened the Edit profile dialog' }),
    ])
    expect(spec).toContain('// Opened the Edit profile dialog')
  })

  it('renders an empty recording as an empty test body', () => {
    const spec = toPlaywright([])
    expect(spec).toContain('test(')
    expect(spec).not.toContain('page.goto')
  })

  // A document-level navigation (form submit, `location.href =`, a plain
  // `<a href>`, a reload) tears the page down and produces no `navigate`
  // step — `watchRoute` only sees pushState/replaceState/popstate. The
  // buffer survives it, so later steps just carry a different `url` with no
  // `navigate` step in between. The export must still emit a second `goto`,
  // or the generated spec keeps clicking on the previous page.
  it('emits a second goto when the url changes with no navigate step between', () => {
    const spec = toPlaywright([
      step({
        kind: 'click',
        label: 'Clicked Sign in',
        url: 'http://localhost:4173/',
        locator: "getByRole('button')",
        locatorMethod: 'role',
      }),
      step({
        kind: 'click',
        label: 'Clicked Buy now',
        url: 'http://localhost:4173/checkout',
        locator: "getByRole('button', { name: \"Buy now\" })",
        locatorMethod: 'role',
      }),
    ])
    expect(spec).toContain("await page.goto('http://localhost:4173/')")
    expect(spec).toContain("await page.goto('http://localhost:4173/checkout')")
    expect(spec.match(/page\.goto/g)).toHaveLength(2)
  })

  it('escapes single quotes in URLs', () => {
    const spec = toPlaywright([
      step({
        kind: 'click',
        label: 'Clicked button',
        url: "http://localhost:4173/search?q='cats'",
        locator: "getByRole('button')",
        locatorMethod: 'role',
      }),
    ])
    expect(spec).toContain("await page.goto('http://localhost:4173/search?q=\\'cats\\'')")
  })

  it('escapes backslashes in URLs', () => {
    const spec = toPlaywright([
      step({
        kind: 'click',
        label: 'Clicked button',
        url: 'http://localhost:4173/path\\with\\backslash',
        locator: "getByRole('button')",
        locatorMethod: 'role',
      }),
    ])
    expect(spec).toContain("await page.goto('http://localhost:4173/path\\\\with\\\\backslash')")
  })
})
