import { describe, it, expect, beforeEach, vi } from 'vitest'
import { writeUiState } from '@/utils/uiState'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// The strip only renders with the drawing toolbar on screen, and `drawing`
// reverts to false if Excalidraw fails to load — which it always does in jsdom.
// Stubbing the loader is what lets draw mode actually engage here, the same way
// `useDrawLayer.test.ts` does it.
const mountHandle = {
  setActiveTool: vi.fn(),
  loadScene: vi.fn(),
  setScroll: vi.fn(),
  resetToolbar: vi.fn(),
  setInteracting: vi.fn(),
  setToolSelectable: vi.fn(),
  setPinBugMode: vi.fn(),
  setPinBugLocked: vi.fn(),
  setHidden: vi.fn(),
  destroy: vi.fn(),
}
vi.mock('../components/Excalidraw/utils/load', async (orig) => ({
  ...(await orig<typeof import('../components/Excalidraw/utils/load')>()),
  loadExcalidraw: vi.fn(async () => ({ mount: vi.fn(() => mountHandle) })),
}))

import * as stepBuffer from '@/utils/stepBuffer'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import { createSession, createTask, type Step } from '@common/session'
import type { ZidlConfig } from '../utils/config'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { loadExcalidraw } from '../components/Excalidraw/utils/load'
import { confirm } from './confirm'
import { writeActiveProject } from '@/utils/activeProject'

const CONFIG: ZidlConfig = {
  env: 'development',
  force: false,
  commit: 'sha1',
  apiBase: 'http://api.test',
  zidlKey: 'zk_1',
}
const PROJECT = { id: 'p1', name: 'Proj', writeKey: 'wk1' }

// The overlay renders into a `#zidl-root` container in the light DOM: Testing
// Library can query it, and the recorder excludes it exactly as it excludes the
// real (shadow-hosted) overlay — so the panel's own clicks never become steps.
// A real ShadowRoot is still passed through for the strip's toolbar anchoring.
function mount() {
  const shadowHost = document.createElement('div')
  document.body.appendChild(shadowHost)
  const shadowRoot = shadowHost.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  container.id = 'zidl-root'
  document.body.appendChild(container)
  return render(
    <DevScribeOverlay
      config={CONFIG}
      shadowRoot={shadowRoot}
      container={container}
    />,
    { container },
  )
}

/** A host-page button, outside the overlay, for the recorder to capture. */
function hostButton(name: string) {
  const el = document.createElement('button')
  el.setAttribute('aria-label', name)
  document.body.appendChild(el)
  return el
}

/** Click a host element and let the recorder's 300ms flush land. */
async function clickAndFlush(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 400))
  })
}

function step(over: Partial<Step> = {}): Step {
  return {
    id: 'st-1',
    t: 100,
    tabId: 'tab-a',
    kind: 'click',
    label: 'Clicked Buy now',
    url: 'http://localhost:4173/',
    route: '/',
    viewContext: '',
    ...over,
  }
}

/**
 * Mount and open the panel. Opening it turns draw mode on, which mounts the
 * toolbar — and the strip only rides along with that toolbar.
 */
async function mountOpen() {
  const rendered = mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Zidl' }))
  return rendered
}

const startRecording = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'Start recording' }))

