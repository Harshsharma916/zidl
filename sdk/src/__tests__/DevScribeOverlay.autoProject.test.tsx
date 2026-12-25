import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { writeUiState } from '@/utils/uiState'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import * as ent from '@/hooks/useEntitlements'
import { __resetForTests } from '@/utils/ensureProject'
import { createSession } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { readActiveProject } from '@/utils/activeProject'

const MADE = { id: 'p_new', name: 'localhost:3000', writeKey: 'wk', teamId: null }

beforeEach(() => {
  localStorage.clear()
  // These tests work the task list, which is now behind the drawer.
  writeUiState({ drawer: true })
  __resetForTests()
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
  vi.spyOn(api, 'createProject').mockResolvedValue(MADE)
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  vi.spyOn(boardApi, 'createTask').mockImplementation(async (_b, _k, _p, t) => t)
  vi.spyOn(boardApi, 'createNote').mockImplementation(async (_b, _k, _p, n) => n)
})
afterEach(() => vi.restoreAllMocks())

function renderOverlay() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  document.body.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: true, apiBase: 'http://api.test', zidlKey: 'zk_1' }}
      shadowRoot={shadowRoot}
      container={container}
    />,
    { container },
  )
}

async function addNote(text: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
  await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
  await userEvent.type(await screen.findByPlaceholderText('Add a note…'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
}

describe('first capture with no project', () => {
  it('creates a host-named project and files the note on it once it hydrates', async () => {
    renderOverlay()
    await addNote('looks off')

    await waitFor(() =>
      expect(boardApi.createNote).toHaveBeenCalledWith(
        'http://api.test', 'zk_1', 'p_new', expect.objectContaining({ text: 'looks off' }),
      ),
    )
    expect(api.createProject).toHaveBeenCalledTimes(1)
    expect(api.createProject).toHaveBeenCalledWith('http://api.test', 'zk_1', new URL(window.location.href).host)
    expect(await screen.findByText('Created project localhost:3000')).toBeInTheDocument()
    expect(readActiveProject()!.id).toBe('p_new')
  })

  it('saves a new task onto the created project', async () => {
    renderOverlay()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'New task' }))
    await userEvent.type(await screen.findByPlaceholderText('Short summary of the task'), 'First one')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(boardApi.createTask).toHaveBeenCalledWith(
        'http://api.test', 'zk_1', 'p_new', expect.objectContaining({ title: 'First one' }),
      ),
    )
    expect(api.createProject).toHaveBeenCalledTimes(1)
  })

  it('says so, and writes nothing, when the project cannot be created', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValue(new Error('down'))
    renderOverlay()
    await addNote('lost?')

    expect(await screen.findByText('Could not create a project')).toBeInTheDocument()
    expect(boardApi.createNote).not.toHaveBeenCalled()
  })

  it('leaves pin-bug unlocked with no project, since the pin creates one', async () => {
    vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
    renderOverlay()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    const gating = await screen.findByTestId('zidl-gating')
    expect(gating.getAttribute('data-pinbug-locked')).toBe('false')
  })
})
