import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const mountHandle = { setActiveTool: vi.fn(), loadScene: vi.fn(), setScroll: vi.fn(), resetToolbar: vi.fn(), setInteracting: vi.fn(), setToolSelectable: vi.fn(), setPinBugMode: vi.fn(), setPinBugLocked: vi.fn(), setHidden: vi.fn(), destroy: vi.fn() }
const mount = vi.fn((_container: HTMLElement, _opts: unknown) => mountHandle)
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount })),
}))
import { useDrawLayer } from '../components/Excalidraw/hooks/useDrawLayer'
import { HIDE_CHROME_CSS } from '../components/Excalidraw/utils/chromeCss'

const base = {
  shadowRoot: {} as ShadowRoot,
  route: '/a',
  onPinBug: vi.fn(),
  drawingIdFor: () => undefined,
  onSaveDrawing: vi.fn(async () => {}),
  sceneFor: vi.fn(async () => null),
  scenesReady: true,
}

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

// Pin bug and Comment only show in the interact toolbar, so arming one from
// anywhere (chat, a task draft) has to land there or the armed tool is hidden.
describe('arming a capture tool', () => {
  it('switches to interact mode', async () => {
    const hook = renderHook((p: { annotating: boolean }) => useDrawLayer({ ...base, annotating: p.annotating }), {
      initialProps: { annotating: false },
    })
    ;(hook.result.current.containerRef as any).current = document.createElement('div')
    await act(async () => { await hook.result.current.toggleDrawing() })
    const opts = mount.mock.calls[0][1] as { onToggleInteract: () => void }
    act(() => opts.onToggleInteract())
    expect(hook.result.current.interacting).toBe(false)

    await act(async () => { hook.rerender({ annotating: true }) })
    expect(hook.result.current.interacting).toBe(true)
  })
})

describe('opening the panel', () => {
  it('starts in interact mode', async () => {
    const hook = renderHook(() => useDrawLayer({ ...base }))
    ;(hook.result.current.containerRef as any).current = document.createElement('div')
    await act(async () => { await hook.result.current.toggleDrawing() })
    expect(hook.result.current.drawing).toBe(true)
    expect(hook.result.current.interacting).toBe(true)
  })
})

describe('toolbar per mode', () => {
  it('hides the capture tools and the recorder in draw mode, and lays the drawing tools inline', () => {
    expect(HIDE_CHROME_CSS).toMatch(/\.excalidraw \.App-toolbar \.zidl-pin-tool,[^{]*\.zidl-comment-tool,[^{]*\.zidl-group-trigger,[^{]*\.zidl-recorder-slot:not\(:has\(/)
    expect(HIDE_CHROME_CSS).toMatch(/\.zidl-group-menu\[hidden\]\{position:static;display:flex/)
  })

  it('keeps a live recording on screen in draw mode', () => {
    expect(HIDE_CHROME_CSS).toContain('.zidl-recorder-slot:not(:has([data-state="recording"],[data-state="paused"]))')
  })

  it('hides the drawing tools and the eye in interact mode, and brings the capture tools back', () => {
    expect(HIDE_CHROME_CSS).toContain('.zidl-interacting .excalidraw .App-toolbar .zidl-tool-group,.zidl-interacting .excalidraw .App-toolbar .zidl-eye-toggle{display:none}')
    expect(HIDE_CHROME_CSS).toMatch(/\.zidl-interacting \.excalidraw \.App-toolbar \.zidl-pin-tool\.zidl-pin-tool,[^{]*\{display:flex\}/)
  })
})
