import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const mountHandle = { setActiveTool: vi.fn(), loadScene: vi.fn(), setScroll: vi.fn(), resetToolbar: vi.fn(), setInteracting: vi.fn(), setToolSelectable: vi.fn(), setPinBugMode: vi.fn(), setPinBugLocked: vi.fn(), setHidden: vi.fn(), destroy: vi.fn() }
const mount = vi.fn((_container: HTMLElement, _opts: unknown) => mountHandle)
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount })),
}))
import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'

const registry = { drawingIdFor: () => undefined, onSaveDrawing: vi.fn(async () => {}), sceneFor: vi.fn(async () => null) }
import { loadExcalidraw } from '../components/Excalidraw/utils/load'
import { writeSlice } from '@/utils/store'
import { readUiState } from '@/utils/uiState'

const shadowRoot = {} as unknown as ShadowRoot

beforeEach(async () => { localStorage.clear(); vi.clearAllMocks() })

describe('useDrawLayer', () => {
  it('lazy-loads and mounts Excalidraw on first draw toggle, then reuses the handle', async () => {
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    // container must exist for mount
    ;(result.current.containerRef as any).current = document.createElement('div')

    await act(async () => { await result.current.toggleDrawing() })
    expect(result.current.drawing).toBe(true)
    expect(loadExcalidraw).toHaveBeenCalledTimes(1)
    expect(mount).toHaveBeenCalledTimes(1)

    // toggle off (browse), then back on — handle is reused, not reloaded/remounted
    await act(async () => { await result.current.toggleDrawing() })
    expect(result.current.drawing).toBe(false)
    await act(async () => { await result.current.toggleDrawing() })
    expect(result.current.drawing).toBe(true)
    expect(loadExcalidraw).toHaveBeenCalledTimes(1) // not reloaded
    expect(mount).toHaveBeenCalledTimes(1) // not remounted
  })

  it('forwards a callback that invokes onPinBug to the mount options', async () => {
    const onPinBug = vi.fn()
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    await act(async () => { await result.current.toggleDrawing() })

    const opts = mount.mock.calls[0][1] as unknown as { onPinBug?: () => void }
    expect(typeof opts.onPinBug).toBe('function')
    opts.onPinBug!()
    expect(onPinBug).toHaveBeenCalledTimes(1)
  })

  it('mounts only once when draw mode is toggled twice before the first load resolves', async () => {
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    await act(async () => {
      const p1 = result.current.toggleDrawing()
      const p2 = result.current.toggleDrawing()
      await Promise.all([p1, p2])
    })

    expect(loadExcalidraw).toHaveBeenCalledTimes(1)
    expect(mount).toHaveBeenCalledTimes(1)
  })

  it('leaves draw mode and flags loadError when Excalidraw fails to load', async () => {
    vi.mocked(loadExcalidraw).mockRejectedValueOnce(new Error('boom'))
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    await act(async () => { await result.current.toggleDrawing() })

    expect(result.current.loadError).toBe(true)
    expect(result.current.drawing).toBe(false) // browse restored
    expect(mount).not.toHaveBeenCalled()
  })

  it('restores draw mode from storage and mounts Excalidraw without a toggle', async () => {
    writeSlice('ui', { drawing: true })
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    expect(result.current.drawing).toBe(true) // synchronous: no flash of draw-off

    // The mount itself is deferred to idle (setTimeout fallback under jsdom).
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(mount).toHaveBeenCalledTimes(1)
  })

  // The board or the key check usually settles before the browser goes idle.
  it('still restores when the board changes before the mount runs', async () => {
    writeSlice('ui', { drawing: true })
    const { result, rerender } = renderHook(
      ({ sceneFor }: { sceneFor: typeof registry.sceneFor }) => useDrawLayer({ shadowRoot, route: '/a', ...registry, sceneFor, onPinBug: vi.fn() }),
      { initialProps: { sceneFor: vi.fn(async () => null) } },
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    const latest = vi.fn(async () => null)
    rerender({ sceneFor: latest })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(mount).toHaveBeenCalledTimes(1)
    expect(latest).toHaveBeenCalled()
  })

  it('does not mount Excalidraw when the saved state has draw mode off', async () => {
    writeSlice('ui', { drawing: false })
    renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))

    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(mount).not.toHaveBeenCalled()
  })

  it('restores the interact and hidden toggles and pushes them to the handle', async () => {
    localStorage.setItem(
      'zidl.ui',
      JSON.stringify({ drawing: true, interacting: true, hidden: true }),
    )
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    expect(result.current.interacting).toBe(true)
    expect(result.current.hidden).toBe(true)

    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(mountHandle.setInteracting).toHaveBeenCalledWith(true)
    expect(mountHandle.setHidden).toHaveBeenCalledWith(true)
  })

  it('persists draw mode and the toggles as they change', async () => {
    const { result } = renderHook(() => useDrawLayer({ shadowRoot, route: '/a', ...registry, onPinBug: vi.fn() }))
    ;(result.current.containerRef as any).current = document.createElement('div')

    await act(async () => { await result.current.toggleDrawing() })
    // Opening starts in interact mode.
    expect(readUiState()).toMatchObject({ drawing: true, interacting: true })

    const opts = mount.mock.calls.at(-1)![1] as { onToggleInteract: () => void }
    act(() => opts.onToggleInteract())
    expect(readUiState().interacting).toBe(false)
  })
})
