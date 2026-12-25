import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as ent from '../hooks/useEntitlements'
import * as api from '../utils/api'
import * as drawLayer from '../components/Excalidraw/hooks/useDrawLayer'
import { createSession } from '@common/session'
import { writeUiState } from '../utils/uiState'
import { writeActiveProject } from '@/utils/activeProject'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'

type DrawOpts = Parameters<typeof drawLayer.useDrawLayer>[0]

let opts: DrawOpts
beforeEach(() => {
  localStorage.clear()
  writeActiveProject({ id: 'p1', name: 'Proj', writeKey: 'wk1' })
  writeUiState({ open: true })
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  // The real toolbar is Excalidraw's, which jsdom cannot mount; the tools reach
  // the overlay through these callbacks, so the test presses them directly.
  vi.spyOn(drawLayer, 'useDrawLayer').mockImplementation((o) => {
    opts = o
    return {
      containerRef: { current: null },
      drawing: true,
      interacting: false,
      hidden: false,
      toggleDrawing: vi.fn(async () => {}),
      enterInteracting: vi.fn(),
      loadError: false,
    }
  })
})
afterEach(() => vi.restoreAllMocks())

let mounted: HTMLElement
function mount() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  shadowRoot.appendChild(container)
  mounted = container
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: false, apiBase: 'http://api.test', zidlKey: 'zk_1' }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
}

describe('capture tools', () => {
  it('shows the comment cursor for the Comment tool and the pin cursor for Pin bug', async () => {
    mount()
    await screen.findByRole('button', { name: 'Close panel' })

    act(() => opts.onComment?.())
    expect(screen.getByTestId('zidl-capture')).toHaveAttribute('data-capture-mode', 'comment')

    act(() => opts.onPinBug(false))
    expect(screen.queryByTestId('zidl-capture')).not.toBeInTheDocument()

    act(() => opts.onPinBug(true))
    expect(screen.getByTestId('zidl-capture')).toHaveAttribute('data-capture-mode', 'pin')
  })

  // The toolbar stays clickable while a tool is armed, so pressing the other
  // tool hands over and pressing the armed one puts it away.
  it('hands over between the tools and toggles the armed one off', async () => {
    mount()
    await screen.findByRole('button', { name: 'Close panel' })

    act(() => opts.onComment?.())
    act(() => opts.onPinBug(true))
    expect(screen.getByTestId('zidl-capture')).toHaveAttribute('data-capture-mode', 'pin')
    act(() => opts.onPinBug(true))
    expect(screen.queryByTestId('zidl-capture')).not.toBeInTheDocument()

    act(() => opts.onPinBug(true))
    act(() => opts.onComment?.())
    expect(screen.getByTestId('zidl-capture')).toHaveAttribute('data-capture-mode', 'comment')
    act(() => opts.onComment?.())
    expect(screen.queryByTestId('zidl-capture')).not.toBeInTheDocument()
  })

  it('lifts the draw layer level with the capture layer while armed, so its toolbar keeps the pointer', async () => {
    mount()
    await screen.findByRole('button', { name: 'Close panel' })
    const layer = screen.getByTestId('zidl-draw-layer')
    expect(layer.style.zIndex).toBe('')

    act(() => opts.onComment?.())
    expect(layer).toHaveClass('zidl-pinning')
    expect(layer.style.zIndex).toBe('2147480001')
    expect(layer.style.pointerEvents).toBe('none')
  })

  // Picking an element hides the panel and its drawers so nothing of the host
  // is covered; the toolbar is not marked and stays. Comment keeps the panel.
  it('hides the panel while Pin / Select is armed, and not for Comment', async () => {
    mount()
    const closeBtn = await screen.findByRole('button', { name: 'Close panel' })
    const panel = closeBtn.closest('[data-zidl-chrome]')
    expect(panel).not.toBeNull()
    expect(mounted).not.toHaveClass('zidl-revealing')

    act(() => opts.onPinBug(true))
    expect(mounted).toHaveClass('zidl-revealing')

    act(() => opts.onComment?.())
    expect(mounted).not.toHaveClass('zidl-revealing')

    act(() => opts.onPinBug(false))
    expect(mounted).not.toHaveClass('zidl-revealing')
  })

  // The toolbar centres in the room the panel leaves, and a dragged toolbar is
  // an offset from that centre, so the room must not change on collapse.
  it('keeps the toolbar where it is when the panel collapses and expands', async () => {
    mount()
    await screen.findByRole('button', { name: 'Close panel' })
    const layer = screen.getByTestId('zidl-draw-layer')
    const inset = () => layer.style.getPropertyValue('--zidl-panel-inset')
    const open = inset()
    expect(open).toBe('388px')

    await userEvent.click(screen.getByRole('button', { name: 'Collapse panel' }))
    expect(await screen.findByRole('button', { name: 'Expand panel' })).toBeInTheDocument()
    expect(inset()).toBe(open)

    await userEvent.click(screen.getByRole('button', { name: 'Expand panel' }))
    expect(inset()).toBe(open)
  })
})
