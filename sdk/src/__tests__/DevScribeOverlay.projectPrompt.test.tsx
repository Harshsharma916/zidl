import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  writeActiveProject(null)
  writeActiveTeam({ teamId: TEAM.id, meId: 'usr_ann' })
  writeUiState({ open: true })
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([TEAM])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  vi.spyOn(boardApi, 'createPinComment').mockResolvedValue(undefined as never)
  vi.spyOn(api, 'createProject').mockResolvedValue({ id: 'p_new', name: 'Host', writeKey: 'wk' })
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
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
  // AntdProvider points getPopupContainer at this container, so dropdowns and
  // other popups land in the shadow tree where `screen` cannot see them.
  return container
}

/** Arm the comment tool, drop a mark, and post something. */
async function leaveAComment(text = 'this is off by a pixel') {
  await screen.findByRole('button', { name: 'Close panel' })
  act(() => opts.onComment?.())
  await userEvent.click(await screen.findByTestId('zidl-capture'))
  await userEvent.type(await screen.findByPlaceholderText('Add a comment…'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
}

const asked = () => screen.queryByText(/pick a project/i)

describe('choosing a project', () => {
  // An account with projects already has an answer to "where does this go?" —
  // it just has not been given. Guessing on the reader's behalf is how boards
  // end up with a second project nobody meant to make.
  it('creates nothing when the account has some and none is active', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([{ id: 'p1', name: 'Shop', writeKey: 'wk' }])
    mount()
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(api.createProject).not.toHaveBeenCalled()
    // The comment is not lost: it waits for an answer. The ask itself, and
    // the ringed picker, are covered where they are rendered.
    expect(boardApi.createPinComment).not.toHaveBeenCalled()
  })

  it('rings the picker and says why', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([{ id: 'p1', name: 'Shop', writeKey: 'wk' }])
    mount()
    await leaveAComment()

    expect(await screen.findByText(/pick a project/i)).toBeInTheDocument()
    const picker = screen.getByRole('button', { name: /select project/i })
    expect(picker).toHaveAttribute('data-asking', 'true')
    await waitFor(() => expect(picker).toHaveFocus())
  })

  it('stops asking once a project is chosen', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([{ id: 'p1', name: 'Shop', writeKey: 'wk' }])
    const popups = mount()
    await leaveAComment()
    await screen.findByText(/pick a project/i)

    // The comment tool is still armed and its capture layer sits over the
    // header, so put it away before reaching for the picker underneath.
    act(() => opts.onComment?.())
    // fireEvent, not userEvent: the overlay's capture layer sits over the
    // header, and userEvent refuses to click through it. jsdom does no hit
    // testing, so dispatching straight at the trigger is the honest stand-in.
    fireEvent.click(screen.getByRole('button', { name: /select project/i }))
    await userEvent.click(await within(popups).findByText('Shop'))

    await waitFor(() => expect(asked()).not.toBeInTheDocument())
  })

  // An empty account has nothing to pick from: creating one is the only move,
  // and asking would be theatre.
  it('creates one silently when the account has none', async () => {
    mount()
    await leaveAComment()

    await waitFor(() => expect(api.createProject).toHaveBeenCalled())
    expect(asked()).not.toBeInTheDocument()
  })

  // A failed listing is not an empty account. Creating on a blip would leave
  // a duplicate project behind every time the network hiccuped.
  it('neither asks nor creates while the listing has not settled', async () => {
    vi.mocked(api.listProjects).mockRejectedValue(new Error('offline'))
    mount()
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(api.createProject).not.toHaveBeenCalled()
    expect(asked()).not.toBeInTheDocument()
  })

  it('says nothing in demo mode', async () => {
    mount({ zidlKey: undefined })
    await leaveAComment()

    await new Promise((r) => setTimeout(r, 0))
    expect(asked()).not.toBeInTheDocument()
  })
})
