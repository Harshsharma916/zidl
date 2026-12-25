import { describe, it, expect, beforeEach } from 'vitest'
import {
  describeStep,
  navigateStep,
  readableContext,
  stepFromEvent,
  viewStep,
  type StepContext,
} from '../components/DevScribePanel/modules/Recorder/utils/capture'

const ctx: StepContext = {
  tabId: 'tab-a',
  url: 'http://localhost:4173/orders?id=8842',
  route: '/orders?id',
  viewContext: '',
}

function fire(el: Element, type: string, init: EventInit = {}): Event {
  const e = new Event(type, { bubbles: true, ...init })
  Object.defineProperty(e, 'target', { value: el, configurable: true })
  return e
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('stepFromEvent', () => {
  it('records a click with a label, locator and cssPath', () => {
    document.body.innerHTML = `<main><button aria-label="Buy now">Buy</button></main>`
    const btn = document.querySelector('button')!
    const step = stepFromEvent(fire(btn, 'click'), ctx)!
    expect(step.kind).toBe('click')
    expect(step.label).toBe('Clicked Buy now')
    expect(step.locator).toContain('getByRole')
    expect(step.cssPath).toBeTruthy()
    expect(step.route).toBe('/orders?id')
    expect(step.tabId).toBe('tab-a')
  })

  it('records typed input with its value', () => {
    document.body.innerHTML = `<label for="oid">Order id</label><input id="oid" />`
    const input = document.querySelector('input')!
    input.value = '8842'
    const step = stepFromEvent(fire(input, 'input'), ctx)!
    expect(step.kind).toBe('input')
    expect(step.value).toBe('8842')
    expect(step.label).toBe('Typed "8842" into Order id')
  })

  it('records a password interaction but never its value', () => {
    document.body.innerHTML = `<label for="pw">Password</label><input id="pw" type="password" />`
    const input = document.querySelector('input')!
    input.value = 'hunter2'
    const step = stepFromEvent(fire(input, 'input'), ctx)!
    expect(step.kind).toBe('input')
    expect(step.value).toBeUndefined()
    expect(step.label).toBe('Typed into Password')
    expect(JSON.stringify(step)).not.toContain('hunter2')
  })

  it('records a select by the option’s visible text, not its value', () => {
    document.body.innerHTML = `
      <label for="ship">Shipping</label>
      <select id="ship"><option value="std">Standard</option><option value="exp">Express</option></select>`
    const select = document.querySelector('select')!
    select.value = 'exp'
    const step = stepFromEvent(fire(select, 'change'), ctx)!
    expect(step.kind).toBe('select')
    expect(step.value).toBe('Express')
    expect(step.label).toBe('Selected "Express" in Shipping')
  })

  it('records only Enter and Escape key presses', () => {
    document.body.innerHTML = `<input id="q" aria-label="Search" />`
    const input = document.querySelector('input')!
    const enter = stepFromEvent(
      Object.assign(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }), {}),
      ctx,
    )
    // target defaults to null on a hand-built event; re-fire against the element.
    const withTarget = (key: string) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true })
      Object.defineProperty(e, 'target', { value: input, configurable: true })
      return stepFromEvent(e, ctx)
    }
    expect(enter).toBeNull()
    expect(withTarget('Enter')?.label).toBe('Pressed Enter')
    expect(withTarget('Escape')?.key).toBe('Escape')
    expect(withTarget('a')).toBeNull()
  })

  it('drops anything inside the Zidl overlay', () => {
    document.body.innerHTML = `<div id="zidl-root"><button>Share</button></div>`
    const btn = document.querySelector('#zidl-root button')!
    expect(stepFromEvent(fire(btn, 'click'), ctx)).toBeNull()
  })

  it('still records an element with no usable locator, labelled by tag', () => {
    document.body.innerHTML = `<div><div></div></div>`
    const el = document.querySelector('div > div')!
    const step = stepFromEvent(fire(el, 'click'), ctx)!
    expect(step.label).toBe('Clicked div')
  })

  it('recovers when the element id makes label lookup throw invalid CSS', () => {
    // buildLocator's getByLabel strategy interpolates `el.id` into
    // `label[for="${el.id}"]` unescaped; an id containing `"` is malformed CSS
    // and querySelector throws. The step must still come back, labelled by tag.
    // Whether the escaped `#id` path resolves depends on jsdom's selector
    // engine, so a cssPath may be absent, but it must never be a wrong one.
    document.body.innerHTML = ''
    const div = document.createElement('div')
    div.id = 'q"ty'
    document.body.appendChild(div)
    expect(() => stepFromEvent(fire(div, 'click'), ctx)).not.toThrow()
    const step = stepFromEvent(fire(div, 'click'), ctx)!
    expect(step).not.toBeNull()
    expect(step.label).toBe('Clicked div')
    expect(step.locator).toBeUndefined()
    expect(step.locatorMethod).toBeUndefined()
    if (step.cssPath) expect(document.querySelector(step.cssPath)).toBe(div)
  })

  it('ignores events with no element target', () => {
    expect(stepFromEvent(new Event('click'), ctx)).toBeNull()
  })
})

describe('navigateStep and viewStep', () => {
  it('describes a navigation by its full url', () => {
    const step = navigateStep(ctx)
    expect(step.kind).toBe('navigate')
    expect(step.label).toBe('Navigated to http://localhost:4173/orders?id=8842')
    expect(step.url).toBe(ctx.url)
  })

  it('describes opening a modal from its signature', () => {
    const step = viewStep('', { ...ctx, viewContext: 'label:Edit profile' })
    expect(step.kind).toBe('view')
    expect(step.label).toBe('Opened the Edit profile dialog')
  })

  it('describes closing a modal by the context being left', () => {
    const step = viewStep('label:Edit profile', { ...ctx, viewContext: '' })
    expect(step.label).toBe('Closed the Edit profile dialog')
  })
})

describe('describeStep and readableContext', () => {
  it('falls back to a bare sentence when there is no value', () => {
    expect(describeStep('input', 'Order id')).toBe('Typed into Order id')
    expect(describeStep('click', 'Save')).toBe('Clicked Save')
    expect(describeStep('key', '', { key: 'Escape' })).toBe('Pressed Escape')
  })

  it('strips the signature prefix off a view context', () => {
    expect(readableContext('label:Edit profile')).toBe('Edit profile')
    expect(readableContext('testid:confirm-modal')).toBe('confirm-modal')
    expect(readableContext('')).toBe('')
  })
})
