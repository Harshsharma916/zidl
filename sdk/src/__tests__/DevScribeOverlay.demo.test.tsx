import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as chatApi from '@/utils/chatApi'
import * as boardApi from '@/utils/boardApi'
import { createSession } from '@common/session'
import { writeActiveProject } from '@/utils/activeProject'
import { writeUiState } from '@/utils/uiState'
import type { ZidlConfig } from '@/utils/config'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { readDemoBoard, writeDemoBoard } from '@/utils/demoBoard'
import { createNote } from '@common/session'
import { db } from '@/utils/db'
import { writeAiSettings, writeApiKey } from '@/utils/aiSettings'
import { loadAgent } from '@/utils/loadAgent'
import { installTestAgent } from './helpers/testAgent'

vi.mock('@/utils/loadAgent', () => ({ loadAgent: vi.fn(), __resetForTests: vi.fn() }))

function mount(config: Partial<ZidlConfig>) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadowRoot = host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  document.body.appendChild(container)
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: true, apiBase: 'http://api.test', ...config }}
      shadowRoot={shadowRoot}
      container={container}
    />,
    { container },
  )
}

let fetchSpy: MockInstance<typeof fetch>
const entitlementsAnswer = (status: number) =>
  fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/api/entitlements')) {
      return new Response(JSON.stringify({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] }), { status })
    }
    return new Response('{}', { status: 404 })
  })

beforeEach(async () => {
  localStorage.clear()
  await Promise.all([db.meta, db.chatMessages, db.chatChanges, db.chatImages].map((t) => t.clear()))
  // A project left over from an earlier session, so a board would be fetched.
  writeActiveProject({ id: 'p1', name: 'Proj', writeKey: 'wk1' })
  fetchSpy = vi.spyOn(globalThis, 'fetch')
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost/', targetKind: 'localhost' }),
  })
  vi.spyOn(chatApi, 'fetchProjectChanges').mockResolvedValue([])
})
afterEach(() => vi.restoreAllMocks())

const noZidlCalls = () => {
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(api.listTeams).not.toHaveBeenCalled()
  expect(api.listProjects).not.toHaveBeenCalled()
  expect(api.fetchBoard).not.toHaveBeenCalled()
  expect(chatApi.fetchProjectChanges).not.toHaveBeenCalled()
}

const connectModel = () => {
  writeApiKey('openai', 'sk-test')
  writeAiSettings({ provider: 'openai', model: 'gpt-x' })
  installTestAgent()
}
const openPanel = () => userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
const ask = async (text: string) => {
  await waitFor(() => expect(screen.getByPlaceholderText('Ask Zidl to fix this…')).toBeEnabled())
  await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
}

