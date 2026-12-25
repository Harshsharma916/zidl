import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import * as chatApi from '@/utils/chatApi'
import { readUiState, writeUiState } from '@/utils/uiState'
import * as ent from '@/hooks/useEntitlements'
import * as aiSettings from '@/utils/aiSettings'
import { createSession, createTask } from '@common/session'
import { PROJECT_THREAD_ID, type ChatChange, type ChatMessage } from '@common/chat'
import { writeAiSettings, writeApiKey } from '@/utils/aiSettings'
import { loadAgent } from '@/utils/loadAgent'
import type { AgentGlobal } from '@/agent/global'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { installTestAgent } from './helpers/testAgent'
import { resetNetworkRecorder } from '@/utils/networkRecorder'
import { writeActiveProject } from '@/utils/activeProject'
import { writeSlice } from '@/utils/store'

vi.mock('@/utils/loadAgent', () => ({ loadAgent: vi.fn(), __resetForTests: vi.fn() }))

function fakeAgent(over: Partial<AgentGlobal> = {}): AgentGlobal {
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
    ...over,
  } as unknown as AgentGlobal
}

const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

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

const seeded = () => {
  const board = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
  board.tasks = [createTask({ route: '/cart', title: 'Buy button broken' })]
  return board
}

beforeEach(() => {
  localStorage.clear()
  writeActiveProject(PROJECT)
  vi.spyOn(ent, 'useEntitlements').mockReturnValue({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] })
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'listProjects').mockResolvedValue([])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded() })
  vi.spyOn(boardApi, 'createTask').mockImplementation(async (_b, _k, _p, t) => t)
  // Without this, useChatThread's GET has nothing to talk to in jsdom and
  // every thread starts in 'error' — which disables the
  // composer, so these tests need a working fetch to exercise Send at all.
  vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [], changes: [] })
})
afterEach(() => vi.restoreAllMocks())

