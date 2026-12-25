import { describe, it, expect, vi, beforeEach } from 'vitest'
import { observeDom } from '../utils/domObserver'

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('observeDom', () => {
  it('fires once per frame no matter how many mutations land', async () => {
    const onChange = vi.fn()
    const stop = observeDom(window, onChange)
    // Each mutation lands in its own microtask checkpoint, so the native
    // MutationObserver batching (which only merges records queued within a
    // single microtask checkpoint) cannot explain a single onChange call —
    // only the rAF-level coalescing in observeDom can.
    for (let i = 0; i < 5; i++) {
      document.body.appendChild(document.createElement('div'))
      await Promise.resolve()
    }
    await nextFrame()
    await nextFrame()
    expect(onChange).toHaveBeenCalledTimes(1)
    stop()
  })

  it('sees attribute changes in the filter', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const onChange = vi.fn()
    const stop = observeDom(window, onChange, ['style'])
    el.style.transform = 'translate(4px, 4px)'
    await nextFrame()
    await nextFrame()
    expect(onChange).toHaveBeenCalled()
    stop()
  })

  it('stops firing after the returned disposer runs', async () => {
    const onChange = vi.fn()
    const stop = observeDom(window, onChange)
    stop()
    document.body.appendChild(document.createElement('div'))
    await nextFrame()
    await nextFrame()
    expect(onChange).not.toHaveBeenCalled()
  })
})
