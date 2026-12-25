import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as aiSettings from '@/utils/aiSettings'
import { claudeCodeAvailable, readAiSettings, writeAiSettings } from '@/utils/aiSettings'
import ConnectModelCard from '@/components/DevScribePanel/modules/Chat/ConnectModelCard'
import type { AgentGlobal } from '@/agent/global'

const origin = (protocol: string, hostname: string) => ({ protocol, hostname })

const workspace = {
  status: 'none' as const,
  folderName: null,
  source: null,
  error: null,
  grant: vi.fn(async () => {}),
  reconnect: vi.fn(async () => {}), confirm: vi.fn(),
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('Claude Code is local-only', () => {
  it('is available only on plain http on localhost', () => {
    expect(claudeCodeAvailable(origin('http:', 'localhost'))).toBe(true)
    expect(claudeCodeAvailable(origin('http:', '127.0.0.1'))).toBe(true)
    expect(claudeCodeAvailable(origin('http:', '[::1]'))).toBe(true)
    expect(claudeCodeAvailable(origin('https:', 'localhost'))).toBe(false)
    expect(claudeCodeAvailable(origin('https:', 'app.example.com'))).toBe(false)
    expect(claudeCodeAvailable(origin('http:', 'staging.example.com'))).toBe(false)
  })

  it('falls back to a key provider when a hosted page reads a Claude Code choice', () => {
    writeAiSettings({ provider: 'claude-code', model: null })
    expect(readAiSettings(origin('http:', 'localhost')).provider).toBe('claude-code')
    expect(readAiSettings(origin('https:', 'app.example.com'))).toEqual({ provider: 'anthropic', model: null })
  })

  it('keeps a key provider untouched on a hosted page', () => {
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    expect(readAiSettings(origin('https:', 'app.example.com'))).toEqual({ provider: 'openai', model: 'gpt-x' })
  })

  it('drops Claude Code from the provider list off localhost, and says why', async () => {
    vi.spyOn(aiSettings, 'claudeCodeAvailable').mockReturnValue(false)
    render(<ConnectModelCard workspace={workspace} loadAgent={async () => ({}) as AgentGlobal} onSaved={vi.fn()} />)

    expect(screen.getByTestId('zidl-claude-code-local-only')).toHaveTextContent(
      'To use Claude Code, run this app on localhost.',
    )
    await userEvent.click(screen.getByLabelText('Provider'))
    expect(await screen.findByText('OpenAI')).toBeInTheDocument()
    expect(screen.queryByText('Claude Code')).not.toBeInTheDocument()
  })

  it('offers Claude Code on localhost, with no disclaimer', async () => {
    render(<ConnectModelCard workspace={workspace} loadAgent={async () => ({}) as AgentGlobal} onSaved={vi.fn()} />)
    expect(screen.queryByTestId('zidl-claude-code-local-only')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Provider'))
    expect((await screen.findAllByText('Claude Code')).length).toBeGreaterThan(0)
  })
})
