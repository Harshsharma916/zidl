import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const setScroll = vi.fn()
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({
    mount: () => ({ setActiveTool() {}, loadScene() {}, setScroll, resetToolbar() {}, setInteracting() {}, setToolSelectable() {}, setPinBugMode() {}, setPinBugLocked() {}, setHidden() {}, destroy() {} }),
  })),
}))
import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'

const registry = { drawingIdFor: () => undefined, onSaveDrawing: vi.fn(async () => {}), sceneFor: vi.fn(async () => null) }

function setHostScroll(x: number, y: number) {
  Object.defineProperty(window, 'scrollX', { value: x, configurable: true })
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
}

async function enterDrawing() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const { result } = renderHook(() => useDrawLayer({ shadowRoot: {} as ShadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
  ;(result.current.containerRef as any).current = container
  await act(async () => { await result.current.toggleDrawing() })
  return { container, result }
}

beforeEach(async () => {
  localStorage.clear() // draw mode persists across mounts — don't leak it between tests
  setScroll.mockClear()
  setHostScroll(0, 0)
})

describe('useDrawLayer host-scroll attachment', () => {
  it('syncs the scene offset to the current host scroll when entering draw mode', async () => {
    setHostScroll(30, 200)
    await enterDrawing()
    expect(setScroll).toHaveBeenCalledWith(-30, -200)
  })

  it('re-pins the scene to the host scroll on every window scroll while drawing', async () => {
    await enterDrawing()
    setScroll.mockClear()
    setHostScroll(15, 640)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(setScroll).toHaveBeenCalledWith(-15, -640)
  })

  it('blocks Excalidraw pan but lets the wheel scroll the host natively', async () => {
    const { container } = await enterDrawing()
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const evt = new WheelEvent('wheel', { deltaX: 4, deltaY: 40, cancelable: true, bubbles: true })
    const stop = vi.spyOn(evt, 'stopPropagation')
    const prevent = vi.spyOn(evt, 'preventDefault')
    container.dispatchEvent(evt)
    // stopPropagation (capture phase) keeps Excalidraw's canvas from panning...
    expect(stop).toHaveBeenCalled()
    // ...but we must NOT preventDefault or re-emit via scrollBy: doing so forces
    // the scroll onto the main thread and stutters. Native compositor scroll owns it.
    expect(prevent).not.toHaveBeenCalled()
    expect(scrollBy).not.toHaveBeenCalled()
  })
})
