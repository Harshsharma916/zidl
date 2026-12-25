import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Step } from '@common/session'
import * as viewContextModule from '@/utils/viewContext'
import * as locatorModule from '@/utils/locator'
import { startRecorder, FLUSH_MS } from '../components/DevScribePanel/modules/Recorder/utils/recorder'

let handle: { stop(): void } | null = null
let batches: Step[][]
const sink = (steps: Step[]) => {
  batches.push(steps)
}
const flushed = () => batches.flat()

beforeEach(() => {
  vi.useFakeTimers()
  batches = []
  document.body.innerHTML = ''
  sessionStorage.clear()
})

afterEach(() => {
  handle?.stop()
  handle = null
  vi.useRealTimers()
})

function tick() {
  vi.advanceTimersByTime(FLUSH_MS + 10)
}

describe('startRecorder', () => {
  it('batches a burst of activity into one flush', () => {
    document.body.innerHTML = `<button aria-label="Buy now">Buy</button><button aria-label="Save">Save</button>`
    handle = startRecorder(window, sink)
    document.querySelector('[aria-label="Buy now"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    document.querySelector('[aria-label="Save"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(batches).toHaveLength(0)
    tick()
    expect(batches).toHaveLength(1)
    expect(flushed().map((s) => s.label)).toEqual(['Clicked Buy now', 'Clicked Save'])
  })

  it('coalesces typing into a single step carrying the final text', () => {
    document.body.innerHTML = `<label for="oid">Order id</label><input id="oid" />`
    const input = document.querySelector('input')! as HTMLInputElement
    handle = startRecorder(window, sink)
    for (const v of ['8', '88', '884', '8842']) {
      input.value = v
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    tick()
    const steps = flushed()
    expect(steps).toHaveLength(1)
    expect(steps[0].value).toBe('8842')
  })

  // Not in the brief's own test list, but called out explicitly in the task's
  // self-review checklist: a debounce can fire while a field is still being
  // typed into, emptying `queue` but leaving `pending` pointing at the step
  // that was just flushed. The next keystroke on that same element must still
  // replace it in place (same id) rather than minting a second row — the store
  // keys `bulkPut` by id, so two writes with the same id collapse into one row
  // even though the recorder emits two batches.
  it('replaces the pending step by id even after an intervening flush', () => {
    document.body.innerHTML = `<label for="oid">Order id</label><input id="oid" />`
    const input = document.querySelector('input')! as HTMLInputElement
    handle = startRecorder(window, sink)
    input.value = '8'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    tick()
    input.value = '88'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    tick()
    expect(batches).toHaveLength(2)
    const steps = flushed()
    expect(steps).toHaveLength(2)
    expect(steps[1].id).toBe(steps[0].id)
    expect(steps[0].value).toBe('8')
    expect(steps[1].value).toBe('88')
  })

  // Review finding 1: onBlur must only close the pending step when the blurred
  // element IS the pending one. A focusout from some unrelated element (a
  // tooltip, a combobox, a focus trap) firing while the user is still typing
  // into a different, still-focused field must not prematurely end the
  // coalescing window.
  it('does not close the pending step on an unrelated focusout', () => {
    document.body.innerHTML = `
      <label for="oid">Order id</label><input id="oid" />
      <button aria-label="Unrelated">Other</button>`
    const input = document.querySelector('input')! as HTMLInputElement
    const other = document.querySelector('button')!
    handle = startRecorder(window, sink)
    input.value = '8'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    other.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    input.value = '88'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    tick()
    const steps = flushed()
    expect(steps).toHaveLength(1)
    expect(steps[0].value).toBe('88')
  })

  // Review finding 2 (plan-mandated, not a bug): "pause retains the buffer"
  // means the persisted `steps` table, not an in-memory hold. pause() flushes
  // what was captured so a tab closed while paused does not lose it, and
  // resume() must not re-deliver what pause already handed to the sink.
  it('pause flushes what was captured before the debounce would have fired, and resume does not redeliver it', () => {
    document.body.innerHTML = `<button aria-label="Buy now">Buy</button>`
    const btn = document.querySelector('button')!
    handle = startRecorder(window, sink)
    const h = handle as ReturnType<typeof startRecorder>
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    // Pause immediately — well before FLUSH_MS would have elapsed on its own.
    h.pause()
    expect(flushed()).toHaveLength(1)
    h.resume()
    tick()
    expect(flushed()).toHaveLength(1)
  })

  // Neither path was previously exercised through startRecorder's own wiring
  // (only directly against capture.ts) — the observeDom -> viewStep path, and
  // the keydown -> key-step path.
  it('a modal opening produces a view step via the DOM observer', async () => {
    handle = startRecorder(window, sink)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-label', 'Edit profile')
    document.body.appendChild(dialog)
    // The MutationObserver callback lands in a microtask, and observeDom then
    // coalesces onto a (fake-timer-mocked) requestAnimationFrame before the
    // 300ms flush debounce even starts — so this needs a microtask flush plus
    // two timer advances: one for the rAF, one for the flush it schedules.
    await Promise.resolve()
    tick()
    tick()
    const view = flushed().find((s) => s.kind === 'view')
    expect(view?.label).toBe('Opened the Edit profile dialog')
  })

  it('pressing Enter produces a key step', () => {
    document.body.innerHTML = `<label for="oid">Order id</label><input id="oid" />`
    const input = document.querySelector('input')! as HTMLInputElement
    handle = startRecorder(window, sink)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    tick()
    const key = flushed().find((s) => s.kind === 'key')
    expect(key?.key).toBe('Enter')
  })

  it('flushes the pending input when a different element is used', () => {
    document.body.innerHTML = `
      <label for="a">First</label><input id="a" />
      <label for="b">Second</label><input id="b" />`
    const a = document.querySelector('#a')! as HTMLInputElement
    const b = document.querySelector('#b')! as HTMLInputElement
    handle = startRecorder(window, sink)
    a.value = 'one'
    a.dispatchEvent(new Event('input', { bubbles: true }))
    b.value = 'two'
    b.dispatchEvent(new Event('input', { bubbles: true }))
    tick()
    expect(flushed().map((s) => s.value)).toEqual(['one', 'two'])
  })

  it('records a navigation with the full url', () => {
    handle = startRecorder(window, sink)
    history.pushState({}, '', '/orders?id=8842')
    tick()
    const nav = flushed().find((s) => s.kind === 'navigate')!
    expect(nav.url).toContain('/orders?id=8842')
    expect(nav.route).toBe('/orders?id')
    history.pushState({}, '', '/')
  })

  it('ignores everything while paused, and resumes on demand', () => {
    document.body.innerHTML = `<button aria-label="Buy now">Buy</button>`
    const btn = document.querySelector('button')!
    handle = startRecorder(window, sink)
    const h = handle as ReturnType<typeof startRecorder>
    h.pause()
    expect(h.isPaused()).toBe(true)
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    tick()
    expect(flushed()).toEqual([])
    h.resume()
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    tick()
    expect(flushed()).toHaveLength(1)
  })

  it('stop flushes what is queued and detaches', () => {
    document.body.innerHTML = `<button aria-label="Buy now">Buy</button>`
    const btn = document.querySelector('button')!
    const h = startRecorder(window, sink)
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    h.stop()
    expect(flushed()).toHaveLength(1)
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    tick()
    expect(flushed()).toHaveLength(1)
  })

  // An always-on recorder must not tax every keystroke. Route/view-context are
  // relatively cheap for jsdom but getViewContext does a document-wide
  // querySelectorAll (and a getComputedStyle ancestor walk when a dialog is
  // open) in production — worth avoiding entirely for events that are never
  // going to become a step, ahead of the host's own capture-phase handler.
  it('does not compute view context for a keydown that is not Enter or Escape', () => {
    document.body.innerHTML = `<input />`
    const input = document.querySelector('input')!
    handle = startRecorder(window, sink)
    const spy = vi.spyOn(viewContextModule, 'getViewContext').mockClear()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    tick()
    expect(spy).not.toHaveBeenCalled()
    expect(flushed()).toEqual([])
    spy.mockRestore()
  })

  it('does not compute view context for an event inside the Zidl overlay', () => {
    document.body.innerHTML = `<div id="zidl-root"><button>Share</button></div>`
    const btn = document.querySelector('#zidl-root button')!
    handle = startRecorder(window, sink)
    const spy = vi.spyOn(viewContextModule, 'getViewContext').mockClear()
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    tick()
    expect(spy).not.toHaveBeenCalled()
    expect(flushed()).toEqual([])
    spy.mockRestore()
  })

  // Coalescing happens after the expensive work today: every keystroke into
  // the pending element rebuilds a locator via buildLocator + buildCssSelector
  // (a DOM tree walk with a querySelectorAll per candidate class) only to
  // discard everything but value and label. The element and the page have not
  // changed mid-type, so the target should be built once and reused.
  it('builds the locator once for a run of keystrokes into the same pending element', () => {
    document.body.innerHTML = `<label for="oid">Order id</label><input id="oid" />`
    const input = document.querySelector('input')! as HTMLInputElement
    handle = startRecorder(window, sink)
    const buildLocatorSpy = vi.spyOn(locatorModule, 'buildLocator')
    const buildCssSpy = vi.spyOn(locatorModule, 'buildCssSelector')

    for (const v of ['8', '88', '884', '8842']) {
      input.value = v
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    tick()

    expect(buildLocatorSpy).toHaveBeenCalledTimes(1)
    expect(buildCssSpy).toHaveBeenCalledTimes(1)
    const steps = flushed()
    expect(steps).toHaveLength(1)
    expect(steps[0].value).toBe('8842')
    expect(steps[0].locator).toBeTruthy()
    expect(steps[0].cssPath).toBeTruthy()
    buildLocatorSpy.mockRestore()
    buildCssSpy.mockRestore()
  })

  it('never throws into the host when the sink fails', () => {
    document.body.innerHTML = `<button aria-label="Buy now">Buy</button>`
    const boom = () => {
      throw new Error('indexeddb blocked')
    }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    handle = startRecorder(window, boom)
    expect(() => {
      document.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      tick()
    }).not.toThrow()
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
