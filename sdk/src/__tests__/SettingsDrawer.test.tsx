import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsDrawer, type SettingsDrawerProps } from '@/components/DevScribePanel/modules/Settings'
import * as api from '@/utils/api'

const teams: api.TeamSummary[] = [
  { id: 'tm_personal', name: 'Personal', createdBy: 'usr_ann', members: [], labels: [] },
  {
    id: 'tm_web',
    name: 'Web',
    createdBy: 'usr_ann',
    members: [
      { id: 'usr_ann', name: 'Ann', role: 'owner' },
      // A member who never set a name. The server has already masked their
      // address into this — no raw email reaches the client.
      { id: 'usr_bo', name: 'bo•••', role: 'member' },
    ],
    labels: [],
  },
]

function setup(over: Record<string, unknown> = {}) {
  const props = {
    onClose: vi.fn(),
    right: 380,
    mode: 'light' as const,
    onModeChange: vi.fn(),
    teams,
    teamId: 'tm_web',
    onTeamChange: vi.fn(),
    members: teams[1].members,
    meId: null,
    onMeChange: vi.fn(),
    teamsAvailable: true,
    apiBase: 'http://api.test',
    zidlKey: 'zk_a',
    ...over,
  }
  render(<SettingsDrawer {...(props as unknown as SettingsDrawerProps)} />)
  return props
}

afterEach(() => vi.restoreAllMocks())

describe('SettingsDrawer', () => {
  it('is a side region with its own scroller, not a modal', () => {
    setup()
    expect(screen.queryByRole('dialog')).toBeNull()
    const region = screen.getByRole('complementary', { name: 'Settings' })
    expect(region).toHaveStyle({ right: '380px' })
    expect(screen.getByTestId('zidl-drawer-body')).toBeInTheDocument()
  })

  it('closes, and offers no collapse', async () => {
    const props = setup()
    expect(screen.queryByRole('button', { name: /collapse/i })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }))
    expect(props.onClose).toHaveBeenCalled()
  })

  it('switches the theme', async () => {
    const props = setup()
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(props.onModeChange).toHaveBeenCalledWith('dark')
  })

  it('lists the teams and reports a switch', async () => {
    const props = setup()
    await userEvent.click(screen.getByLabelText('Team'))
    await userEvent.click(await screen.findByTitle('Personal'))
    expect(props.onTeamChange).toHaveBeenCalledWith('tm_personal')
  })

  // The client renders whatever display name the server resolved. It must not
  // reconstruct one from an address, because it is never sent one.
  it('shows the server-resolved display name for a member with no name', async () => {
    setup()
    await userEvent.click(screen.getByLabelText('You'))
    const masked = await screen.findByTitle('bo•••')
    expect(masked).toBeInTheDocument()
    expect(screen.queryByText(/@/)).not.toBeInTheDocument()
  })

  it('reports who the tester says they are', async () => {
    const props = setup()
    await userEvent.click(screen.getByLabelText('You'))
    await userEvent.click(await screen.findByTitle('Ann'))
    expect(props.onMeChange).toHaveBeenCalledWith('usr_ann')
  })

  // Teams are a network feature; their absence must not read as an
  // empty team you belong to.
  it('says teams are unavailable and hides the identity select when the fetch failed', () => {
    setup({ teamsAvailable: false, teams: [], teamId: null, members: [] })
    expect(screen.getByText(/unavailable/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('You')).not.toBeInTheDocument()
  })

  // A reachable team with no member rows is still nobody to pick from, and an
  // empty dropdown reads as "nobody is on your team".
  it('hides the identity select when the team has no members', () => {
    setup({ teamId: 'tm_personal', members: [] })
    expect(screen.getByLabelText('Team')).toBeInTheDocument()
    expect(screen.queryByLabelText('You')).not.toBeInTheDocument()
  })

  // ConnectModelCard mounts here as an opaque slot; the modal
  // itself only owns the label and layout around it.
  it('renders a passed aiSection under its own "AI model" label', () => {
    setup({ aiSection: <div data-testid="ai-section-content">Connect a model</div> })
    expect(screen.getByText('AI model')).toBeInTheDocument()
    expect(screen.getByTestId('ai-section-content')).toBeInTheDocument()
  })

  // Opened because a pin was filed with nobody named: land on the select that
  // asks, and say why the drawer appeared at all.
  describe('opened to ask who you are', () => {
    it('focuses the identity select and explains itself', () => {
      setup({ meId: null, focusSection: 'identity' })

      expect(screen.getByLabelText('You')).toHaveFocus()
      expect(screen.getByText(/pick your name/i)).toBeInTheDocument()
    })

    // Opening Settings by hand is not an occasion to be told off.
    it('stays quiet when the drawer was opened for anything else', () => {
      setup({ meId: null })
      expect(screen.queryByText(/pick your name/i)).not.toBeInTheDocument()
    })

    it('drops the hint once a name is picked', () => {
      setup({ meId: 'usr_ann', focusSection: 'identity' })
      expect(screen.queryByText(/pick your name/i)).not.toBeInTheDocument()
    })
  })

  // The card itself is a wall of fields; the reader wants one glance to tell
  // whether the model is live.
  it('badges the AI model section once the model is connected', () => {
    setup({ aiSection: <div>card</div>, aiConnected: true })
    expect(screen.getByLabelText('Model connected')).toBeInTheDocument()
  })

  it('leaves the badge off while the model is not connected', () => {
    setup({ aiSection: <div>card</div>, aiConnected: false })
    expect(screen.getByText('AI model')).toBeInTheDocument()
    expect(screen.queryByLabelText('Model connected')).not.toBeInTheDocument()
  })

  it('renders nothing extra when no aiSection is given', () => {
    setup()
    expect(screen.queryByText('AI model')).not.toBeInTheDocument()
  })

})
