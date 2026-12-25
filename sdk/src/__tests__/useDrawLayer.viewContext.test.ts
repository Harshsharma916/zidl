import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { Drawing, ExcalidrawScene } from '@common/session'

const mountHandle = {
  setActiveTool: vi.fn(),
  loadScene: vi.fn(),
  setScroll: vi.fn(),
  resetToolbar: vi.fn(),
  setInteracting: vi.fn(),
  setToolSelectable: vi.fn(),
  setPinBugMode: vi.fn(),
  setHidden: vi.fn(),
  destroy: vi.fn(),
}
const mount = vi.fn((_container: HTMLElement, _opts: unknown) => mountHandle)
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount })),
}))

import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'

const shadowRoot = {} as unknown as ShadowRoot
const scene = (n: number): ExcalidrawScene => ({ elements: [{ id: `el${n}` }] })
const MODAL = 'label:Edit profile'

// Stands in for the board store: scenes keyed by surface.
const scenes = new Map<string, ExcalidrawScene>()
const key = (route: string, ctx = '') => `${route}|${ctx}`
const seed = (route: string, s: ExcalidrawScene, ctx?: string) => scenes.set(key(route, ctx), s)
const registry = {
  drawingIdFor: () => undefined,
  onSaveDrawing: async (d: Drawing) => { scenes.set(key(d.route, d.viewContext), d.scene) },
  sceneFor: async (route: string, ctx?: string) => scenes.get(key(route, ctx)) ?? null,
}

beforeEach(async () => {
  localStorage.clear()
  scenes.clear()
  vi.clearAllMocks()
})

// Annotations must belong to the surface they were drawn on. A modal opening
// leaves the route untouched, so without a view context the base page's scene
// would stay painted over the modal.
describe('useDrawLayer view-context scoping', () => {
  it('mounts with the scene for the current route AND view context', async () => {
    seed('/a', scene(1))
    seed('/a', scene(2), MODAL)

    const { result } = renderHook(() =>
      useDrawLayer({ shadowRoot, route: '/a', ...registry, viewContext: MODAL, onPinBug: vi.fn() }),
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    await act(async () => {
      await result.current.toggleDrawing()
    })

    const opts = mount.mock.calls[0][1] as { initialScene?: ExcalidrawScene }
    expect(opts.initialScene).toEqual(scene(2))
  })

  it('swaps the scene when a modal opens and again when it closes', async () => {
    seed('/a', scene(1))
    seed('/a', scene(2), MODAL)

    const { result, rerender } = renderHook(
      ({ viewContext }: { viewContext: string }) =>
        useDrawLayer({ shadowRoot, route: '/a', ...registry, viewContext, onPinBug: vi.fn() }),
      { initialProps: { viewContext: '' } },
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    await act(async () => {
      await result.current.toggleDrawing()
    })
    mountHandle.loadScene.mockClear()

    // Modal opens: the base page's annotations must give way to the modal's.
    await act(async () => {
      rerender({ viewContext: MODAL })
    })
    await waitFor(() => expect(mountHandle.loadScene).toHaveBeenCalledWith(scene(2)))

    // Modal closes: back to the base page's annotations.
    mountHandle.loadScene.mockClear()
    await act(async () => {
      rerender({ viewContext: '' })
    })
    await waitFor(() => expect(mountHandle.loadScene).toHaveBeenCalledWith(scene(1)))
  })

  it('clears the canvas for a context that has never been drawn on', async () => {
    seed('/a', scene(1))

    const { result, rerender } = renderHook(
      ({ viewContext }: { viewContext: string }) =>
        useDrawLayer({ shadowRoot, route: '/a', ...registry, viewContext, onPinBug: vi.fn() }),
      { initialProps: { viewContext: '' } },
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    await act(async () => {
      await result.current.toggleDrawing()
    })
    mountHandle.loadScene.mockClear()

    await act(async () => {
      rerender({ viewContext: 'label:Brand new modal' })
    })
    await waitFor(() => expect(mountHandle.loadScene).toHaveBeenCalledWith(null))
  })

  it('saves edits under the context that was current when they were made', async () => {
    const { result, rerender } = renderHook(
      ({ viewContext }: { viewContext: string }) =>
        useDrawLayer({ shadowRoot, route: '/a', ...registry, viewContext, onPinBug: vi.fn() }),
      { initialProps: { viewContext: MODAL } },
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    await act(async () => {
      await result.current.toggleDrawing()
    })

    // Draw inside the modal, then close the modal before the 300ms debounce
    // flushes. The scene must land on the modal, not on the base page.
    const opts = mount.mock.calls[0][1] as { onChange: (s: ExcalidrawScene) => void }
    act(() => {
      opts.onChange(scene(7))
    })
    await act(async () => {
      rerender({ viewContext: '' })
    })

    await waitFor(async () => {
      expect(scenes.get(key('/a', MODAL))).toEqual(scene(7))
    })
    expect(scenes.get(key('/a'))).toBeUndefined()
  })

  // Swapping the scene makes Excalidraw emit its own onChange for the incoming
  // surface. That must not cancel the outgoing surface's pending debounced save,
  // or the annotations just drawn in the modal are silently lost.
  it('does not let the incoming surface swallow the outgoing surface pending save', async () => {
    const { result, rerender } = renderHook(
      ({ viewContext }: { viewContext: string }) =>
        useDrawLayer({ shadowRoot, route: '/a', ...registry, viewContext, onPinBug: vi.fn() }),
      { initialProps: { viewContext: MODAL } },
    )
    ;(result.current.containerRef as any).current = document.createElement('div')
    await act(async () => {
      await result.current.toggleDrawing()
    })
    const opts = mount.mock.calls[0][1] as { onChange: (s: ExcalidrawScene) => void }

    // Draw in the modal…
    act(() => {
      opts.onChange(scene(7))
    })
    // …close it, and let the scene swap emit onChange for the base page, all
    // inside the 300ms debounce window.
    await act(async () => {
      rerender({ viewContext: '' })
    })
    act(() => {
      opts.onChange(scene(8))
    })

    await waitFor(async () => {
      expect(scenes.get(key('/a'))).toEqual(scene(8))
    })
    expect(scenes.get(key('/a', MODAL))).toEqual(scene(7))
  })
})
