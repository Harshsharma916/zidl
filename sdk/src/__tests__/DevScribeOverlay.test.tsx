import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import { writeUiState } from '@/utils/uiState'
import { createSession } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import type { ZidlConfig } from '../utils/config'
import { writeActiveProject } from '@/utils/activeProject'
import { writeSlice } from '@/utils/store'
import { readUiState } from '@/utils/uiState'
import { readThemeMode } from '@/components/DevScribePanel/utils/theme'

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

beforeEach(async () => {
  localStorage.clear()
  // These tests work the task list, which is now behind the drawer.
  writeUiState({ drawer: true })
  writeActiveProject(PROJECT)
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

function renderOverlay(config: ZidlConfig) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  // The render container is a sibling of the shadow host, not nested inside the
  // real shadow root: dom-testing-library's queries don't pierce shadow
  // boundaries, and this is what Settings (and any other getContainer={()
  // => container} modal) portals into — same pattern as
  // DevScribeOverlay.recorder.test.tsx's mount().
  const container = document.createElement('div')
  document.body.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ apiBase: 'http://api.test', zidlKey: 'zk_1', ...config }}
      shadowRoot={shadowRoot}
      container={container}
    />,
    { container },
  )
  return { host }
}

describe('DevScribeOverlay', () => {
  it('toggles the panel and adds a note that lands on the board', async () => {
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    await userEvent.type(await screen.findByPlaceholderText('Add a note…'), 'looks off')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))

    expect(await screen.findByText('looks off')).toBeInTheDocument()
    expect(boardApi.createNote).toHaveBeenCalledWith(
      'http://api.test',
      'zk_1',
      'p1',
      expect.objectContaining({ text: 'looks off' }),
    )
  })

  it('toggles the panel theme from the Settings drawer, flipping the host data-theme', async () => {
    writeSlice('theme', null)
    const { host } = renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(host.getAttribute('data-theme')).toBe('light')

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await userEvent.click(await screen.findByRole('radio', { name: 'Dark' }))
    expect(host.getAttribute('data-theme')).toBe('dark')
    expect(readThemeMode()).toBe('dark')
  })

  it('opens Settings as a drawer beside the panel, leaving the toolbar where it is', async () => {
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    const gear = screen.getByRole('button', { name: 'Settings' })
    const inset = () => screen.getByTestId('zidl-draw-layer').style.getPropertyValue('--zidl-panel-inset')
    const before = inset()

    await userEvent.click(gear)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'Settings' })).toHaveStyle({ right: '380px' })
    expect(inset()).toBe(before)

    // The gear toggles it away; the close button does too.
    await userEvent.click(gear)
    expect(screen.queryByRole('complementary', { name: 'Settings' })).toBeNull()
    await userEvent.click(gear)
    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }))
    expect(screen.queryByRole('complementary', { name: 'Settings' })).toBeNull()
    expect(inset()).toBe(before)
  })

  it('restores the panel open on the saved tab', async () => {
    writeSlice('ui', { open: true, tab: 'notes', drawer: true })
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    // Panel is open on Notes with no click: the note composer is on screen.
    expect(await screen.findByPlaceholderText('Add a note…')).toBeInTheDocument()
  })

  it('persists the panel open state and the active tab', async () => {
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))

    const saved = readUiState()
    expect(saved.open).toBe(true)
    expect(saved.tab).toBe('notes')
    expect(saved.drawer).toBe(true)
  })

  it('persists the tucked launcher', async () => {
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Hide Zidl' }))

    expect(readUiState().tucked).toBe(true)
  })

  it('restores the launcher tucked, so a reload does not undo hiding it', async () => {
    writeSlice('ui', { tucked: true })
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    // Tucked: the launcher offers "Show Zidl" and its dismiss (×) sibling is gone,
    // rather than coming back as the full "Zidl" button.
    expect(screen.getByRole('button', { name: 'Show Zidl' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hide Zidl' })).not.toBeInTheDocument()

    // …and clicking it opens the panel and clears the hidden state, so getting
    // back to work costs one click rather than two.
    await userEvent.click(screen.getByRole('button', { name: 'Show Zidl' }))
    expect(screen.getByRole('button', { name: 'Close panel' })).toBeInTheDocument()
    expect(readUiState().tucked).toBe(false)
  })

  // The phase drives which of the three tucked positions the CSS puts it in.
  // Reported as an attribute so it is assertable without reaching into hashed
  // CSS-module class names.
  it('restores a tucked launcher fully off screen, not as a sliver', () => {
    writeSlice('ui', { tucked: true })
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    expect(screen.getByTestId('zidl-launcher')).toHaveAttribute(
      'data-launcher-phase',
      'gone',
    )
  })

  it('parks the launcher at the sliver for a moment when it is dismissed', async () => {
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Hide Zidl' }))

    expect(screen.getByTestId('zidl-launcher')).toHaveAttribute(
      'data-launcher-phase',
      'parking',
    )
  })

  it('explains the hot corner when the launcher is dismissed', async () => {
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    expect(screen.queryByTestId('zidl-tuck-hint')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide Zidl' }))

    expect(screen.getByTestId('zidl-tuck-hint')).toHaveTextContent(
      /hover the bottom-right corner for a second/i,
    )
  })

  // The corner is a lie on touch: there the sliver stays put and the hint would
  // point at a gesture the reader does not have.
  it('offers no hot-corner hint on a device that cannot hover', async () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) =>
      ({ ...real(q), matches: q === '(hover: none)' })) as typeof window.matchMedia
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Hide Zidl' }))

    expect(screen.queryByTestId('zidl-tuck-hint')).not.toBeInTheDocument()
    window.matchMedia = real
  })

  it('drops the hint once the launcher is back', async () => {
    writeSlice('ui', null)
    renderOverlay({ env: 'development', force: false, commit: 'sha1' })

    await userEvent.click(screen.getByRole('button', { name: 'Hide Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Show Zidl' }))

    expect(screen.queryByTestId('zidl-tuck-hint')).not.toBeInTheDocument()
  })

  it('opens an unpinned task draft in the drawer', async () => {
    renderOverlay({ env: 'development', force: true })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'New task' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByRole('complementary', { name: 'New task' })).toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'No pin')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    // Saved, listed, and putting no dot on the page.
    expect(await screen.findByText('No pin')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-pin-marker')).not.toBeInTheDocument()
  })
})