describe('panel shell with chat', () => {
  it('opens on the chat even with no model connected, offering to connect one', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(await screen.findByPlaceholderText('Ask Zidl to fix this…')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('zidl-connect-model')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Connect a model' }))
    expect(await screen.findByTestId('zidl-connect-model')).toBeInTheDocument()
  })

  // handleModelSaved forced the chat forward on every save, key or no
  // key. ConnectModelCard's own Save button already requires a non-empty key
  // to be clickable at all, so this exercises the guard the way any OTHER
  // save-without-a-key would need it — hasAnyApiKey() re-checked after the
  // save, not assumed from having just clicked Save.
  it('does not force the chat forward when a model save leaves no key connected', async () => {
    vi.mocked(loadAgent).mockResolvedValue(
      fakeAgent({
        createProvider: vi.fn(
          () =>
            ({
              id: 'openai',
              listModels: async () => [{ id: 'gpt-x', name: 'GPT X' }],
              streamTurn: async function* () {},
            }) as never,
        ),
      }),
    )
    writeUiState({ drawer: true, tab: 'tasks' })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const dialog = await screen.findByRole('complementary', { name: 'Settings' })
    // Claude Code is the default provider; the key fields only exist off it.
    await userEvent.click(within(dialog).getByLabelText('Provider'))
    await userEvent.click(await screen.findByText('OpenAI'))
    await userEvent.type(within(dialog).getByLabelText('API key'), 'sk-test')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Load models' }))
    await userEvent.click(await within(dialog).findByLabelText('Model'))
    await userEvent.click(await screen.findByText('GPT X'))

    vi.spyOn(aiSettings, 'hasAnyApiKey').mockReturnValue(false)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'AI chat' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps chat setup out of the tasks drawer', async () => {
    // ChatPanel stays mounted under the drawer so a draft and a running agent
    // survive, but its setup card paints into the same region as the task list.
    // The card is opt-in, so open it first: asserting it is absent before
    // anyone opened it would pass whether or not the drawer is handled.
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Connect a model' }))
    expect(await screen.findByTestId('zidl-connect-model')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-connect-model')).not.toBeInTheDocument()
  })

  it('opens on the chat once a key is saved', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(await screen.findByPlaceholderText('Ask Zidl to fix this…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument()
  })

  it('toggles between the chat and the tasks drawer from the header', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Tasks' }))
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument()
    // The chat has its own button; the open tab keeps its icon and reads pressed.
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'AI chat' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(await screen.findByPlaceholderText('Add a note…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'AI chat' }))
    expect(screen.queryByPlaceholderText('Add a note…')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'AI chat' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('makes + New chat in the chat and New task in a tab, and Filters with the task list only', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    expect(await screen.findByRole('button', { name: 'New chat' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Past chats' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New task' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.queryByRole('button', { name: 'New chat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Past chats' })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Filters' }))
    const panel = await screen.findByTestId('zidl-task-filters')
    expect(within(panel).getByText('Fixed')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New task' }))
    expect(await screen.findByRole('complementary', { name: 'New task' })).toBeInTheDocument()
  })

  it('offers the open tasks as quick picks and selects one', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
    await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('Buy button broken'))
  })

  it('collapses to a rail that carries AI chat beside Tasks and Notes', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Collapse panel' }))
    expect(screen.getByRole('button', { name: 'AI chat' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(await screen.findByPlaceholderText('Add a note…')).toBeInTheDocument()
  })
})

describe('chat run wiring', () => {
  beforeEach(() => {
    vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [], changes: [] })
    vi.spyOn(chatApi, 'putChatMessage').mockResolvedValue(undefined)
    vi.spyOn(chatApi, 'putChatChange').mockResolvedValue(undefined)
  })

  const openOnTask = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
  }

  // Collapsing the panel unmounts the composer. Losing a half-written
  // question to a stray click is the kind of thing nobody reports and
  // everybody resents.
  it('keeps an unsent draft across a collapse', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    installTestAgent()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'AI chat' }))

    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'why is the cart')
    await userEvent.click(screen.getByRole('button', { name: 'Collapse panel' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Expand panel' }))

    expect(await screen.findByPlaceholderText('Ask Zidl to fix this…')).toHaveValue('why is the cart')
  })

  // Asking a question is not filing a bug. The board must be untouched.
  it('answers a message sent with no task, and files nothing', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    installTestAgent()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'AI chat' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'what does this page do?')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(chatApi.putChatMessage).toHaveBeenCalled())
    const saved = vi.mocked(chatApi.putChatMessage).mock.calls[0][3] as ChatMessage
    expect(saved.taskId).toBe(PROJECT_THREAD_ID)
    expect(boardApi.createTask).not.toHaveBeenCalled()
  })

  it("sends a task-less message to the project's current chat thread", async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    writeUiState({ chatThreads: { p1: '_chat_x' } })
    installTestAgent()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'AI chat' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(chatApi.putChatMessage).toHaveBeenCalled())
    expect((vi.mocked(chatApi.putChatMessage).mock.calls[0][3] as ChatMessage).taskId).toBe('_chat_x')
    expect(vi.mocked(chatApi.fetchChat).mock.calls.some((c) => c[3] === '_chat_x')).toBe(true)
  })

  // A failed run used to leave "Reply cut short." with no reason and
  // no way forward — the describeRunError action mapping was dead in prod.
  it('shows a run error with an affordance for its action', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    vi.mocked(loadAgent).mockResolvedValue(
      fakeAgent({
        runAgent: vi.fn(async () => {
          throw Object.assign(new Error('bad key'), {
            name: 'AgentRunError',
            error: { name: 'ProviderError', kind: 'auth', message: 'bad key' },
            history: [],
          })
        }),
      }),
    )
    mount()
    await openOnTask()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'fix it')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Key rejected by OpenAI.')).toBeInTheDocument()

    // The action matches describeRunError's mapping (auth -> settings) and
    // actually does something, rather than the whole thing being dead code.
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    expect(await screen.findByRole('complementary', { name: 'Settings' })).toBeInTheDocument()
  })

  // A key alone enabled Send even with no model chosen,
  // and send() silently dropped the message rather than persisting it.
  it('disables Send until a model is chosen, so a draft cannot be silently dropped', async () => {
    writeApiKey('openai', 'sk-test') // no model written — stays the default null
    mount()
    await openOnTask()

    expect(await screen.findByRole('button', { name: 'Connect a model' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Ask Zidl to fix this…')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(chatApi.putChatMessage).not.toHaveBeenCalled()
  })

  // A send that raced the initial GET had its question
  // overwritten when the fetch resolved, and vanished from view and history.
  it('keeps Send disabled until the thread has finished loading', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    let resolveFetch: ((v: { messages: ChatMessage[]; changes: ChatChange[] }) => void) | undefined
    vi.spyOn(chatApi, 'fetchChat').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }),
    )
    mount()
    await openOnTask()

    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    resolveFetch?.({ messages: [], changes: [] })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
  })

  // Steps were cleared only at the start of the next send, so a
  // completed tool step rendered twice — once live, once in the saved parts.
  it('does not double-render a completed tool step', async () => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    vi.mocked(loadAgent).mockResolvedValue(
      fakeAgent({
        runAgent: vi.fn(async ({ onEvent }: any) => {
          onEvent({ type: 'tool_started', call: { id: 'c1', name: 'read_file', input: {} } })
          onEvent({
            type: 'tool_finished',
            call: { id: 'c1', name: 'read_file', input: {} },
            outcome: { result: 'x', isError: false, summary: 'Read Cart.tsx' },
          })
          onEvent({ type: 'text', delta: 'Fixed it' })
          return { history: [], stop: 'end' as const, usage: { input: 0, output: 0 } }
        }),
      }),
    )
    mount()
    await openOnTask()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'fix it')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByText('Fixed it')
    expect(screen.getAllByText('Read Cart.tsx')).toHaveLength(1)
  })
})