beforeEach(async () => {
  vi.restoreAllMocks()
  await stepBuffer.clearSteps()
  localStorage.clear()
  // These tests work the task list, which is now behind the drawer.
  writeUiState({ drawer: true })
  sessionStorage.clear()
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

// Note on coverage: the auto-attach path (marking a task stops the recorder and
// moves the buffer onto that task) cannot be driven here — entering pin mode goes
// through the Excalidraw toolbar, which never mounts in jsdom. It is covered end
// to end in `e2e/step-recording.spec.ts` against a real browser. What this suite
// owns is the recorder's lifecycle, and the negative case: an EDIT must not
// consume a recording.
describe('DevScribeOverlay — step recording', () => {
  // The strip docks under the drawing toolbar; with no toolbar there is nothing
  // to dock to, so it rides with draw mode rather than floating on its own.
  it('shows no strip until the drawing toolbar is on screen', async () => {
    mount()
    await screen.findByRole('button', { name: 'Zidl' })
    expect(screen.queryByTestId('zidl-recorder-strip')).not.toBeInTheDocument()
  })

  it('shows the strip, idle, once draw mode is on', async () => {
    await mountOpen()
    const strip = await screen.findByTestId('zidl-recorder-strip')
    expect(strip).toHaveAttribute('data-state', 'idle')
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeInTheDocument()
  })

  // Draw mode makes the canvas swallow host clicks. Arming the recorder without
  // handing the page back would produce a recorder you cannot use the app under.
  it('hands the page back to the tester when recording starts', async () => {
    // Opening starts in interact mode, so press the toolbar's switch into draw
    // mode first. The toolbar is mocked; its handlers arrive in mount's options.
    let drawOpts: { onToggleInteract?: () => void } = {}
    vi.mocked(loadExcalidraw).mockResolvedValueOnce({
      mount: (_c: HTMLElement, o: { onToggleInteract?: () => void }) => ((drawOpts = o), mountHandle),
    } as never)
    await mountOpen()
    await waitFor(() => expect(drawOpts.onToggleInteract).toBeDefined())
    act(() => drawOpts.onToggleInteract!())
    const layer = screen.getByTestId('zidl-draw-layer')
    await waitFor(() => expect(layer.className).not.toContain('zidl-interacting'))
    expect(layer.style.pointerEvents).toBe('auto')

    await startRecording()

    expect(layer.className).toContain('zidl-interacting')
    expect(layer.style.pointerEvents).toBe('none')
  })

  it('captures nothing until Start is pressed', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await screen.findByTestId('zidl-recorder-strip')

    await clickAndFlush(target)
    expect(await stepBuffer.listSteps()).toEqual([])
  })

  it('captures once Start is pressed, and counts on the strip', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()

    await clickAndFlush(target)
    await waitFor(async () => {
      expect((await stepBuffer.listSteps()).map((s) => s.label)).toContain('Clicked Buy now')
    })
    const strip = screen.getByTestId('zidl-recorder-strip')
    expect(strip).toHaveAttribute('data-state', 'recording')
    await waitFor(() => expect(strip).toHaveTextContent('1 step'))
  })

  it('pause suspends capture; resume continues it', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await userEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveAttribute('data-state', 'paused')
    // Anything captured before the pause is irrelevant to this assertion.
    await stepBuffer.clearSteps()

    await clickAndFlush(target)
    expect(await stepBuffer.listSteps()).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    await clickAndFlush(target)
    await waitFor(async () => {
      expect((await stepBuffer.listSteps()).map((s) => s.label)).toContain('Clicked Buy now')
    })
  })

  // Stop is a discard, not a save. The buffer must be gone from the table too,
  // or the next take inherits the abandoned one.
  it('stop discards the buffer and returns to idle', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await clickAndFlush(target)
    await waitFor(async () => expect(await stepBuffer.listSteps()).toHaveLength(1))

    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')

    await waitFor(async () => expect(await stepBuffer.listSteps()).toEqual([]))
    const strip = screen.getByTestId('zidl-recorder-strip')
    expect(strip).toHaveAttribute('data-state', 'idle')
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeInTheDocument()
  })

  it('stopping detaches the listeners, so later host clicks are not captured', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')

    await clickAndFlush(target)
    expect(await stepBuffer.listSteps()).toEqual([])
  })

  // The strip lives with the toolbar, which goes away with the panel. A take
  // left running would keep capturing with no visible control, so closing is
  // read as abandoning it — and abandoning discards.
  it('closing the panel stops the recording and discards the buffer', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await clickAndFlush(target)
    await waitFor(async () => expect(await stepBuffer.listSteps()).toHaveLength(1))

    await userEvent.click(screen.getByRole('button', { name: 'Close panel' }))

    await waitFor(async () => expect(await stepBuffer.listSteps()).toEqual([]))
    // Reopening comes back to a clean idle strip, not a resumed take.
    await userEvent.click(await screen.findByRole('button', { name: 'Zidl' }))
    expect(await screen.findByTestId('zidl-recorder-strip')).toHaveAttribute('data-state', 'idle')
  })

  it('closing the panel detaches the listeners, so later host clicks are not captured', async () => {
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await userEvent.click(screen.getByRole('button', { name: 'Close panel' }))

    await clickAndFlush(target)
    expect(await stepBuffer.listSteps()).toEqual([])
  })

  // The step buffer survives a reload by design (D4). If the recorder came back
  // idle, those steps could never be attached to anything — so the phase is
  // persisted alongside the buffer and re-armed on mount.
  it('resumes an in-progress recording across a reload', async () => {
    const target = hostButton('Buy now')
    const first = await mountOpen()
    await startRecording()
    await clickAndFlush(target)
    await waitFor(async () => expect(await stepBuffer.listSteps()).toHaveLength(1))

    // Tear the page down and bring it back, buffer and all.
    first.unmount()
    document.body.innerHTML = ''
    const target2 = hostButton('Checkout')
    mount()

    const strip = await screen.findByTestId('zidl-recorder-strip')
    expect(strip).toHaveAttribute('data-state', 'recording')
    // Still capturing, and still holding what it captured before the reload.
    await clickAndFlush(target2)
    await waitFor(async () => {
      expect((await stepBuffer.listSteps()).map((s) => s.label)).toEqual([
        'Clicked Buy now',
        'Clicked Checkout',
      ])
    })
  })

  it('comes back idle across a reload when the recording was stopped', async () => {
    const first = await mountOpen()
    await startRecording()
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')

    first.unmount()
    document.body.innerHTML = ''
    const target = hostButton('Buy now')
    mount()

    expect(await screen.findByTestId('zidl-recorder-strip')).toHaveAttribute('data-state', 'idle')
    await clickAndFlush(target)
    expect(await stepBuffer.listSteps()).toEqual([])
  })

  // Marking a task ends a recording — but `handleSaveTask` also fires for edits,
  // and an edit must leave the take alone. Otherwise renaming a task mid-session
  // silently swallows the recording meant for the next one.
  it('editing an existing task does not consume the recording', async () => {
    const task = createTask({ route: '/', title: 'Broken checkout' })
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [task]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await clickAndFlush(target)
    await waitFor(async () => expect(await stepBuffer.listSteps()).toHaveLength(1))

    await userEvent.click(await screen.findByText('Broken checkout'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => {
      const call = vi.mocked(boardApi.updateTask).mock.calls.find(([, , , t]) => t.id === task.id)
      expect(call?.[3].steps ?? []).toEqual([])
    })
    // The recording is untouched and still running.
    expect(await stepBuffer.listSteps()).toHaveLength(1)
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveAttribute('data-state', 'recording')
  })

  // Re-pinning goes through the same draftMark the panel's own "Pin element"
  // uses — but on an EXISTING task it is still an edit, so it must not steal the
  // take. Widening the attach guard to every draftMark made an edit eat it.
  it('re-pinning an existing task does not consume the recording', async () => {
    const task = createTask({ route: '/', title: 'Broken checkout' })
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [task]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    // A host element for the re-pin to resolve to. jsdom does no layout and has
    // no elementFromPoint, so both are stubbed.
    const pinTarget = document.createElement('a')
    pinTarget.id = 'repin'
    pinTarget.getBoundingClientRect = () =>
      ({ left: 10, top: 20, width: 80, height: 30 }) as DOMRect
    document.body.appendChild(pinTarget)
    document.elementFromPoint = () => pinTarget
    const target = hostButton('Buy now')
    await mountOpen()
    await startRecording()
    await clickAndFlush(target)
    await waitFor(async () => expect(await stepBuffer.listSteps()).toHaveLength(1))

    await userEvent.click(await screen.findByText('Broken checkout'))
    await userEvent.click(await screen.findByRole('button', { name: /pin element/i }))
    await userEvent.click(screen.getByTestId('zidl-capture'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))

    await waitFor(() => {
      const call = vi.mocked(boardApi.updateTask).mock.calls.find(([, , , t]) => t.id === task.id)
      // The re-pin landed…
      expect(call?.[3].pin?.cssPath).toBe('#repin')
      // …and the take meant for the NEXT task is untouched.
      expect(call?.[3].steps ?? []).toEqual([])
    })
    // …still running.
    expect(await stepBuffer.listSteps()).toHaveLength(1)
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveAttribute('data-state', 'recording')
  })

  it('removes a step from the task when its row is deleted', async () => {
    const task = createTask({ route: '/', title: 'Broken checkout' })
    task.steps = [step()]
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [task]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    mount()

    await userEvent.click(await screen.findByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByText('Broken checkout'))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete step 1' }))
    await confirm()
    await waitFor(() => {
      const call = vi.mocked(boardApi.updateTask).mock.calls.find(([, , , t]) => t.id === task.id)
      expect(call?.[3].steps).toEqual([])
    })
  })

  // React ignores the promise an async onClick handler returns, so an IndexedDB
  // failure inside it becomes an unhandled rejection unless the handler body
  // catches its own errors — the SDK's "never throw into the host page"
  // contract applies here too.
  // useBoardStore's deleteStep has no try/catch of its own — it goes through the
  // same optimistic write() every task edit does, so a failure here surfaces as
  // a generic task-write failure rather than the old store-specific message.
  it('logs and swallows a board-write failure during step delete rather than throwing', async () => {
    const task = createTask({ route: '/', title: 'Broken checkout' })
    task.steps = [step()]
    const seeded = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    seeded.tasks = [task]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board: seeded })
    mount()

    await userEvent.click(await screen.findByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByText('Broken checkout'))

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(boardApi, 'updateTask').mockRejectedValueOnce(new Error('board unreachable'))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete step 1' }))
    await confirm()

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('[zidl] the task write failed', expect.any(Error))
    })
    errorSpy.mockRestore()
  })

  it('logs and swallows a store failure when discarding the buffer', async () => {
    await mountOpen()
    await startRecording()

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(stepBuffer, 'clearSteps').mockRejectedValueOnce(new Error('idb blocked'))
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        '[zidl] discarding the step buffer failed',
        expect.any(Error),
      )
    })
    errorSpy.mockRestore()
  })
})
