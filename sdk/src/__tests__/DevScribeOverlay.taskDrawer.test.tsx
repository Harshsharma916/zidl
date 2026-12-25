import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { writeUiState } from '@/utils/uiState'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Step } from '@common/session'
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
  document.getElementById('elsewhere')?.remove()
  vi.restoreAllMocks()
})

// The overlay renders into a `#zidl-root` container in the light DOM so that
// Testing Library can reach it and antd's popups land in the same tree they do
// in production — a real ShadowRoot is still passed through for the toolbar.
function renderOverlay() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  container.id = 'zidl-root'
  document.body.appendChild(container)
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
    { container },
  )
}

/** A button on the host page, outside the overlay entirely. */
function hostButton() {
  const el = document.createElement('button')
  el.id = 'elsewhere'
  el.textContent = 'Host page'
  document.body.appendChild(el)
  return el
}

const step: Step = {
  id: 's1',
  t: 1,
  tabId: 'tab-a',
  kind: 'click',
  label: 'Clicked Buy now',
  url: 'http://localhost:3000/',
  route: '/',
  viewContext: '',
}

/** A card opens its task in the drawer, where its steps are listed. */
async function openTask(title: string) {
  await userEvent.click(screen.getByText(title))
  await waitFor(() => expect(screen.getByText('Clicked Buy now')).toBeInTheDocument())
}

async function openPanelWithOpenTask(title = 'Cart total wrong', extra: string[] = []) {
  const task = { ...createTask({ route: '/', title }), steps: [step] }
  const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
  seeded.tasks = [task, ...extra.map((t) => createTask({ route: '/', title: t }))]
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
  renderOverlay()
  await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
  await waitFor(() => expect(screen.getByText(title)).toBeInTheDocument())
  await openTask(title)
  return task
}

describe('DevScribeOverlay task drawer', () => {
  it('opens the task beside the panel, with its steps and fields', async () => {
    await openPanelWithOpenTask()

    const drawer = screen.getByRole('complementary', { name: 'Task' })
    expect(within(drawer).getByDisplayValue('Cart total wrong')).toBeInTheDocument()
    expect(within(drawer).getByText('Clicked Buy now')).toBeInTheDocument()
  })

  // The drawer used to keep its own copy, so the step stayed on screen and the
  // next Save wrote it back.
  it('drops a deleted step from the open task, and Save does not bring it back', async () => {
    await openPanelWithOpenTask()
    const drawer = screen.getByRole('complementary', { name: 'Task' })

    await userEvent.click(within(drawer).getByRole('button', { name: /Delete step \d+/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(within(drawer).queryByText('Clicked Buy now')).not.toBeInTheDocument())

    await userEvent.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(boardApi.updateTask).toHaveBeenCalledTimes(2))
    expect(vi.mocked(boardApi.updateTask).mock.calls[1][3].steps).toEqual([])
  })

  // The drawer is the disclosure now, so a press outside the card — which is
  // every press in the drawer itself — must not put it away.
  it('stays open while the click lands elsewhere', async () => {
    await openPanelWithOpenTask()

    await userEvent.click(hostButton())
    await userEvent.click(screen.getByRole('img', { name: 'Zidl' }))

    expect(screen.getByText('Clicked Buy now')).toBeInTheDocument()
  })

  it('closes from its header, and by clicking the open task again', async () => {
    await openPanelWithOpenTask()

    await userEvent.click(screen.getByRole('button', { name: 'Close task' }))
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Task' })).toBeNull(),
    )

    await openTask('Cart total wrong')
    await userEvent.click(screen.getByText('Cart total wrong'))
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Task' })).toBeNull(),
    )
  })

  // Two tasks share one drawer, so the fields must follow the card just clicked
  // — and each task's unsaved edit has to survive the trip to the other one.
  it('swaps tasks in place, keeping each one\'s unsaved edit', async () => {
    await openPanelWithOpenTask('Cart total wrong', ['Logo overlaps nav'])
    const title = () => screen.getByPlaceholderText('Short summary of the task')

    await userEvent.clear(title())
    await userEvent.type(title(), 'Cart total wrong — discount')

    await userEvent.click(screen.getByText('Logo overlaps nav'))
    await waitFor(() => expect(title()).toHaveValue('Logo overlaps nav'))
    await userEvent.type(title(), ' on mobile')

    // Back to the first — its card still carries the SAVED title, since the
    // edit has not been saved — and its own draft is what the drawer shows.
    await userEvent.click(screen.getByText('Cart total wrong'))
    await waitFor(() => expect(title()).toHaveValue('Cart total wrong — discount'))

    await userEvent.click(screen.getByText('Logo overlaps nav'))
    await waitFor(() => expect(title()).toHaveValue('Logo overlaps nav on mobile'))
  })

  it('discards a draft when the drawer is closed, keeping the saved task', async () => {
    await openPanelWithOpenTask()
    const title = () => screen.getByPlaceholderText('Short summary of the task')
    await userEvent.type(title(), ' — edited')

    await userEvent.click(screen.getByRole('button', { name: 'Close task' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }))

    await openTask('Cart total wrong')
    expect(title()).toHaveValue('Cart total wrong')
  })

  it('opening a task closes Settings, and opening Settings closes the task', async () => {
    await openPanelWithOpenTask()

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByRole('complementary', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Task' })).toBeNull()

    await openTask('Cart total wrong')
    expect(screen.queryByRole('complementary', { name: 'Settings' })).toBeNull()
  })
})
