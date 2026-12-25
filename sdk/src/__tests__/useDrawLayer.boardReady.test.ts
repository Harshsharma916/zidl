import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ExcalidrawScene } from '@common/session'

const mountHandle = { setActiveTool: vi.fn(), loadScene: vi.fn(), setScroll: vi.fn(), resetToolbar: vi.fn(), setInteracting: vi.fn(), setToolSelectable: vi.fn(), setPinBugMode: vi.fn(), setPinBugLocked: vi.fn(), setHidden: vi.fn(), destroy: vi.fn() }
const mount = vi.fn((_container: HTMLElement, _opts: unknown) => mountHandle)
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount })),
}))
import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'

const board: ExcalidrawScene = { elements: [{ id: 'team' }] }
const onSaveDrawing = vi.fn(async () => {})
const sceneFor = vi.fn(async () => board)
const base = { shadowRoot: {} as ShadowRoot, route: '/a', onPinBug: vi.fn(), drawingIdFor: () => undefined, onSaveDrawing, sceneFor }

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

async function enter(scenesReady: boolean) {
  const hook = renderHook((p: { scenesReady: boolean }) => useDrawLayer({ ...base, scenesReady: p.scenesReady }), {
    initialProps: { scenesReady },
  })
  ;(hook.result.current.containerRef as any).current = document.createElement('div')
  await act(async () => { await hook.result.current.toggleDrawing() })
  return hook
}

// The toolbar hosts Pin bug and the recorder, so it must mount before the board
// loads — but a canvas drawn on before then would save over the team's scene.
describe('useDrawLayer before the board has loaded', () => {
  it('mounts the toolbar anyway, so Pin bug is reachable', async () => {
    const { result } = await enter(false)
    expect(mount).toHaveBeenCalledTimes(1)
    expect(result.current.drawing).toBe(true)
  })

  it('keeps the canvas click-through, so nothing can be drawn yet', async () => {
    const { result } = await enter(false)
    expect(result.current.interacting).toBe(true)
    expect(mountHandle.setInteracting).toHaveBeenLastCalledWith(true)
  })

  it('does not save edits, so an empty canvas cannot overwrite the board', async () => {
    await enter(false)
    const opts = mount.mock.calls[0][1] as { onChange: (s: ExcalidrawScene) => void }
    act(() => { opts.onChange({ elements: [] }) })
    await new Promise((r) => setTimeout(r, 400))
    expect(onSaveDrawing).not.toHaveBeenCalled()
  })

  it('loads the board scene and hands drawing back once the board is ready', async () => {
    const { result, rerender } = await enter(false)
    // Draw mode chosen while loading only applies once the board is ready.
    const opts = mount.mock.calls[0][1] as { onToggleInteract: () => void }
    act(() => opts.onToggleInteract())
    expect(result.current.interacting).toBe(true)
    mountHandle.loadScene.mockClear()
    await act(async () => { rerender({ scenesReady: true }) })
    await waitFor(() => expect(mountHandle.loadScene).toHaveBeenCalledWith(board))
    expect(result.current.interacting).toBe(false)
  })
})
