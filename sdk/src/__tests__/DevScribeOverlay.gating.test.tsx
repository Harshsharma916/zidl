import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as ent from '../hooks/useEntitlements'
import * as api from '../utils/api'
import * as boardApi from '../utils/boardApi'
import * as drawLayer from '../components/Excalidraw/hooks/useDrawLayer'
import { createSession } from '@common/session'
import { writeUiState } from '../utils/uiState'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { writeActiveProject } from '@/utils/activeProject'

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

function mount() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  shadowRoot.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: false, apiBase: 'http://api.test', zidlKey: 'zk_1' }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
}

beforeEach(async () => {
  localStorage.clear()
  writeActiveProject(PROJECT)
  // Config here carries an apiBase and zidlKey, so the overlay's on-mount teams
  // fetch would otherwise be a real fetch racing these assertions.
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  vi.spyOn(boardApi, 'createTask').mockImplementation(async (_b, _k, _p, t) => t)
  vi.spyOn(boardApi, 'updateTask').mockImplementation(async (_b, _k, _p, t) => t)
  vi.spyOn(boardApi, 'removeTask').mockResolvedValue(undefined)
  vi.spyOn(boardApi, 'createNote').mockImplementation(async (_b, _k, _p, n) => n)
  vi.spyOn(boardApi, 'removeNote').mockResolvedValue(undefined)
})
afterEach(() => vi.restoreAllMocks())

describe('overlay feature gating', () => {
  // Gating keys off the FEATURE LIST, never the plan id — so these mock a feature
  // set directly. Every tier grants everything today ; these
  // tests still pin the mechanism down for the day one doesn't.
  it('locks pin-bug and annotate, and says why, when they are not granted', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'starter', features: ['share'] })
    const layer = vi.spyOn(drawLayer, 'useDrawLayer')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    // Wait past hydration first, or a locked result proves nothing — it would
    // read the same while the board is merely still loading.
    await waitFor(() =>
      expect(screen.getByTestId('zidl-gating').getAttribute('data-board-status')).toBe('ready'),
    )
    expect(screen.getByTestId('zidl-gating').getAttribute('data-pinbug-locked')).toBe('true')
    expect(layer.mock.lastCall?.[0]).toMatchObject({ pinBugHint: 'Pin bug is not included in your plan' })
    expect(screen.getByTestId('zidl-gating')).toHaveAttribute('title', 'Annotation is not included in your plan')
  })

  it('unlocks pin-bug when the feature is granted, once the board has hydrated', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() =>
      expect(screen.getByTestId('zidl-gating').getAttribute('data-pinbug-locked')).toBe('false'),
    )
  })

  it('turns drawing off on panel close even when annotate is locked (drawing was already on)', async () => {
    // annotate is not granted in this feature set — only 'share' is.
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'starter', features: ['share'] })
    const toggleDrawing = vi.fn()
    vi.spyOn(drawLayer, 'useDrawLayer').mockReturnValue({
      containerRef: { current: null },
      drawing: true,
      interacting: false,
      hidden: false,
      toggleDrawing,
      enterInteracting: vi.fn(),
      loadError: false,
    })
    // Start with the panel already open, so the "Close panel" button is present.
    writeUiState({ open: true })
    mount()
    await userEvent.click(await screen.findByRole('button', { name: 'Close panel' }))
    // Drawing was on (true) and the panel is closing (next=false), so
    // shouldDraw (false) !== drawing (true) — the toggle must fire to turn it off,
    // regardless of annotate being locked.
    expect(toggleDrawing).toHaveBeenCalledTimes(1)
  })
})

// An un-hydrated board has nowhere to put a pin, so capture is gated
// on `data.status` too — these pin down that gate independently of entitlements.
describe('overlay feature gating — board hydration', () => {
  it('disables capture while the board is still hydrating, with a loading reason', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    vi.spyOn(api, 'fetchBoard').mockImplementation(() => new Promise(() => {}))
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    const gating = await screen.findByTestId('zidl-gating')
    expect(gating.getAttribute('data-board-status')).toBe('loading')
    expect(gating.getAttribute('data-pinbug-locked')).toBe('true')
    expect(gating.getAttribute('title')).toMatch(/loading the board/i)
  })

  it('enables capture once hydration resolves', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() =>
      expect(screen.getByTestId('zidl-gating').getAttribute('data-board-status')).toBe('ready'),
    )
    expect(screen.getByTestId('zidl-gating').getAttribute('data-pinbug-locked')).toBe('false')
  })

  it('disables capture after a hydration failure, with Retry offered', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    vi.spyOn(api, 'fetchBoard').mockRejectedValue(new Error('down'))
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() =>
      expect(screen.getByTestId('zidl-gating').getAttribute('data-board-status')).toBe('error'),
    )
    expect(screen.getByTestId('zidl-gating').getAttribute('data-pinbug-locked')).toBe('true')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

// The toolbar hosts Pin bug and the recorder, so opening the panel mounts it
// before the board is ready; useDrawLayer keeps it click-through until then.
describe('overlay draw toolbar before the board is ready', () => {
  function mockDrawLayer() {
    const toggleDrawing = vi.fn()
    const spy = vi.spyOn(drawLayer, 'useDrawLayer').mockReturnValue({
      containerRef: { current: null }, drawing: false, interacting: false, hidden: false,
      toggleDrawing, enterInteracting: vi.fn(), loadError: false,
    })
    return { toggleDrawing, spy }
  }

  it('opens the toolbar while the board is still loading, not yet ready for scenes', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    vi.spyOn(api, 'fetchBoard').mockImplementation(() => new Promise(() => {}))
    const { toggleDrawing, spy } = mockDrawLayer()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(toggleDrawing).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls.at(-1)![0].scenesReady).toBe(false)
  })

  it('opens the toolbar with no project, so the first pin can create one', async () => {
    writeActiveProject(null)
    vi.spyOn(api, 'listProjects').mockResolvedValue([])
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    const { toggleDrawing } = mockDrawLayer()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(toggleDrawing).toHaveBeenCalledTimes(1)
  })
})
