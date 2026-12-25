import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { writeUiState } from '@/utils/uiState'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import { createSession, createTask } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { writeActiveProject } from '@/utils/activeProject'

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

beforeEach(async () => {
  localStorage.clear()
  // These tests work the task list, which is now behind the drawer.
  writeUiState({ drawer: true })
  sessionStorage.clear()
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
afterEach(() => {
  document.getElementById('target')?.remove()
  vi.restoreAllMocks()
})

function renderOverlay() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  shadowRoot.appendChild(container)
  render(
    <DevScribeOverlay
      config={{
        env: 'development',
        force: false,
        commit: 'sha1',
        apiBase: 'http://api.test',
        zidlKey: 'zk_1',
      }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
}

function hostTarget() {
  const el = document.createElement('div')
  el.id = 'target'
  el.getBoundingClientRect = () =>
    ({ left: 100, top: 200, width: 40, height: 20 }) as DOMRect
  el.scrollIntoView = () => {}
  document.body.appendChild(el)
  return el
}

const pinnedTask = (title: string) =>
  createTask({
    route: '/',
    title,
    pin: {
      locator: '',
      locatorMethod: '',
      cssPath: '#target',
      offsetXNorm: 0.5,
      offsetYNorm: 0.5,
      xNorm: 0.5,
      yNorm: 0.5,
      captureW: 1000,
      captureH: 800,
    },
  })

// End-to-end: the panel's selection and the pin on the page have to agree, and
// the only thing joining them is the id the overlay hands to the marker layer.
// PinMarkers can be right about the prop and the page still show nothing.
describe('DevScribeOverlay selected pin', () => {
  it('emphasises the pin of the task clicked in the panel, and releases it again', async () => {
    hostTarget()
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [pinnedTask('Broken thing')]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    renderOverlay()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    await waitFor(() => expect(screen.getByTestId('zidl-pin-marker')).toBeInTheDocument())
    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBeUndefined()

    await userEvent.click(screen.getByText('Broken thing'))

    await waitFor(() =>
      expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBe('true'),
    )

    // Clicking the same card again clears the selection — the pin follows.
    await userEvent.click(screen.getByText('Broken thing'))

    await waitFor(() =>
      expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBeUndefined(),
    )
  })
})
