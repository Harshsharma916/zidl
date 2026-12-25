import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as chatApi from '@/utils/chatApi'
import * as ent from '@/hooks/useEntitlements'
import * as workspaceStore from '@/utils/workspaceStore'
import { createSession, createTask } from '@common/session'
import { writeActiveProject } from '@/utils/activeProject'
import { writeAiSettings, writeApiKey } from '@/utils/aiSettings'
import { loadAgent } from '@/utils/loadAgent'
import type { AgentGlobal } from '@/agent/global'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'

vi.mock('@/utils/loadAgent', () => ({ loadAgent: vi.fn(), __resetForTests: vi.fn() }))

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

function fakeAgent() {
  return {
    runAgent: vi.fn(async () => ({ history: [], stop: 'end', usage: { input: 0, output: 0 } })),
    createProvider: vi.fn(() => ({ id: 'openai', listModels: async () => [], streamTurn: async function* () {} })),
    createWorkspace: vi.fn(() => ({}) as never),
    memoryBackend: vi.fn(() => ({}) as never),
    directoryBackend: vi.fn(() => ({}) as never),
    revertFile: vi.fn(),
    currentChange: vi.fn(),
    runTool: vi.fn(async () => ({ result: '', isError: false, summary: '' })),
    toolSpecs: [],
    buildTaskContext: vi.fn(() => '{}'),
    systemPrompt: vi.fn(() => 'S'),
    recentConsoleErrors: () => [],
  } as unknown as AgentGlobal
}

function mount(zidlKey: string | undefined = 'zk_1') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  document.body.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: true, apiBase: 'http://api.test', zidlKey }}
      shadowRoot={shadowRoot}
      container={container}
    />,
    { container },
  )
}

const handle = {
  kind: 'directory',
  name: 'my-repo',
  queryPermission: async () => 'granted',
  requestPermission: async () => 'granted',
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  writeActiveProject(PROJECT)
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
  const board = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
  board.tasks = [createTask({ route: '/cart', title: 'Buy button broken' })]
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board })
  vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [], changes: [] })
  vi.spyOn(chatApi, 'putChatMessage').mockResolvedValue(undefined)
  vi.spyOn(chatApi, 'putChatChange').mockResolvedValue(undefined)
  // Nothing granted yet when the panel mounts; the grant happens in Settings.
  vi.spyOn(workspaceStore, 'loadHandle').mockResolvedValue(undefined)
  vi.spyOn(workspaceStore, 'saveHandle').mockResolvedValue(undefined)
  ;(window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = vi.fn(async () => handle)
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker
})

describe('repo folder grant', () => {
  // The chat and Settings each held their own copy of the grant, so a folder
  // granted in Settings never reached the agent until a reload.
  it('reaches the chat agent as soon as it is granted in Settings', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    const agent = fakeAgent()
    vi.mocked(loadAgent).mockResolvedValue(agent)
    mount()

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const dialog = await screen.findByRole('complementary', { name: 'Settings' })
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Grant repo folder' }))
    expect(await within(dialog).findByText('Repo folder granted — editing my-repo.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: /close/i }))

    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'fix it')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(agent.directoryBackend).toHaveBeenCalledWith(handle))
    expect(agent.systemPrompt).toHaveBeenCalledWith({ hasWorkspace: true, shareConsole: false })
  })
})

describe('a folder remembered from an earlier visit', () => {
  const openWithKey = async (key?: string) => {
    vi.mocked(workspaceStore.loadHandle).mockResolvedValue(handle)
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    vi.mocked(loadAgent).mockResolvedValue(fakeAgent())
    mount(key)
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await screen.findByPlaceholderText('Ask Zidl to fix this…')
  }

  it('is confirmed in the chat before local mode may edit it', async () => {
    await openWithKey('')
    expect(await screen.findByText('Is "my-repo" the code for this app?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, use it' }))
    await waitFor(() => expect(screen.queryByText('Is "my-repo" the code for this app?')).not.toBeInTheDocument())
  })

  it('is used without asking when a project identifies the app', async () => {
    await openWithKey('zk_1')
    expect(screen.queryByText('Is "my-repo" the code for this app?')).not.toBeInTheDocument()
  })
})
