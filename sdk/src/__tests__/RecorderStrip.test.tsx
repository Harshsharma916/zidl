import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecorderStrip, { type RecorderState } from '../components/DevScribePanel/modules/Recorder/RecorderStrip'
import { confirm } from './confirm'

function mountShadow(): ShadowRoot {
  const host = document.createElement('div')
  host.id = 'zidl-root'
  document.body.appendChild(host)
  return host.attachShadow({ mode: 'open' })
}

// Portaled into the toolbar, the strip is inside the shadow root and out of
// `screen`'s reach.
const stripIn = (el: ParentNode) =>
  el.querySelector('[data-testid="zidl-recorder-strip"]') as HTMLElement | null

function fakeToolbar(shadow: ShadowRoot) {
  const el = document.createElement('div')
  el.className = 'Island App-toolbar'
  const grid = document.createElement('div')
  grid.className = 'Stack Stack_horizontal'
  el.appendChild(grid)
  shadow.appendChild(el)
  return { toolbar: el, grid }
}

const settle = async () => {
  await act(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    await new Promise((r) => requestAnimationFrame(() => r(null)))
  })
}

const noop = () => {}

function renderStrip(
  shadow: ShadowRoot,
  state: RecorderState,
  count = 0,
  handlers: Partial<{
    onStart: () => void
    onPause: () => void
    onResume: () => void
    onStop: () => void
  }> = {},
) {
  return render(
    <RecorderStrip
      shadowRoot={shadow}
      state={state}
      count={count}
      onStart={handlers.onStart ?? noop}
      onPause={handlers.onPause ?? noop}
      onResume={handlers.onResume ?? noop}
      onStop={handlers.onStop ?? noop}
    />,
  )
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('RecorderStrip', () => {
  it('idle: offers only start, and shows no step count', () => {
    const shadow = mountShadow()
    renderStrip(shadow, 'idle')
    const strip = screen.getByTestId('zidl-recorder-strip')
    expect(strip).toHaveTextContent('Record steps')
    // No running count while idle — there is no buffer to count.
    expect(strip.textContent).not.toMatch(/\d+ steps?/)
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pause|Stop/ })).not.toBeInTheDocument()
  })

  it('starts on demand', async () => {
    const shadow = mountShadow()
    const onStart = vi.fn()
    renderStrip(shadow, 'idle', 0, { onStart })
    await userEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(onStart).toHaveBeenCalled()
  })

  it('recording: shows the running count with pause and stop, and no start', () => {
    const shadow = mountShadow()
    renderStrip(shadow, 'recording', 12)
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveTextContent('Recording · 12 steps')
    expect(screen.getByRole('button', { name: 'Pause recording' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop and discard recording' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start recording' })).not.toBeInTheDocument()
  })

  it('singularises a one-step count', () => {
    const shadow = mountShadow()
    renderStrip(shadow, 'recording', 1)
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveTextContent('Recording · 1 step')
  })

  it('offers pause while recording and resume while paused', async () => {
    const shadow = mountShadow()
    const onPause = vi.fn()
    const onResume = vi.fn()
    const { rerender } = renderStrip(shadow, 'recording', 3, { onPause, onResume })
    await userEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    expect(onPause).toHaveBeenCalled()

    rerender(
      <RecorderStrip
        shadowRoot={shadow}
        state="paused"
        count={3}
        onStart={noop}
        onPause={onPause}
        onResume={onResume}
        onStop={noop}
      />,
    )
    expect(screen.getByTestId('zidl-recorder-strip')).toHaveTextContent('Paused · 3 steps')
    await userEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    expect(onResume).toHaveBeenCalled()
  })

  it('stops on demand from both recording and paused', async () => {
    const shadow = mountShadow()
    const onStop = vi.fn()
    const { rerender } = renderStrip(shadow, 'recording', 4, { onStop })
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')
    expect(onStop).toHaveBeenCalledTimes(1)

    rerender(
      <RecorderStrip
        shadowRoot={shadow}
        state="paused"
        count={4}
        onStart={noop}
        onPause={noop}
        onResume={noop}
        onStop={onStop}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard recording' }))
    await confirm('Discard')
    expect(onStop).toHaveBeenCalledTimes(2)
  })

  it('rides in the toolbar: a cell at the end of the tools grid, behind a divider', async () => {
    const shadow = mountShadow()
    const { grid } = fakeToolbar(shadow)
    renderStrip(shadow, 'recording', 1)
    await settle()
    const slot = grid.querySelector('.zidl-recorder-slot') as HTMLElement
    expect(slot).toBeTruthy()
    expect(slot.previousElementSibling?.className).toContain('zidl-divider--rec')
    expect(stripIn(slot)).toBeTruthy()
    expect(stripIn(slot)).toHaveTextContent('Recording · 1 step')
    // The toolbar is the surface now, so the strip drops its own positioning.
    expect(stripIn(slot)?.style.left).toBe('')
    expect(screen.queryByTestId('zidl-recorder-strip')).toBeNull()
  })

  it('rides in the toolbar while idle too — the strip is always on screen', async () => {
    const shadow = mountShadow()
    const { grid } = fakeToolbar(shadow)
    renderStrip(shadow, 'idle')
    await settle()
    expect(stripIn(grid.querySelector('.zidl-recorder-slot')!)).toHaveTextContent('Record steps')
  })

  it('follows a toolbar Excalidraw re-rendered out from under it', async () => {
    const shadow = mountShadow()
    const first = fakeToolbar(shadow)
    renderStrip(shadow, 'recording', 1)
    await settle()
    first.toolbar.remove()
    const next = fakeToolbar(shadow)
    await settle()
    expect(stripIn(next.grid.querySelector('.zidl-recorder-slot')!)).toBeTruthy()
  })

  it('stands free when there is no toolbar on screen', async () => {
    const shadow = mountShadow()
    renderStrip(shadow, 'recording', 1)
    await settle()
    const strip = screen.getByTestId('zidl-recorder-strip')
    expect(strip.style.left).toBe('50%')
    expect(shadow.querySelector('.zidl-recorder-slot')).toBeNull()
  })
})
