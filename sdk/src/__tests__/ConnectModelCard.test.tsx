import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ConnectModelCard, { BRIDGE_GIVE_UP_MS } from '@/components/DevScribePanel/modules/Chat/ConnectModelCard'
import { readAiSettings, readApiKey, writeAiSettings } from '@/utils/aiSettings'
import { readBridgeToken, writeBridgeToken } from '@/utils/bridge'
import type { AgentGlobal } from '@/agent/global'
import type { useWorkspace } from '@/components/DevScribePanel/modules/Chat/hooks/useWorkspace'

const models = [
  { id: 'gpt-x', name: 'GPT X' },
  { id: 'gpt-y', name: 'GPT Y' },
]

function agent(listModels = vi.fn(async () => models)): AgentGlobal {
  return { createProvider: vi.fn(() => ({ id: 'openai', listModels, streamTurn: async function* () {} })) } as unknown as AgentGlobal
}

function workspace(over: Partial<ReturnType<typeof makeWorkspace>> = {}) {
  return makeWorkspace(over)
}

// Typed against the hook's own return shape (not a loose bag), so a fake
// with a stale status/field breaks the build instead of just passing tests.
function makeWorkspace(over: Partial<ReturnType<typeof useWorkspace>> = {}): ReturnType<typeof useWorkspace> {
  return {
    status: 'none',
    folderName: null,
    source: null,
    error: null,
    grant: vi.fn(async () => {}),
    reconnect: vi.fn(async () => {}),
    confirm: vi.fn(),
    ...over,
  }
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 })
}

// Claude Code is the default provider, so a key-based test has to switch away
// from it before the key fields exist.
async function selectProvider(label: string) {
  await userEvent.click(screen.getByLabelText('Provider'))
  await userEvent.click(await screen.findByText(label))
}