describe('local mode (no data-zidl-key)', () => {
  it('offers the chat and the model picker, with no API calls', async () => {
    mount({ zidlKey: undefined })
    await openPanel()
    expect(await screen.findByPlaceholderText('Ask Zidl to fix this…')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-demo-chat')).not.toBeInTheDocument()
    expect(screen.queryByTestId('zidl-wrong-key')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const settings = await screen.findByRole('complementary', { name: 'Settings' })
    expect(within(settings).getByLabelText('Provider')).toBeInTheDocument()
    noZidlCalls()
  })

  it('names the one local project instead of offering others', async () => {
    mount({ zidlKey: undefined })
    await openPanel()
    expect(await screen.findByTestId('zidl-local-project')).toHaveTextContent('Local project')
    expect(screen.queryByText('Proj')).not.toBeInTheDocument()
    expect(screen.queryByText('Select project')).not.toBeInTheDocument()
  })

  // beforeEach leaves a project from a keyed session behind; it is not this board.
  it('keeps the chat in this browser, under the local project', async () => {
    connectModel()
    mount({ zidlKey: undefined })
    await openPanel()
    await ask('why is the cart empty')
    await waitFor(async () => expect(await db.chatMessages.count()).toBeGreaterThan(0))
    expect(new Set((await db.chatMessages.toArray()).map((r) => r.projectId))).toEqual(new Set(['local']))
    expect(api.fetchBoard).not.toHaveBeenCalled()
  })

  it('shows the conversation after a reload, and lists it in Past chats', async () => {
    connectModel()
    mount({ zidlKey: undefined })
    await openPanel()
    await ask('why is the cart empty')
    await waitFor(async () => expect(await db.chatMessages.count()).toBeGreaterThan(0))
    cleanup()
    mount({ zidlKey: undefined })
    if (!screen.queryByRole('button', { name: 'New chat' })) await openPanel()
    expect(await screen.findByText('why is the cart empty')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await waitFor(() => expect(screen.queryByText('why is the cart empty')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Past chats' }))
    expect(await screen.findByText('why is the cart empty')).toBeInTheDocument()
  })
})

describe('reverting a file changed in a chat with no task', () => {
  it('takes it off the changed files', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    const agent = installTestAgent({ change: { path: 'src/App.tsx', added: 1, removed: 1, diff: '-a\n+b' } })
    vi.mocked(loadAgent).mockResolvedValue(agent)
    window.__ZIDL_TEST_WORKSPACE__ = { 'src/App.tsx': 'b' }
    try {
      mount({ zidlKey: undefined })
      await openPanel()
      await ask('rename it')
      await userEvent.click(await screen.findByRole('button', { name: 'Revert src/App.tsx' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Revert src/App.tsx' })).not.toBeInTheDocument())
      expect((await db.chatChanges.toArray()).map((r) => r.change.status)).toEqual(['reverted'])
    } finally {
      delete window.__ZIDL_TEST_WORKSPACE__
    }
  })
})

describe('a build with no Zidl server', () => {
  it('never sends anyone to sign up', async () => {
    mount({ apiBase: undefined, zidlKey: undefined })
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(await screen.findByTestId('zidl-demo-sync')).toHaveTextContent('Saved in this browser only')
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const settings = await screen.findByRole('complementary', { name: 'Settings' })
    expect(settings).not.toHaveTextContent('Zidl key')
    expect(document.querySelector('a[href*="zidl.io/signup"]')).toBeNull()
  })
})

describe('while the key is still being checked', () => {
  it('waits, rather than taking a message it would lose', async () => {
    connectModel()
    fetchSpy.mockImplementation(() => new Promise(() => {}))
    mount({ zidlKey: 'zk_slow' })
    await openPanel()
    expect(await screen.findByTestId('zidl-chat-checking')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Ask Zidl to fix this…')).not.toBeInTheDocument()
    expect(await db.chatMessages.count()).toBe(0)
  })
})

describe('work saved before the key is checked', () => {
  const answerLater = () => {
    let answer = (_status: number) => {}
    const waiting = new Promise<Response>((done) => {
      answer = (status) =>
        done(new Response(JSON.stringify({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] }), { status }))
    })
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).endsWith('/api/entitlements') ? waiting : new Response('{}', { status: 404 }),
    )
    return (status: number) => answer(status)
  }
  const addNote = async () => {
    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    await userEvent.type(await screen.findByPlaceholderText('Add a note…'), 'early note')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
  }

  it('goes to the project once the key is accepted', async () => {
    const answer = answerLater()
    const create = vi.spyOn(boardApi, 'createNote').mockImplementation(async (_b, _k, _p, n) => n)
    mount({ zidlKey: 'zk_slow' })
    await addNote()
    expect(create).not.toHaveBeenCalled()

    answer(200)
    expect(await screen.findByText('early note')).toBeInTheDocument()
    expect(create.mock.calls[0][2]).toBe('p1')
    expect((await readDemoBoard())?.notes ?? []).toEqual([])
  })

  it('makes a project for it when the account has none', async () => {
    writeActiveProject(null)
    const answer = answerLater()
    vi.spyOn(api, 'createProject').mockResolvedValue({ id: 'p9', name: 'New', writeKey: 'wk9' })
    const create = vi.spyOn(boardApi, 'createNote').mockImplementation(async (_b, _k, _p, n) => n)
    mount({ zidlKey: 'zk_slow' })
    await addNote()

    answer(200)
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][2]).toBe('p9')
  })

  it('goes to the local board when the key is rejected', async () => {
    const answer = answerLater()
    mount({ zidlKey: 'zk_bad' })
    await addNote()
    answer(401)
    expect(await screen.findByText('early note')).toBeInTheDocument()
    await waitFor(async () => expect((await readDemoBoard())?.notes.map((n) => n.text)).toEqual(['early note']))
  })
})

describe('the local board, kept in this browser', () => {
  it('unlocks the tools and saves notes and tasks locally, with no API calls', async () => {
    mount({ zidlKey: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() =>
      expect(screen.getByTestId('zidl-gating').getAttribute('data-board-status')).toBe('ready'),
    )
    expect(screen.getByTestId('zidl-gating').getAttribute('data-pinbug-locked')).toBe('false')
    expect(screen.getByTestId('zidl-gating').getAttribute('data-annotate-locked')).toBe('false')

    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    await userEvent.type(await screen.findByPlaceholderText('Add a note…'), 'demo note')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByText('demo note')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'New task' }))
    await userEvent.type(await screen.findByPlaceholderText('Short summary of the task'), 'demo task')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(await screen.findByText('demo task')).toBeInTheDocument()

    await waitFor(async () => {
      const saved = await readDemoBoard()
      expect(saved?.notes.map((n) => n.text)).toEqual(['demo note'])
      expect(saved?.tasks.map((t) => t.title)).toEqual(['demo task'])
    })
    noZidlCalls()
  })
})

describe('the demo sync notice', () => {
  it('sits over the tasks, comments and notes lists, and stays closed once closed', async () => {
    mount({ zidlKey: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    for (const tab of ['Tasks', 'Comments', 'Notes']) {
      await userEvent.click(screen.getByRole('button', { name: tab }))
      const notice = await screen.findByTestId('zidl-demo-sync')
      expect(notice).toHaveTextContent('Sign up to sync with your team and use several projects.')
      expect(within(notice).getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', 'https://www.zidl.io/signup')
    }
    await userEvent.click(within(screen.getByTestId('zidl-demo-sync')).getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screen.queryByTestId('zidl-demo-sync')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.queryByTestId('zidl-demo-sync')).not.toBeInTheDocument()
  })

  it('stays closed after a reload', async () => {
    writeUiState({ demoSyncDismissed: true })
    mount({ zidlKey: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.queryByTestId('zidl-demo-sync')).not.toBeInTheDocument()
  })

  it('never shows with a working key', async () => {
    entitlementsAnswer(200)
    mount({ zidlKey: 'zk_good' })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() => expect(api.fetchBoard).toHaveBeenCalled())
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.queryByTestId('zidl-demo-sync')).not.toBeInTheDocument()
  })
})

describe('the demo board after a reload', () => {
  it('comes back from this browser', async () => {
    const board = createSession({ title: '', target: '', targetKind: 'localhost' })
    board.notes = [createNote({ scope: 'session', text: 'from last visit' })]
    await writeDemoBoard(board)
    mount({ zidlKey: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(await screen.findByText('from last visit')).toBeInTheDocument()
    noZidlCalls()
  })
})

describe('a wrong data-zidl-key', () => {
  it('checks the key once, then chats in local mode with a closeable notice', async () => {
    entitlementsAnswer(403)
    mount({ zidlKey: 'zk_wrong' })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))

    const notice = await screen.findByTestId('zidl-wrong-key')
    expect(notice).toHaveTextContent('You have added the wrong Zidl key')
    expect(notice).toHaveTextContent('This page is in local mode, saved in this browser only. Sign up to get your key.')
    expect(within(notice).getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', 'https://www.zidl.io/signup')
    expect(screen.getByPlaceholderText('Ask Zidl to fix this…')).toBeInTheDocument()

    // Only the entitlements check went out.
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toBe('http://api.test/api/entitlements')
    expect(api.listTeams).not.toHaveBeenCalled()
    expect(api.fetchBoard).not.toHaveBeenCalled()

    await userEvent.click(within(notice).getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screen.queryByTestId('zidl-wrong-key')).not.toBeInTheDocument())
  })
})

describe('a good data-zidl-key', () => {
  it('uses the key once the server accepts it', async () => {
    entitlementsAnswer(200)
    mount({ zidlKey: 'zk_good' })
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() => expect(api.fetchBoard).toHaveBeenCalled())
    expect(api.listTeams).toHaveBeenCalled()
    expect(screen.queryByTestId('zidl-demo-chat')).not.toBeInTheDocument()
    expect(screen.queryByTestId('zidl-wrong-key')).not.toBeInTheDocument()
  })
})
