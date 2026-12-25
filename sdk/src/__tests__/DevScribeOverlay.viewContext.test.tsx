import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import { createSession, createTask } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import type { ZidlConfig } from '../utils/config'
import { writeActiveProject } from '@/utils/activeProject'

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

beforeEach(async () => {
  localStorage.clear()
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
  document.body.querySelectorAll('.host-modal').forEach((n) => n.remove())
  document.getElementById('target')?.remove()
  vi.restoreAllMocks()
})

// The element the pins anchor to. A pin only renders once its element is on
// screen and measurable, and jsdom does no layout, so the box is stubbed.
function hostTarget() {
  const el = document.createElement('div')
  el.id = 'target'
  el.getBoundingClientRect = () =>
    ({ left: 100, top: 200, width: 40, height: 20 }) as DOMRect
  document.body.appendChild(el)
  return el
}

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

function openHostModal(label: string) {
  const el = document.createElement('div')
  el.className = 'host-modal'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', label)
  document.body.appendChild(el)
  return el
}

const pinnedTask = (over: { viewContext?: string } = {}) =>
  createTask({
    route: '/',
    title: 'Broken thing',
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
      ...over,
    },
  })

// End-to-end through the real overlay: the view context must actually be wired
// from the host DOM into the marker layer, not just correct in isolation.
describe('DevScribeOverlay view-context scoping', () => {
  it('hides a base-page pin when a host modal opens, and restores it on close', async () => {
    hostTarget()
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [pinnedTask()]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    renderOverlay()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() =>
      expect(screen.getAllByTestId('zidl-pin-marker')).toHaveLength(1),
    )

    let modal!: HTMLElement
    act(() => {
      modal = openHostModal('Edit profile')
    })
    await waitFor(() => expect(screen.queryByTestId('zidl-pin-marker')).toBeNull())

    act(() => {
      modal.remove()
    })
    await waitFor(() =>
      expect(screen.getAllByTestId('zidl-pin-marker')).toHaveLength(1),
    )
  })

  it('shows a modal pin only while that same modal is open', async () => {
    hostTarget()
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [pinnedTask({ viewContext: 'label:Edit profile' })]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    renderOverlay()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    // Base page: nothing to show.
    await waitFor(() => expect(screen.queryByTestId('zidl-pin-layer')).toBeNull())

    // A different modal on the same route: still nothing.
    let other!: HTMLElement
    act(() => {
      other = openHostModal('Delete account')
    })
    await waitFor(() => expect(screen.queryByTestId('zidl-pin-marker')).toBeNull())
    act(() => {
      other.remove()
    })

    // The modal it was pinned in: the marker comes back.
    act(() => {
      openHostModal('Edit profile')
    })
    await waitFor(() =>
      expect(screen.getAllByTestId('zidl-pin-marker')).toHaveLength(1),
    )
  })
})
