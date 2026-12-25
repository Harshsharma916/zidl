import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { writeUiState } from '@/utils/uiState'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import { createSession, createTask, type Pin } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { writeActiveProject } from '@/utils/activeProject'

// The recorder strip only renders once draw mode is on, and `drawing` reverts
// to false the moment Excalidraw fails to load — which it always does in
// jsdom. Stubbing the loader is what lets draw mode actually stay engaged for
// the recorder-attach test below, the same way DevScribeOverlay.recorder.test.tsx
// does it.
const mountHandle = {
  setActiveTool: vi.fn(),
  loadScene: vi.fn(),
  setScroll: vi.fn(),
  resetToolbar: vi.fn(),
  setInteracting: vi.fn(),
  setToolSelectable: vi.fn(),
  setPinBugMode: vi.fn(),
  setPinBugLocked: vi.fn(),
  setHidden: vi.fn(),
  destroy: vi.fn(),
}
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount: vi.fn(() => mountHandle) })),
}))

/** A host-page button, outside the overlay, for the recorder to capture. */
function hostButton(name: string) {
  const el = document.createElement('button')
  el.setAttribute('aria-label', name)
  document.body.appendChild(el)
  return el
}

/** Click a host element and let the recorder's 300ms flush land. */
async function clickAndFlush(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 400))
  })
}

// A host element to pin, with a stubbed rect — jsdom does no layout. jsdom also
// doesn't implement elementFromPoint at all, so captureMark's hit test is
// stubbed to resolve straight to this element regardless of click coordinates.
function hostTarget() {
  const el = document.createElement('button')
  el.id = 'target'
  el.textContent = 'Buy now'
  el.getBoundingClientRect = () => ({ left: 10, top: 20, width: 80, height: 30 }) as DOMRect
  document.body.appendChild(el)
  document.elementFromPoint = () => el
  return el
}

/** A pin pointing at an element that is not on this page. */
function stalePin(over: Partial<Pin> = {}): Pin {
  return {
    locator: '#stale',
    locatorMethod: 'css',
    cssPath: '#stale',
    xNorm: 0.5,
    yNorm: 0.5,
    captureW: 1024,
    captureH: 768,
    scrollX: 0,
    scrollY: 0,
    offsetXNorm: 0.5,
    offsetYNorm: 0.5,
    viewContext: '',
    ...over,
  }
}

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

function mount() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const shadowRoot = container.attachShadow({ mode: 'open' })
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: true, apiBase: 'http://api.test', zidlKey: 'zk_1' }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
  return { container }
}

beforeEach(async () => {
  document.body.innerHTML = ''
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

const openNewTask = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'New task' }))
}

const startRecording = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'Start recording' }))

describe('pinning from the task modal', () => {
  it('keeps the draft through arming, capture, and return', async () => {
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await openNewTask()

    await userEvent.type(
      screen.getByPlaceholderText('Short summary of the task'),
      'Checkout is wrong',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))

    // The modal is out of the way but NOT unmounted — the draft lives in its
    // own useState, so unmounting would discard everything typed.
    await waitFor(() => expect(screen.getByTestId('zidl-capture')).toBeInTheDocument())

    await userEvent.click(screen.getByTestId('zidl-capture'))

    await waitFor(() =>
      expect(screen.getByPlaceholderText('Short summary of the task')).toHaveValue(
        'Checkout is wrong',
      ),
    )
  })

  // The bug this exists to prevent: capture setting pendingMark would stack a
  // second, empty modal on top of the draft.
  it('opens no second modal when capturing for a draft', async () => {
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await openNewTask()
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))
    await userEvent.click(screen.getByTestId('zidl-capture'))

    await waitFor(() =>
      expect(screen.getAllByPlaceholderText('Short summary of the task')).toHaveLength(1),
    )
  })

  it('saves the pin, and the task then draws a marker', async () => {
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await openNewTask()
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'Pinned one')
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))
    await userEvent.click(screen.getByTestId('zidl-capture'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByTestId('zidl-pin-marker')).toBeInTheDocument())
  })

  it('restores the modal with the draft intact when capture is cancelled', async () => {
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await openNewTask()
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'Still here')
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))
    await waitFor(() => expect(screen.getByTestId('zidl-capture')).toBeInTheDocument())

    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByTestId('zidl-capture')).not.toBeInTheDocument())
    expect(screen.getByPlaceholderText('Short summary of the task')).toHaveValue('Still here')
  })

  it('reads as re-pinning once the task has a pin', async () => {
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await openNewTask()
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))
    await userEvent.click(screen.getByTestId('zidl-capture'))
    expect(await screen.findByRole('button', { name: 'Re-pin element' })).toBeInTheDocument()
  })

  // Re-pinning REPLACES the pin. The edit path used
  // to spread the task and drop the new mark on the floor, so the task list
  // updated, Save reported success, and the marker never moved.
  it('replaces the pin of a task that already has one, and the marker moves', async () => {
    const task = createTask({ route: '/elsewhere', title: 'Stale pin' })
    task.pin = stalePin()
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [task]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    hostTarget()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    // Nothing points at it yet: the pinned element is not on this page.
    expect(screen.queryByTestId('zidl-pin-marker')).not.toBeInTheDocument()

    await userEvent.click(await screen.findByText('Stale pin'))
    await userEvent.click(await screen.findByRole('button', { name: 'Re-pin element' }))
    await userEvent.click(screen.getByTestId('zidl-capture'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(boardApi.updateTask).toHaveBeenCalledWith(
        'http://api.test',
        'zk_1',
        'p1',
        expect.objectContaining({
          id: task.id,
          pin: expect.objectContaining({ cssPath: '#target' }),
          // The route follows the new mark, or the marker would be scoped to
          // the surface the OLD element lived on.
          route: '/',
        }),
      )
    })
    await waitFor(() => expect(screen.getByTestId('zidl-pin-marker')).toBeInTheDocument())
  })

  // A task composed from the panel and pinned via the modal is exactly as
  // "newly pinned" as one pinned from the toolbar — the mark just arrives as
  // draftMark instead of pendingMark. The recorder-attach guard has to treat
  // both the same, or a take running while the tester writes a panel task is
  // silently dropped the moment they give it a pin.
  it('attaches an in-progress recording to a panel-composed task once it is pinned', async () => {
    hostTarget()
    const buyButton = hostButton('Buy now')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await startRecording()
    await clickAndFlush(buyButton)

    await openNewTask()
    await userEvent.type(
      screen.getByPlaceholderText('Short summary of the task'),
      'Pin then attach',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Pin element' }))
    await userEvent.click(screen.getByTestId('zidl-capture'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => {
      const call = vi
        .mocked(boardApi.updateTask)
        .mock.calls.find(([, , , t]) => t.title === 'Pin then attach')
      expect(call?.[3].steps?.length ?? 0).toBeGreaterThan(0)
    })
  })
})