describe('ConnectModelCard', () => {
  it('loads models for the chosen provider and saves the choice', async () => {
    const onSaved = vi.fn()
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={onSaved} />)

    await userEvent.click(screen.getByLabelText('Provider'))
    await userEvent.click(await screen.findByText('OpenAI'))
    await userEvent.type(screen.getByLabelText('API key'), 'sk-test')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))

    await userEvent.click(await screen.findByLabelText('Model'))
    await userEvent.click(await screen.findByText('GPT Y'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(readApiKey('openai')).toBe('sk-test')
    expect(readAiSettings()).toEqual({ provider: 'openai', model: 'gpt-y' })
  })

  it('explains a rejected key instead of saving it', async () => {
    const failing = vi.fn(async () => {
      throw Object.assign(new Error('nope'), { name: 'ProviderError', kind: 'auth' })
    })
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent(failing as never)} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    await userEvent.type(screen.getByLabelText('API key'), 'sk-bad')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))
    expect(await screen.findByText(/could not list models/i)).toBeInTheDocument()
  })

  it('offers the folder grant, and reconnect when permission lapsed', async () => {
    const none = workspace()
    const { rerender } = render(<ConnectModelCard workspace={none} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    await userEvent.click(screen.getByRole('button', { name: 'Grant repo folder' }))
    expect(none.grant).toHaveBeenCalled()

    const lapsed = workspace({ status: 'needs_permission', folderName: 'shop' })
    rerender(<ConnectModelCard workspace={lapsed} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect folder' }))
    expect(lapsed.reconnect).toHaveBeenCalled()
  })

  it('asks whether a remembered folder belongs to this app', async () => {
    const remembered = workspace({ status: 'needs_confirmation', folderName: 'shop' })
    render(<ConnectModelCard workspace={remembered} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    expect(screen.getByText('Is "shop" the code for this app?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, use it' }))
    expect(remembered.confirm).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Choose another' }))
    expect(remembered.grant).toHaveBeenCalled()
  })

  it('says chat runs without code access where the browser cannot grant a folder', async () => {
    render(
      <ConnectModelCard workspace={workspace({ status: 'unsupported' })} loadAgent={async () => agent()} onSaved={vi.fn()} />,
    )
    await selectProvider('Claude')
    expect(screen.getByText(/without code access/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grant repo folder' })).not.toBeInTheDocument()
  })

  // Granting is a file-picker round trip that closes without a word: without
  // this the reader is left guessing whether the folder took.
  it('confirms the grant and names the folder', async () => {
    render(
      <ConnectModelCard
        workspace={workspace({ status: 'ready', folderName: 'shop' })}
        loadAgent={async () => agent()}
        onSaved={vi.fn()}
      />,
    )
    await selectProvider('Claude')
    expect(screen.getByText(/granted/i)).toBeInTheDocument()
    expect(screen.getByText(/shop/)).toBeInTheDocument()
  })

  // The first pick is rarely the last: monorepo, wrong folder, second checkout.
  it('still offers to change the folder once one is granted', async () => {
    const granted = workspace({ status: 'ready', folderName: 'shop' })
    render(<ConnectModelCard workspace={granted} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await selectProvider('Claude')

    await userEvent.click(screen.getByRole('button', { name: 'Change folder' }))
    expect(granted.grant).toHaveBeenCalled()
  })

  // A key can be perfectly valid and still never reach the provider, e.g. a
  // host CSP blocking the domain. That must not read as "bad key" — kind is
  // the only safe discriminant, since message can carry a raw response body.
  it('tells a blocked connection apart from a rejected key', async () => {
    const blocked = vi.fn(async () => {
      throw Object.assign(new Error('TypeError: Failed to fetch'), { name: 'ProviderError', kind: 'network' })
    })
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent(blocked as never)} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    await userEvent.type(screen.getByLabelText('API key'), 'sk-good')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))
    expect(await screen.findByText(/could not reach/i)).toBeInTheDocument()
    expect(screen.queryByText(/could not list models/i)).not.toBeInTheDocument()
  })

  it('says so when a valid key returns no models', async () => {
    const empty = vi.fn(async () => [])
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent(empty as never)} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    await userEvent.type(screen.getByLabelText('API key'), 'sk-good')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))
    expect(await screen.findByText(/returned no models/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument()
  })

  // Save is the end of the flow, so it sits under the thing it saves — not
  // above a list the reader has not chosen from yet.
  it('puts the buttons below the model list', async () => {
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await selectProvider('OpenAI')
    await userEvent.type(screen.getByLabelText('API key'), 'sk-test')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))

    const model = await screen.findByLabelText('Model')
    for (const name of ['Load models', 'Save']) {
      const button = screen.getByRole('button', { name })
      expect(model.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  // The brief's one explicitly called-out risk: a model chosen under one
  // provider must not survive a provider switch and get saved against another.
  it('clears the chosen model on a provider switch so a stale one cannot be saved', async () => {
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

    await userEvent.click(screen.getByLabelText('Provider'))
    await userEvent.click(await screen.findByText('OpenAI'))
    await userEvent.type(screen.getByLabelText('API key'), 'sk-test')
    await userEvent.click(screen.getByRole('button', { name: 'Load models' }))
    await userEvent.click(await screen.findByLabelText('Model'))
    await userEvent.click(await screen.findByText('GPT Y'))

    await userEvent.click(screen.getByLabelText('Provider'))
    await userEvent.click(await screen.findByText('Claude'))

    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  // The composer stays disabled until both a key AND a model are saved
  // A key alone must not let Save through.
  it('disables Save when a key is entered but no model is chosen', async () => {
    render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)
    await selectProvider('Claude')
    await userEvent.type(screen.getByLabelText('API key'), 'sk-test')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  describe('Claude Code (bridge) setup', () => {
    it('says it is waiting for the bridge when /health cannot be reached at all', async () => {
      writeBridgeToken('tok')
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

      expect(await screen.findByText(/waiting for the bridge/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
      // Not a peer of the key-based providers: no key field, no folder grant.
      expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
    })

    it('names Claude Code specifically, with an install link, instead of a generic connection failure', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ ok: true, protocol: 1, repo: '/repo', claude: { installed: false } })),
      )
      writeBridgeToken('tok')
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

      expect(await screen.findByText(/claude code isn't installed/i)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /install claude code/i })).toHaveAttribute('href', 'https://claude.com/claude-code')
      expect(screen.queryByText(/waiting for the bridge/i)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    })

    it('reaches ready once the bridge reports Claude Code installed, and Save persists the token', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          jsonResponse({ ok: true, protocol: 1, repo: '/repo', claude: { installed: true, version: '2.1.273' } }),
        ),
      )
      const onSaved = vi.fn()
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={onSaved} />)
      // Polling only starts once there is a token to authenticate with.
      await userEvent.type(screen.getByLabelText('Bridge token'), 'printed-token')

      expect(await screen.findByText(/claude code 2\.1\.273 ready/i)).toBeInTheDocument()
      const saveButton = screen.getByRole('button', { name: 'Save' });
      await waitFor(() => expect(saveButton).toBeEnabled())

      await userEvent.click(saveButton)

      expect(onSaved).toHaveBeenCalled()
      expect(readBridgeToken()).toBe('printed-token')
      expect(readAiSettings()).toEqual({ provider: 'claude-code', model: null })
    })

    // Forty requests a minute at a question that was answered on the first one.
    it('stops probing once the bridge has answered', async () => {
      writeAiSettings({ provider: 'claude-code', model: null })
      writeBridgeToken('tok')
      const fetchMock = vi.fn(async () =>
        jsonResponse({ ok: true, protocol: 1, repo: '/repo', claude: { installed: true, version: '2.1.278' } }),
      )
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)
        await vi.advanceTimersByTimeAsync(200)
        const settled = fetchMock.mock.calls.length
        expect(settled).toBe(1)

        await vi.advanceTimersByTimeAsync(15_000)
        expect(fetchMock.mock.calls.length).toBe(settled)
      } finally {
        vi.useRealTimers()
      }
    })

    // The other half: a bridge still booting has to be waited for, or this has
    // just traded a flood for never noticing the bridge at all.
    it('keeps probing while nothing has answered yet', async () => {
      writeAiSettings({ provider: 'claude-code', model: null })
      writeBridgeToken('tok')
      const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch') })
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)
        await vi.advanceTimersByTimeAsync(5_000)
        expect(fetchMock.mock.calls.length).toBeGreaterThan(2)
      } finally {
        vi.useRealTimers()
      }
    })

    // An unauthenticated /health says only that something is listening. Asking
    // every 1.5s for that costs a request a second and answers nothing.
    it('does not touch the network while there is no token to send', async () => {
      const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch') })
      vi.stubGlobal('fetch', fetchMock)
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

      expect(await screen.findByText(/paste the token it prints/i)).toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('pre-fills the bridge command with a copy button', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

      const command = await screen.findByLabelText('Bridge command')
      expect(command).toHaveValue('npx zidl-bridge')
      expect(screen.getByRole('button', { name: 'Copy command' })).toBeInTheDocument()
    })

    // Saying "waiting" forever hides the only thing worth knowing: nothing was
    // ever listening. The token that outlived its bridge goes with it.
    it('gives up after the timeout and drops the token saved for an unreachable bridge', async () => {
      writeAiSettings({ provider: 'claude-code', model: null })
      writeBridgeToken('token-from-another-repo')
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      vi.useFakeTimers()
      try {
        render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)
        await vi.advanceTimersByTimeAsync(BRIDGE_GIVE_UP_MS + 2000)

        expect(screen.getByText(/no bridge on 127\.0\.0\.1:4319/i)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
        expect(readBridgeToken()).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    // The bridge that is running may be serving the repo you were in an hour
    // ago; naming it is what makes that visible.
    it('names the served repo in the connected line', async () => {
      writeBridgeToken('tok')
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          jsonResponse({ ok: true, protocol: 1, repo: '/Users/dev/code/shop', claude: { installed: true, version: '2.1.273' } }),
        ),
      )
      render(<ConnectModelCard workspace={workspace()} loadAgent={async () => agent()} onSaved={vi.fn()} />)

      expect(await screen.findByText(/ready in \/Users\/dev\/code\/shop/i)).toBeInTheDocument()
    })
  })
})