// Excalidraw itself is a separate bundle this suite never loads (jsdom logs
// "cannot derive excalidraw.js url" for every test that opens the panel with
// annotate on). Reaching "Pin bug" needs a real button in the draw layer, so
// this stands in for the injected toolbar exactly as installTestAgent stands
// in for agent.js: the real loadExcalidraw resolves window.ZidlExcalidraw
// directly when present, without ever touching the network.
function installTestExcalidraw() {
  ;(window as unknown as { ZidlExcalidraw?: unknown }).ZidlExcalidraw = {
    mount(container: HTMLElement, opts: { onPinBug?: () => void }) {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', 'Pin bug')
      button.textContent = 'Pin bug'
      button.addEventListener('click', () => opts.onPinBug?.())
      // The real toolbar keeps the pointer in interact mode via .App-toolbar CSS,
      // which jsdom never applies.
      button.style.pointerEvents = 'auto'
      container.appendChild(button)
      return {
        setActiveTool() {},
        loadScene() {},
        setScroll() {},
        resetToolbar() {},
        setInteracting() {},
        setPinBugMode() {},
        setToolSelectable() {},
        setHidden() {},
        setPinBugLocked() {},
        destroy() {
          button.remove()
        },
      }
    },
  }
}

describe('pinning into the chat', () => {
  beforeEach(() => {
    // installTestAgent hands the fake agent to the page via window.ZidlAgent —
    // the real loadAgent resolves that directly, but loadAgent itself is
    // mocked module-wide above, so this stands in for that one behaviour.
    vi.mocked(loadAgent).mockImplementation(async () => (window as unknown as { ZidlAgent: AgentGlobal }).ZidlAgent)
    installTestExcalidraw()
    // jsdom does not implement elementFromPoint at all; captureMark's hit test
    // just needs some element back, as the other pin-capture tests in this
    // suite already stub it.
    document.elementFromPoint = () => document.body
  })
  afterEach(() => {
    delete (window as unknown as { ZidlExcalidraw?: unknown }).ZidlExcalidraw
  })

  // Picking an element in the chat frames the question; it does not file a
  // bug. The chip is context, and the board stays as the reader left it.
  it("fills the chip from the chat's Select element without filing a task", async () => {
    writeApiKey('openai', 'sk-test')
    writeSlice('ai', { provider: 'openai', model: 'gpt-x' })
    const agent = installTestAgent()
    mount()

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Select an element' }))
    await userEvent.click(await screen.findByTestId('zidl-capture'))

    await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('New pin'))
    expect(screen.queryByPlaceholderText('Short summary of the task')).not.toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'the label is wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(agent.runAgent).toHaveBeenCalled())
    expect(boardApi.createTask).not.toHaveBeenCalled()
  })

  // Recorded calls ride along with the next message, to the model only.
  it('records network calls and sends them with the next message', async () => {
    writeApiKey('openai', 'sk-test')
    writeSlice('ai', { provider: 'openai', model: 'gpt-x' })
    const agent = installTestAgent()
    const original = window.fetch
    window.fetch = vi.fn(async () => new Response('{"error":"boom"}', { status: 500, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
    try {
      mount()
      await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Record network calls' }))
      await window.fetch('/api/orders', { method: 'POST', body: '{"qty":1}' })
      await waitFor(() => expect(screen.getByTestId('zidl-chat-network')).toHaveTextContent('Recording network · 1 call'))
      await userEvent.click(screen.getByRole('button', { name: 'Stop recording network calls' }))
      expect(screen.getByTestId('zidl-chat-network')).toHaveTextContent('1 call')

      await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'why does ordering fail')
      await userEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(agent.runAgent).toHaveBeenCalled())

      const history = (agent.runAgent as any).mock.calls[0][0].history
      const sent = history[history.length - 1].text
      expect(sent).toContain('- POST /api/orders → 500')
      expect(sent).toContain('response: {"error":"boom"}')
      expect(sent.endsWith('why does ordering fail')).toBe(true)
      // Taken by the send: nothing waits for the next one.
      await waitFor(() => expect(screen.queryByTestId('zidl-chat-network')).not.toBeInTheDocument())
    } finally {
      resetNetworkRecorder()
      window.fetch = original
    }
  })

  // The pick is the model's context even though no task holds it.
  it("hands the chat's selected element to the model", async () => {
    writeApiKey('openai', 'sk-test')
    writeSlice('ai', { provider: 'openai', model: 'gpt-x' })
    const agent = installTestAgent()
    const target = document.createElement('button')
    target.id = 'picked'
    document.body.appendChild(target)
    document.elementFromPoint = () => target
    mount()

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Select an element' }))
    await userEvent.click(await screen.findByTestId('zidl-capture'))
    await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('New pin'))

    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'the label is wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(agent.runAgent).toHaveBeenCalled())

    const { runTool } = (agent.runAgent as any).mock.calls[0][0]
    await runTool({ id: 't', name: 'task_context', input: {} })
    ;(agent.runTool as any).mock.calls[0][1].taskContext()
    const input = (agent.buildTaskContext as any).mock.calls[0][0]
    expect(input.task).toBeUndefined()
    expect(input.pin?.cssPath).toBe('#picked')
    target.remove()
  })

  // The toolbar tool files tasks: its pick opens the task drawer, model or not.
  it('opens the task drawer from the toolbar pin, even with a model connected', async () => {
    writeApiKey('openai', 'sk-test')
    writeSlice('ai', { provider: 'openai', model: 'gpt-x' })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pin bug' }))
    await userEvent.click(await screen.findByTestId('zidl-capture'))

    expect(await screen.findByPlaceholderText('Short summary of the task')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-chat-chip')).not.toBeInTheDocument()
  })

  describe('selecting an element', () => {
    let target: HTMLElement
    beforeEach(() => {
      target = document.createElement('button')
      target.id = 'target'
      target.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 30, right: 110, bottom: 50, x: 10, y: 20, toJSON() {} }) as DOMRect
      document.body.appendChild(target)
      document.elementFromPoint = () => target
    })
    afterEach(() => target.remove())

    // The chat's button is always a selector, whatever the toolbar is set to.
    it('previews and outlines from the chat in Marker style too, replacing the task in context', async () => {
      writeUiState({ pinStyle: 'marker', drawer: true, tab: 'tasks' })
      mount()
      await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Ask AI about Buy button broken' }))
      await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('Buy button broken'))

      await userEvent.click(screen.getByRole('button', { name: 'Select an element' }))
      const layer = await screen.findByTestId('zidl-capture')
      expect(layer).toHaveAttribute('data-capture-mode', 'select')
      fireEvent.mouseMove(layer, { clientX: 20, clientY: 30 })
      expect((await screen.findByTestId('zidl-select-preview')).style.width).toBe('100px')

      await userEvent.click(layer)
      await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('New pin'))
      expect(await screen.findByTestId('zidl-context-outline')).toHaveTextContent('In chat')
      expect(screen.queryByPlaceholderText('Short summary of the task')).not.toBeInTheDocument()
    })

    it('previews from the toolbar in Select style, and the pick opens the task drawer', async () => {
      writeUiState({ pinStyle: 'select' })
      mount()
      await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Pin bug' }))
      const layer = await screen.findByTestId('zidl-capture')
      expect(layer).toHaveAttribute('data-capture-mode', 'select')
      fireEvent.mouseMove(layer, { clientX: 20, clientY: 30 })
      expect(await screen.findByTestId('zidl-select-preview')).toBeInTheDocument()

      await userEvent.click(layer)
      expect(await screen.findByPlaceholderText('Short summary of the task')).toBeInTheDocument()
    })

    it('keeps the toolbar pin a plain marker in Marker style', async () => {
      writeUiState({ pinStyle: 'marker' })
      mount()
      await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Pin bug' }))
      const layer = await screen.findByTestId('zidl-capture')
      expect(layer).toHaveAttribute('data-capture-mode', 'pin')
      fireEvent.mouseMove(layer, { clientX: 20, clientY: 30 })
      expect(screen.queryByTestId('zidl-select-preview')).not.toBeInTheDocument()
    })
  })

  it('picks the toolbar pin style in Settings, and remembers it; the chat keeps its selector', async () => {
    writeUiState({ pinStyle: 'marker' })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const dialog = await screen.findByRole('complementary', { name: 'Settings' })
    expect(within(dialog).getByRole('radio', { name: 'Marker' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Select element' }))
    expect(readUiState().pinStyle).toBe('select')
    expect(within(dialog).getByRole('radio', { name: 'Select element' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Marker' }))
    expect(readUiState().pinStyle).toBe('marker')
    expect(screen.getByRole('button', { name: 'Select an element' })).toBeInTheDocument()
  })

  it('streams the reply into the thread and lists what changed', async () => {
    writeApiKey('openai', 'sk-test')
    writeSlice('ai', { provider: 'openai', model: 'gpt-x' })
    installTestAgent({ text: 'Fixed the label', change: { path: 'src/App.tsx', added: 1, removed: 1, diff: '-a\n+b\n' } })
    mount()

    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'fix it')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Fixed the label')).toBeInTheDocument()
    expect(await screen.findByTestId('zidl-changed-files')).toHaveTextContent('src/App.tsx')

    // The diff reads beside the conversation rather than inside it.
    await userEvent.click(screen.getByRole('button', { name: 'View diff src/App.tsx' }))
    const diff = await screen.findByRole('complementary', { name: 'Diff' })
    // The +/- marker sits in its own column, so the row reads "+b" across two spans.
    expect(diff.querySelector('[data-kind="add"]')?.textContent).toBe('+b')
    expect(within(diff).getByText('src/App.tsx')).toBeInTheDocument()

    await userEvent.click(within(diff).getByRole('button', { name: 'Close diff' }))
    expect(screen.queryByRole('complementary', { name: 'Diff' })).toBeNull()
  })

  it('offers Connect a model when there is a key but no model chosen', async () => {
    writeApiKey('openai', 'sk-test')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Connect a model' }))
    expect(await screen.findByTestId('zidl-connect-model')).toBeInTheDocument()
  })
})

describe('New chat and Past chats', () => {
  const earlier: ChatMessage = { id: 'e1', taskId: PROJECT_THREAD_ID, role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'an earlier question' }] }
  beforeEach(() => {
    writeApiKey('openai', 'sk-test')
    writeAiSettings({ provider: 'openai', model: 'gpt-x' })
    vi.spyOn(chatApi, 'fetchChat').mockImplementation(async (_a, _k, _p, threadId) => ({
      messages: threadId === PROJECT_THREAD_ID ? [earlier] : [],
      changes: [],
    }))
    vi.spyOn(chatApi, 'putChatMessage').mockResolvedValue(undefined)
    vi.spyOn(chatApi, 'fetchChatThreads').mockResolvedValue([])
    vi.mocked(loadAgent).mockImplementation(async () => (window as unknown as { ZidlAgent: AgentGlobal }).ZidlAgent)
  })
  const openChat = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'AI chat' }))
  }

  it('New chat empties the thread and drops the chip', async () => {
    installTestAgent()
    mount()
    await openChat()
    expect(await screen.findByText('an earlier question')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'New chat' }))
    await waitFor(() => expect(screen.queryByText('an earlier question')).not.toBeInTheDocument())
    expect(screen.queryByTestId('zidl-chat-chip')).not.toBeInTheDocument()

    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'fresh start')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(chatApi.putChatMessage).toHaveBeenCalled())
    expect((vi.mocked(chatApi.putChatMessage).mock.calls[0][3] as ChatMessage).taskId).toMatch(/^_chat_/)
  })

  it('New chat clears a task in context', async () => {
    // An empty thread, so the open tasks are offered to pick from.
    vi.mocked(chatApi.fetchChat).mockResolvedValue({ messages: [], changes: [] })
    installTestAgent()
    mount()
    await openChat()
    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
    await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('Buy button broken'))
    await userEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(screen.queryByTestId('zidl-chat-chip')).not.toBeInTheDocument()
  })

  it('New chat is disabled while a reply streams', async () => {
    const agent = installTestAgent()
    ;(agent as { runAgent: unknown }).runAgent = vi.fn(() => new Promise(() => {}))
    mount()
    await openChat()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toBeDisabled())
    await userEvent.type(screen.getByPlaceholderText('Ask Zidl to fix this…'), 'slow one')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled())
  })

  it('Past chats lists threads and switches to one', async () => {
    vi.mocked(chatApi.fetchChatThreads).mockResolvedValue([
      { id: '_chat_b', title: 'make the header sticky', updatedAt: Date.now(), messageCount: 2 },
    ])
    installTestAgent()
    mount()
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Past chats' }))
    await userEvent.click(await screen.findByText('make the header sticky'))
    await waitFor(() => expect(vi.mocked(chatApi.fetchChat).mock.calls.some((c) => c[3] === '_chat_b')).toBe(true))
    expect(readUiState().chatThreads).toEqual({ p1: '_chat_b' })
  })

  // With a task's chat on screen, the remembered task-less chat is not current.
  it('Past chats goes back to the remembered chat from a task chat', async () => {
    writeUiState({ chatThreads: { p1: '_chat_x' } })
    vi.mocked(chatApi.fetchChat).mockResolvedValue({ messages: [], changes: [] })
    vi.mocked(chatApi.fetchChatThreads).mockResolvedValue([
      { id: '_chat_x', title: 'the remembered one', updatedAt: Date.now(), messageCount: 1 },
    ])
    installTestAgent()
    mount()
    await openChat()
    await userEvent.click(await screen.findByRole('button', { name: /Buy button broken/ }))
    await waitFor(() => expect(screen.getByTestId('zidl-chat-chip')).toHaveTextContent('Buy button broken'))

    await userEvent.click(screen.getByRole('button', { name: 'Past chats' }))
    await userEvent.click(await screen.findByText('the remembered one'))
    await waitFor(() => expect(screen.queryByTestId('zidl-chat-chip')).not.toBeInTheDocument())
  })

  it('Past chats says when it cannot load', async () => {
    vi.mocked(chatApi.fetchChatThreads).mockRejectedValue(new Error('404'))
    installTestAgent()
    mount()
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Past chats' }))
    expect(await screen.findByText("Couldn't load past chats")).toBeInTheDocument()
  })

  it('hides both with no project', async () => {
    localStorage.clear()
    installTestAgent()
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await screen.findByRole('button', { name: 'Settings' })
    expect(screen.queryByRole('button', { name: 'New chat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Past chats' })).not.toBeInTheDocument()
  })
})

