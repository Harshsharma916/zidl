import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as boardApi from '@/utils/boardApi'
import { createSession, createTask } from '@common/session'
import * as ent from '../hooks/useEntitlements'
import * as api from '../utils/api'
import { readUiState, writeUiState } from '../utils/uiState'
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
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({
    plan: 'builder',
    features: ['annotate', 'pin-bug', 'share'],
  })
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

describe('collapsible panel rail', () => {
  it('collapses the open panel to an icon rail with the tabs', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Collapse panel' }))

    // The rail shows an expand affordance and the tabs as icon buttons…
    expect(screen.getByRole('button', { name: 'Expand panel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tasks' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notes' })).toBeInTheDocument()
    // …and the full-panel header is gone while collapsed. Settings is the probe
    // because it only exists in the expanded header; this used to be Share,
    // which now never renders at all and so proved nothing.
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()
  })

  it('clicking a rail tab icon expands the panel and switches to that tab', async () => {
    writeUiState({ open: true, collapsed: true, tab: 'tasks' })
    mount()

    await userEvent.click(await screen.findByRole('button', { name: 'Notes' }))

    // Expanded (the header is back) and on the Notes tab (composer visible).
    expect(await screen.findByPlaceholderText('Add a note…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })

  it('clicking the rail\'s Chat button closes the drawer and brings the chat forward', async () => {
    writeUiState({ open: true, collapsed: true, tab: 'tasks', drawer: true })
    mount()

    await userEvent.click(await screen.findByRole('button', { name: 'AI chat' }))

    expect(await screen.findByTestId('zidl-chat-empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument()
  })

  it('shows the open-task count on the Tasks rail icon', async () => {
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [createTask({ route: '/', title: 'x', severity: 'high' })]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    writeUiState({ open: true, collapsed: true })
    mount()

    // The count populates after the async task load, so wait for it.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Tasks' })).toHaveTextContent('1'),
    )
  })

  it('round-trips collapsed through uiState', () => {
    expect(readUiState().collapsed).toBe(false)
    writeUiState({ collapsed: true })
    expect(readUiState().collapsed).toBe(true)
  })
})

describe('toolbar keeps clear of the panel', () => {
  const inset = () => screen.getByTestId('zidl-draw-layer').style.getPropertyValue('--zidl-panel-inset')

  // Collapsing keeps the open panel's room, so the toolbar does not move.
  it('reserves the open panel whether collapsed or not, and nothing when closed', async () => {
    mount()
    expect(inset()).toBe('0px')
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(inset()).toBe('388px')
    await userEvent.click(screen.getByRole('button', { name: 'Collapse panel' }))
    expect(inset()).toBe('388px')
  })
})

describe('panel width', () => {
  const panel = () => screen.getByRole('separator', { name: 'Resize panel' }).closest('aside') as HTMLElement

  it('widens from its left edge and remembers the width', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(panel().style.width).toBe('380px')

    const grip = screen.getByRole('separator', { name: 'Resize panel' })
    grip.focus()
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(panel().style.width).toBe('428px')
    expect(readUiState().panelWidth).toBe(428)
  })

  it('never narrows past the default, nor widens past the room the page needs', async () => {
    writeUiState({ panelWidth: 5000 })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    // jsdom's window is 1024 wide; the page keeps 160px of it.
    expect(panel().style.width).toBe('864px')

    const grip = screen.getByRole('separator', { name: 'Resize panel' })
    grip.focus()
    for (let i = 0; i < 30; i++) await userEvent.keyboard('{ArrowRight}')
    expect(panel().style.width).toBe('380px')
  })

  it('goes back to the default on a double-click', async () => {
    writeUiState({ panelWidth: 600 })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(panel().style.width).toBe('600px')
    await userEvent.dblClick(screen.getByRole('separator', { name: 'Resize panel' }))
    expect(panel().style.width).toBe('380px')
    expect(readUiState().panelWidth).toBe(380)
  })
})
