import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const setInteracting = vi.fn()
let mountOpts: { onToggleInteract?: () => void } = {}
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({
    mount: (_container: HTMLElement, opts: { onToggleInteract?: () => void }) => (mountOpts = opts, {
      setActiveTool() {},
      loadScene() {},
      setScroll() {},
      resetToolbar() {},
      setInteracting,
      setToolSelectable() {},
      setPinBugMode() {},
      setPinBugLocked() {},
      setHidden() {},
      destroy() {},
    }),
  })),
}))
import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'

const registry = { drawingIdFor: () => undefined, onSaveDrawing: vi.fn(async () => {}), sceneFor: vi.fn(async () => null) }

/** Draw mode, with a stand-in for Excalidraw's canvas inside our layer. */
async function enterDrawing() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const canvas = document.createElement('canvas')
  container.appendChild(canvas)
  const { result } = renderHook(() =>
    useDrawLayer({ shadowRoot: {} as ShadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }),
  )
  ;(result.current.containerRef as any).current = container
  await act(async () => {
    await result.current.toggleDrawing()
  })
  // Opening starts in interact mode; the toolbar's switch is the way into draw.
  act(() => mountOpts.onToggleInteract?.())
  return { container, canvas, result }
}

function doubleClick(node: HTMLElement) {
  const evt = new MouseEvent('dblclick', { bubbles: true, cancelable: true })
  act(() => {
    node.dispatchEvent(evt)
  })
  return evt
}

beforeEach(async () => {
  localStorage.clear() // draw mode persists across mounts — don't leak it between tests
  setInteracting.mockClear()
})

describe('useDrawLayer double-click', () => {
  it('hands the page back instead of letting Excalidraw start a text element', async () => {
    const { canvas, result } = await enterDrawing()
    expect(result.current.interacting).toBe(false)

    doubleClick(canvas)

    expect(result.current.interacting).toBe(true)
    expect(setInteracting).toHaveBeenLastCalledWith(true)
    // Still drawing — the drawings stay on screen, the canvas just stops
    // swallowing the host's clicks.
    expect(result.current.drawing).toBe(true)
  })

  // Excalidraw turns a double-click on empty canvas into a text element, so the
  // event reaching it at all is the bug. The listener is on the layer in the
  // capture phase for exactly this reason.
  it('stops the event before Excalidraw can see it', async () => {
    const { canvas } = await enterDrawing()
    const seenByExcalidraw = vi.fn()
    canvas.addEventListener('dblclick', seenByExcalidraw)

    doubleClick(canvas)

    expect(seenByExcalidraw).not.toHaveBeenCalled()
  })

  it('leaves an ordinary single click alone', async () => {
    const { canvas, result } = await enterDrawing()

    act(() => {
      canvas.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(result.current.interacting).toBe(false)
  })
})
