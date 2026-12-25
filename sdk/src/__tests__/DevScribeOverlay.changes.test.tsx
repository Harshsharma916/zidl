import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as chatApi from '@/utils/chatApi'
import * as bridge from '@/utils/bridge'
import * as ent from '@/hooks/useEntitlements'
import { createSession, createTask } from '@common/session'
import type { ChatChange } from '@common/chat'
import { writeAiSettings, writeApiKey } from '@/utils/aiSettings'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'

vi.mock('@/utils/loadAgent', () => ({ loadAgent: vi.fn(), __resetForTests: vi.fn() }))

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }
const task = createTask({ route: '/cart', title: 'Buy button broken' })
const change: ChatChange = {
  id: 'chg_1',
  taskId: task.id,
  path: 'src/App.tsx',
  diff: '-a\n+b\n',
  added: 1,
  removed: 1,
  status: 'applied',
  machineId: 'm1',
  updatedAt: 1,
}

function mount() {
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

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('zidl.activeProject', JSON.stringify(PROJECT))
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
  const board = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
  board.tasks = [task]
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board })
  vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [], changes: [] })
  vi.spyOn(chatApi, 'fetchProjectChanges').mockResolvedValue([change])
})
afterEach(() => vi.restoreAllMocks())

describe('changed files with no task selected', () => {
  it('lists the project\'s changes in the chat, named by their task', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    const card = await screen.findByTestId('zidl-changed-files')
    expect(within(card).getByText('src/App.tsx')).toBeInTheDocument()
    expect(within(card).getByText('· Buy button broken')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-chat-chip')).not.toBeInTheDocument()
  })

  it('lists Claude Code\'s working-tree changes too', async () => {
    writeAiSettings({ provider: 'claude-code', model: null })
    bridge.writeBridgeToken('tok')
    vi.spyOn(bridge, 'fetchBridgeHealth').mockResolvedValue({ ok: true } as never)
    vi.spyOn(bridge, 'fetchBridgeChanges').mockResolvedValue([
      { path: 'src/Header.tsx', added: 2, removed: 0, diff: '+x\n+y\n', truncated: false } as never,
    ])
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    const card = await screen.findByTestId('zidl-bridge-changed-files')
    expect(within(card).getByText('src/Header.tsx')).toBeInTheDocument()
  })
})
