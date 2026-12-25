import { describe, it, expect, vi } from 'vitest'
import { getRoute, watchRoute } from '../utils/hostRoute'

describe('hostRoute', () => {
  it('getRoute returns the pathname', () => {
    window.history.replaceState({}, '', '/start')
    expect(getRoute(window)).toBe('/start')
  })

  it('fires on pushState and popstate, and stops after unsubscribe', () => {
    const cb = vi.fn()
    const stop = watchRoute(window, cb)

    window.history.pushState({}, '', '/a')
    expect(cb).toHaveBeenLastCalledWith('/a')

    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(cb).toHaveBeenCalled()

    const countBefore = cb.mock.calls.length
    stop()
    window.history.pushState({}, '', '/b')
    expect(cb.mock.calls.length).toBe(countBefore)
  })

  it('getRoute appends a single query-param key without its value', () => {
    window.history.replaceState({}, '', '/x?id=1')
    expect(getRoute(window)).toBe('/x?id')
  })

  it('getRoute ignores the param value (same key = same route)', () => {
    window.history.replaceState({}, '', '/x?id=99')
    expect(getRoute(window)).toBe('/x?id')
  })

  it('getRoute joins multiple keys in URL order', () => {
    window.history.replaceState({}, '', '/x?a=1&b=2')
    expect(getRoute(window)).toBe('/x?a,b')
  })

  it('getRoute preserves URL order (not sorted)', () => {
    window.history.replaceState({}, '', '/x?b=2&a=1')
    expect(getRoute(window)).toBe('/x?b,a')
  })

  it('getRoute collapses duplicate keys', () => {
    window.history.replaceState({}, '', '/x?a=1&a=2')
    expect(getRoute(window)).toBe('/x?a')
  })

  it('getRoute treats an empty query as no params', () => {
    window.history.replaceState({}, '', '/x?')
    expect(getRoute(window)).toBe('/x')
  })

  it('getRoute returns bare pathname when there are no params', () => {
    window.history.replaceState({}, '', '/x')
    expect(getRoute(window)).toBe('/x')
  })

  // This branch made the recorder a second caller of watchRoute alongside
  // useHostRoute. Two independent monkey-patches (A wraps native, B wraps A)
  // restored out of registration order (React runs cleanups in registration
  // order: A's cleanup restores native, discarding B; B's cleanup then
  // restores A) leave history.pushState permanently wrapped, calling into an
  // unmounted subscriber. Patching must be idempotent and reference-counted:
  // patch once, restore the true original only once every subscriber is gone.
  it('two overlapping subscriptions restore the true original pushState once both unsubscribe, in registration order', () => {
    const original = window.history.pushState
    const cbA = vi.fn()
    const cbB = vi.fn()
    const stopA = watchRoute(window, cbA)
    const stopB = watchRoute(window, cbB)

    stopA()
    stopB()

    expect(window.history.pushState).toBe(original)

    cbA.mockClear()
    cbB.mockClear()
    window.history.pushState({}, '', '/after-both-unsubscribed')
    expect(cbA).not.toHaveBeenCalled()
    expect(cbB).not.toHaveBeenCalled()
  })
})
