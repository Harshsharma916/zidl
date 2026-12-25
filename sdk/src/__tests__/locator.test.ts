import { describe, it, expect, afterEach } from 'vitest'
import { buildLocator, buildCssSelector } from '@/utils/locator'

afterEach(() => {
  document.body.innerHTML = ''
})

// The locator string is spliced verbatim into a generated Playwright spec
// (recorder/playwright.ts) that the developer pastes and runs — one
// unescaped apostrophe breaks the whole file's parse. Values like
// `Client's name` are ordinary, and exposure is now every click, input and
// select across the app, not one deliberate pin at a time.
describe('buildLocator quote escaping', () => {
  it('escapes an apostrophe in a data-testid locator', () => {
    document.body.innerHTML = `<button data-testid="client's button"></button>`
    const el = document.querySelector('button')!
    const { locator, method } = buildLocator(el)
    expect(method).toBe('testid')
    expect(locator).toBe("getByTestId('client\\'s button')")
  })

  it('escapes an apostrophe in a label locator', () => {
    document.body.innerHTML = `<label for="oid">Client's name</label><input id="oid" />`
    const el = document.querySelector('input')!
    const { locator, method } = buildLocator(el)
    expect(method).toBe('label')
    expect(locator).toBe("getByLabel('Client\\'s name')")
  })

  it('escapes an apostrophe in a placeholder locator', () => {
    document.body.innerHTML = `<input placeholder="Client's email" />`
    const el = document.querySelector('input')!
    const { locator, method } = buildLocator(el)
    expect(method).toBe('placeholder')
    expect(locator).toBe("getByPlaceholder('Client\\'s email')")
  })

  it('escapes an apostrophe in a role locator', () => {
    document.body.innerHTML = `<div role="Client's tab"></div>`
    const el = document.querySelector('div')!
    const { locator, method } = buildLocator(el)
    expect(method).toBe('role')
    expect(locator).toBe("getByRole('Client\\'s tab')")
  })
})

describe('buildCssSelector', () => {
  // The human-facing locator is Playwright syntax for every strategy except
  // `css`, and `document.querySelector` throws on those. Anchoring needs a
  // selector it can actually resolve, so this is built independently.
  it('returns a selector that resolves back to the element the locator cannot', () => {
    document.body.innerHTML = `
      <section class="checkout">
        <button aria-label="Buy now">Buy</button>
      </section>`
    const el = document.querySelector('button')!

    expect(buildLocator(el).method).toBe('role') // not a CSS selector
    const selector = buildCssSelector(el)

    expect(selector).toBeTruthy()
    expect(document.querySelector(selector!)).toBe(el)
  })

  it('distinguishes repeated siblings', () => {
    document.body.innerHTML = `
      <ul class="cart-lines"><li>one</li><li>two</li><li>three</li></ul>`
    const second = document.querySelectorAll('li')[1]

    const selector = buildCssSelector(second)

    expect(document.querySelector(selector!)).toBe(second)
  })

  // A selector that resolves to something else would silently anchor the pin to
  // the wrong element — worse than not anchoring at all.
  it('returns null when no selector resolves back to the element', () => {
    const orphan = document.createElement('div')

    expect(buildCssSelector(orphan)).toBeNull()
  })
})

// The walk stops at the first ancestor id it meets, which is only an anchor if
// that id outlives the component. Component libraries mint ids per mount, so an
// unguarded one roots the whole path in a value that is gone the next time the
// component renders — the pin then resolves to nothing and silently disappears.
//
// A form laid out in antd cards across two tab panels: every class repeats, so
// nothing short-circuits the walk and it runs all the way up to the panel id.
// This is the shape that produced the reported dead path.
const panelBody = `
  <div class="ant-flex">
    <div class="ant-card"><div class="ant-card-body">
      <div class="ant-form-item"><div class="ant-row">
        <div class="ant-col">Email</div><div class="ant-col">Phone</div>
      </div></div>
      <div class="ant-form-item"><div class="ant-row">
        <div class="ant-col">City</div><div class="ant-col">Zip</div>
      </div></div>
    </div></div>
  </div>`

const antdTabs = (panelId: (key: number) => string) => `
  <main class="app"><div class="ant-tabs">
    <div id="${panelId(1)}" class="ant-tabs-tabpane">${panelBody}</div>
    <div id="${panelId(2)}" class="ant-tabs-tabpane">${panelBody}</div>
  </div></main>`

const antdForm = (uuid: number) => antdTabs((key) => `rc-tabs-${uuid}-panel-${key}`)

