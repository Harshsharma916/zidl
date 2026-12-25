import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { writeUiState } from '@/utils/uiState'
import * as api from '@/utils/api'
import * as boardApi from '@/utils/boardApi'
import * as chatApi from '@/utils/chatApi'
import * as bridge from '@/utils/bridge'
import { writeAiSettings } from '@/utils/aiSettings'
import { createSession, createTask } from '@common/session'
import DevScribeOverlay from '../components/DevScribePanel/DevScribeOverlay'
import { writeActiveProject } from '@/utils/activeProject'
import type { MountOpts } from '../components/Excalidraw/utils/load'

const SHOT = { mediaType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', bytes: 3, width: 1, height: 1 }
const captureRegion = vi.fn(async () => SHOT)
vi.mock('@/utils/loadCapture', () => ({ loadCapture: vi.fn(async () => ({ captureRegion })) }))

let mountOpts: MountOpts | null = null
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
  loadExcalidraw: vi.fn(async () => ({
    mount: vi.fn((_el: HTMLElement, opts: MountOpts) => {
      mountOpts = opts
      return mountHandle
    }),
  })),
}))

function mount() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const shadowRoot = container.attachShadow({ mode: 'open' })
  render(
    <DevScribeOverlay
      config={{ env: 'development', force: true, apiBase: 'http://api.test', zidlKey: 'zk_1' }}
      shadowRoot={shadowRoot}
      container={container}
    />,
  )
  return { container }
}

async function dragOver() {
  const layer = await screen.findByTestId('zidl-screenshot')
  await act(async () => void fireEvent.mouseDown(layer, { button: 0, clientX: 10, clientY: 10 }))
  await act(async () => void fireEvent.mouseMove(window, { clientX: 200, clientY: 150 }))
  await act(async () => void fireEvent.mouseUp(window, { button: 0, clientX: 200, clientY: 150 }))
}

beforeEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
  mountOpts = null
  captureRegion.mockClear()
  writeUiState({ drawer: true })
  writeActiveProject({ id: 'p1', name: 'Proj', writeKey: 'wk1' })
  vi.spyOn(api, 'listTeams').mockResolvedValue([])
  vi.spyOn(api, 'fetchBoard').mockResolvedValue({
    board: createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' }),
  })
  vi.spyOn(boardApi, 'createTask').mockImplementation(async (_b, _k, _p, t) => t)
})
afterEach(() => vi.restoreAllMocks())

describe('screenshots', () => {
  it('from the toolbar: hides Zidl, then opens a new task with the capture attached', async () => {
    const { container } = mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await waitFor(() => expect(mountOpts?.onScreenshot).toBeTypeOf('function'))

    await act(async () => mountOpts!.onScreenshot!())
    expect(container.classList.contains('zidl-screenshotting')).toBe(true)
    await dragOver()

    expect(captureRegion).toHaveBeenCalledWith(window, { x: 10, y: 10, width: 190, height: 140 })
    expect(await screen.findByAltText('Attached screenshot')).toHaveAttribute('src', SHOT.dataUrl)
    expect(screen.getByPlaceholderText('Short summary of the task')).toHaveValue('')
    expect(container.classList.contains('zidl-screenshotting')).toBe(false)
  })

  it('from the task drawer: attaches to the task being written', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'New task' }))
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'Broken header')
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot' }))
    await dragOver()

    expect(await screen.findByAltText('Attached screenshot')).toHaveAttribute('src', SHOT.dataUrl)
    expect(screen.getByPlaceholderText('Short summary of the task')).toHaveValue('Broken header')
  })

  it('Escape cancels the capture and leaves the drawer open', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'New task' }))
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot' }))
    await screen.findByTestId('zidl-screenshot')
    await act(async () => void fireEvent.keyDown(window, { key: 'Escape' }))

    expect(screen.queryByTestId('zidl-screenshot')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Short summary of the task')).toBeInTheDocument()
    expect(captureRegion).not.toHaveBeenCalled()
  })
})

describe('a toolbar screenshot and switching tasks', () => {
  it('stays with the task it was taken for', async () => {
    const board = createSession({ title: 'T', target: 'http://localhost:4173/', targetKind: 'localhost' })
    board.tasks = [createTask({ route: '/', title: 'Task A' }), createTask({ route: '/', title: 'Task B' })]
    vi.spyOn(api, 'fetchBoard').mockResolvedValue({ board })
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByText('Task A'))
    await waitFor(() => expect(mountOpts?.onScreenshot).toBeTypeOf('function'))
    await act(async () => mountOpts!.onScreenshot!())
    await dragOver()
    expect(await screen.findByAltText('Attached screenshot')).toBeInTheDocument()

    await userEvent.click(screen.getByText('Task B'))
    await waitFor(() => expect(screen.getByPlaceholderText('Short summary of the task')).toHaveValue('Task B'))
    expect(screen.queryByAltText('Attached screenshot')).not.toBeInTheDocument()
  })
})

describe('screenshots in the chat', () => {
  it('captures into the composer, then sends it to Claude Code and keeps it in the thread', async () => {
    writeAiSettings({ provider: 'claude-code', model: null })
    bridge.writeBridgeToken('tok')
    vi.spyOn(bridge, 'fetchBridgeHealth').mockResolvedValue({ ok: true, protocol: 1, needsToken: false, images: true })
    vi.spyOn(bridge, 'fetchBridgeChanges').mockResolvedValue([])
    vi.spyOn(chatApi, 'fetchChat').mockResolvedValue({ messages: [], changes: [] })
    vi.spyOn(chatApi, 'fetchProjectChanges').mockResolvedValue([])
    const put = vi.spyOn(chatApi, 'putChatMessage').mockResolvedValue(undefined as never)
    const putImage = vi.spyOn(chatApi, 'putChatImage').mockResolvedValue(undefined)
    const run = vi.spyOn(bridge, 'streamBridgeRun').mockImplementation(async function* () {
      yield { type: 'zidl_done', code: 0 }
    })
    writeUiState({ drawer: false })

    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Zidl' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Screenshot an area' }))
    await dragOver()

    expect(await screen.findByAltText('Screenshot to send')).toHaveAttribute('src', SHOT.dataUrl)
    await userEvent.type(screen.getByPlaceholderText(/Ask Zidl/), 'why is this red?')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(run.mock.calls[0][1].images).toEqual([{ mediaType: 'image/png', data: 'AAAA' }])
    expect(screen.queryByAltText('Screenshot to send')).not.toBeInTheDocument()
    expect(await screen.findByTestId('zidl-thread-image')).toBeInTheDocument()
    await waitFor(() => expect(put).toHaveBeenCalled())
    const saved = put.mock.calls[0].find((a) => a && typeof a === 'object' && 'parts' in a) as { parts: { imageId?: string }[] }
    expect(saved.parts).toEqual([
      { type: 'image', mediaType: 'image/png', imageId: expect.any(String) },
      { type: 'text', text: 'why is this red?' },
    ])
    // The bytes went up on their own, under the id the message names.
    expect(putImage).toHaveBeenCalledWith(expect.any(String), 'zk_1', 'p1', expect.any(String), saved.parts[0].imageId, {
      mediaType: 'image/png',
      data: 'AAAA',
    })
  })
})
