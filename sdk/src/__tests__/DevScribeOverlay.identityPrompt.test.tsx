import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as ent from '../hooks/useEntitlements'
import * as api from '../utils/api'
import * as boardApi from '../utils/boardApi'
import * as drawLayer from '../components/Excalidraw/hooks/useDrawLayer'
import { createSession } from '@common/session'
import { writeUiState } from '../utils/uiState'
import { writeActiveProject } from '@/utils/activeProject'
import { writeActiveTeam } from '@/utils/activeTeam'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'

type DrawOpts = Parameters<typeof drawLayer.useDrawLayer>[0]

const TEAM: api.TeamSummary = {
  id: 'tm_web',
  name: 'Web',
  createdBy: 'usr_ann',
  members: [{ id: 'usr_ann', name: 'Ann', role: 'owner' }],
  labels: [],
}

// jsdom does no layout and has no elementFromPoint, so the capture hit test is
// pointed straight at a stubbed host element whatever the click coordinates.
function hostTarget() {
  const el = document.createElement('button')
  el.id = 'target'
  el.textContent = 'Buy now'
  el.getBoundingClientRect = () => ({ left: 10, top: 20, width: 80, height: 30 }) as DOMRect
  document.body.appendChild(el)
  document.elementFromPoint = () => el
  return el
}

let opts: DrawOpts
beforeEach(() => {
  localStorage.clear()
  hostTarget()
  writeActiveProject({ id: 'p1', name: 'Proj', writeKey: 'wk1' })
  writeActiveTeam({ teamId: TEAM.id, meId: null })
  writeUiState({ open: true })
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([TEAM])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  vi.spyOn(boardApi, 'createPinComment').mockResolvedValue(undefined as never)
  // Excalidraw's toolbar cannot mount in jsdom; the tools reach the overlay
  // through these callbacks, so the test presses them directly.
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

// An options bag, not a positional default: mount(undefined) would take the
// default key back and quietly test the wrong thing.
function mount(over: { zidlKey?: string } = {}) {
  const { zidlKey } = { zidlKey: 'zk_1' as string | undefined, ...over }
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  shadowRoot.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: false, apiBase: 'http://api.test', zidlKey }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
}

/** Arm the comment tool, drop a mark, and post something. */
async function leaveAComment(text = 'this is off by a pixel') {
  await screen.findByRole('button', { name: 'Close panel' })
  act(() => opts.onComment?.())
  await userEvent.click(await screen.findByTestId('zidl-capture'))
  await userEvent.type(await screen.findByPlaceholderText('Add a comment…'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
}

const settings = () => screen.queryByRole('complementary', { name: 'Settings' })

describe('asking who is filing', () => {
  // A board full of comments by nobody is the thing this prevents.
  it('opens Settings on the identity select after a comment is filed by nobody', async () => {
    mount()
    await leaveAComment()

    await waitFor(() => expect(settings()).toBeInTheDocument())
    expect(screen.getByLabelText('You')).toHaveFocus()
    expect(screen.getByText(/pick your name/i)).toBeInTheDocument()
  })

  // Demo mode has no team and no account: there is no name to pick.
  it('stays out of the way with no zidl key', async () => {
    mount({ zidlKey: undefined })
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(settings()).not.toBeInTheDocument()
  })

  it('says nothing once a name is already picked', async () => {
    writeActiveTeam({ teamId: TEAM.id, meId: 'usr_ann' })
    mount()
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(settings()).not.toBeInTheDocument()
  })

  // Asked once a visit. Someone working through a page of comments must not be
  // interrupted at every one of them.
  it('asks once per page load, not per comment', async () => {
    mount()
    await leaveAComment('first')
    await waitFor(() => expect(settings()).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }))

    await leaveAComment('second')
    await new Promise((r) => setTimeout(r, 0))
    expect(settings()).not.toBeInTheDocument()
  })

  // Opening a drawer whose identity select is hidden would ask the reader to
  // pick from nothing.
  it('holds off when the team has nobody to pick', async () => {
    vi.spyOn(api, 'listTeams').mockResolvedValue([{ ...TEAM, members: [] }])
    mount()
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(settings()).not.toBeInTheDocument()
  })
})