const firstCol = () => document.querySelector('.ant-col')!

describe('buildCssSelector against library-generated ids', () => {
  it('survives antd tabs remounting under a new counter', () => {
    // `rc-tabs-${uuid}` comes from a module-global that advances on every mount;
    // `-panel-1` is the author's tab key and does not move.
    document.body.innerHTML = antdForm(1)
    const selector = buildCssSelector(firstCol())
    expect(selector).toBeTruthy()

    document.body.innerHTML = antdForm(2)

    expect(document.querySelector(selector!)).toBe(firstCol())
  })

  it('walks past a React useId ancestor instead of anchoring to it', () => {
    document.body.innerHTML = antdTabs((key) => `:r${key}:`)
    const el = firstCol()

    const selector = buildCssSelector(el)

    expect(selector).not.toMatch(/r\d/)
    expect(document.querySelector(selector!)).toBe(el)
  })

  it('still prefers an author-written id', () => {
    document.body.innerHTML = `
      <div id="rc-tabs-1-panel-1">
        <div id="reqFields">
          <label class="ant-checkbox-wrapper"><span>box</span><span>Email</span></label>
          <label class="ant-checkbox-wrapper"><span>box</span><span>Phone</span></label>
        </div>
      </div>`
    const el = document.querySelector('.ant-checkbox-wrapper span:nth-of-type(2)')!

    expect(buildCssSelector(el)).toBe(
      '#reqFields > label.ant-checkbox-wrapper:nth-of-type(1) > span:nth-of-type(2)',
    )
  })

  // rc-select numbers its ids off a module counter with underscores —
  // `rc_select_2`, `rc_select_3` — where rc-tabs uses hyphens. A shape built
  // with the wrong separator matches nothing, and a part that matches nothing
  // takes the whole path down with it: buildCssSelector's resolve-back check
  // then returns null and the pin is recorded with no cssPath at all.
  it('anchors an underscore-separated counter id', () => {
    document.body.innerHTML = `
      <main class="app"><div class="ant-row">
        <div id="rc_select_2" class="ant-select">
          <span class="ant-select-selector">Choose</span>
        </div>
      </div></main>`
    const el = document.querySelector('#rc_select_2')!

    const selector = buildCssSelector(el)

    expect(selector).toBeTruthy()
    expect(selector).not.toMatch(/rc_select_\d/)
    expect(document.querySelector(selector!)).toBe(el)
  })

  it('survives the select counter advancing', () => {
    const markup = (n: number) => `
      <main class="app"><div class="ant-row">
        <div id="rc_select_${n}" class="ant-select">
          <span class="ant-select-selector">Choose</span>
        </div>
      </div></main>`
    document.body.innerHTML = markup(2)
    const selector = buildCssSelector(document.querySelector('#rc_select_2')!)

    document.body.innerHTML = markup(5)

    expect(document.querySelector(selector!)).toBe(
      document.querySelector('#rc_select_5'),
    )
  })

  // Every id shape has to survive the round trip. A selector the element itself
  // does not match must never be emitted, whatever the id looks like.
  it.each([
    'rc_select_2',
    'rc-tabs-1-panel-1',
    'rc_tabs_1_panel_1',
    'rc-picker-3',
    'reqFields',
  ])('emits a selector that matches the element for id %s', (id) => {
    document.body.innerHTML = `
      <main class="app"><div class="ant-row">
        <div id="${id}" class="ant-select"><span class="inner">x</span></div>
      </div></main>`
    const el = document.getElementById(id)!

    const selector = buildCssSelector(el)

    expect(selector).toBeTruthy()
    expect(document.querySelector(selector!)).toBe(el)
  })

  // Two tabs instances answer to the same loosened shape, so it cannot be the
  // whole path — the ancestors have to tell them apart.
  it('disambiguates two panels that share a tab key', () => {
    document.body.innerHTML = `
      <section class="left">
        <div id="rc-tabs-1-panel-1"><div class="ant-col">Go</div></div>
      </section>
      <section class="right">
        <div id="rc-tabs-2-panel-1"><div class="ant-col">Go</div></div>
      </section>`
    const el = document.querySelector('.right .ant-col')!

    const selector = buildCssSelector(el)

    expect(selector).toBeTruthy()
    expect(selector).not.toMatch(/rc-tabs-\d/)
    expect(document.querySelectorAll(selector!)).toHaveLength(1)
    expect(document.querySelector(selector!)).toBe(el)
  })
})
