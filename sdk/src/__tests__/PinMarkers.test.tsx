import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { Task, Pin } from '@common/session'
import PinMarkers from '../components/DevScribePanel/modules/PinCapture/PinMarkers'
import { rememberFocusedPin } from '../utils/pinFocus'
import { FOCUS_MS } from '../components/DevScribePanel/modules/PinCapture/hooks/useFocusedPin'
import { SETTLE_FRAMES } from '../components/DevScribePanel/modules/PinCapture/hooks/useAnchorSettle'

const pin = (over: Partial<Pin> = {}): Pin => ({
  locator: '',
  locatorMethod: '',
  xNorm: 0.5,
  yNorm: 0.5,
  captureW: 1000,
  captureH: 800,
  ...over,
})

// A pin anchored to `cssPath` at the centre of the element's box.
const anchored = (cssPath: string, over: Partial<Pin> = {}): Pin =>
  pin({ cssPath, offsetXNorm: 0.5, offsetYNorm: 0.5, ...over })

function task(id: string, over: Partial<Task>): Task {
  return {
    id,
    route: '/',
    title: `task ${id}`,
    description: '',
    severity: 'med',
    status: 'open',
    createdAt: 0,
    updatedAt: 0,
    ...over,
  }
}

// jsdom does no layout, so every host element carries a stubbed rect.
function hostEl(id: string, rect: Partial<DOMRect> = {}): HTMLElement {
  const el = document.createElement('div')
  el.id = id
  const box = { left: 100, top: 200, width: 40, height: 20, ...rect }
  el.getBoundingClientRect = () => box as DOMRect
  document.body.appendChild(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('PinMarkers', () => {
  it('outlines each pinned element in Select style, instead of a dot', () => {
    hostEl('one', { left: 100, top: 200, width: 40, height: 20 })
    render(
      <PinMarkers tasks={[task('a', { pin: anchored('#one') })]} route="/" viewContext="" pinStyle="select" />,
    )
    expect(screen.queryByTestId('zidl-pin-marker')).not.toBeInTheDocument()
    const box = screen.getByTestId('zidl-pin-outline')
    expect([box.style.left, box.style.top, box.style.width, box.style.height]).toEqual([
      '100px',
      '200px',
      '40px',
      '20px',
    ])
  })

  it('in Select style, fills only the selected task\'s element and borders the rest', () => {
    hostEl('one')
    hostEl('two')
    const tasks = [task('a', { pin: anchored('#one') }), task('b', { pin: anchored('#two') })]
    const { rerender } = render(<PinMarkers tasks={tasks} route="/" viewContext="" pinStyle="select" />)
    expect(screen.getAllByTestId('zidl-pin-outline').map((o) => o.dataset.filled)).toEqual([undefined, undefined])

    rerender(<PinMarkers tasks={tasks} route="/" viewContext="" pinStyle="select" selectedId="b" />)
    expect(screen.getAllByTestId('zidl-pin-outline').map((o) => o.dataset.filled)).toEqual([undefined, 'true'])
  })

  it('renders a marker at the pinned spot inside each resolved element', () => {
    hostEl('one', { left: 100, top: 200, width: 40, height: 20 })
    hostEl('two', { left: 300, top: 40, width: 100, height: 50 })
    const tasks = [
      task('a', { pin: anchored('#one') }),
      task('b', { pin: anchored('#two') }),
      task('c', {}), // no pin
      task('d', { route: '/other', pin: anchored('#one') }), // other route
    ]
    render(<PinMarkers tasks={tasks} route="/" viewContext="" />)

    const markers = screen.getAllByTestId('zidl-pin-marker')
    expect(markers).toHaveLength(2)
    expect(markers[0].style.left).toBe('120px') // 100 + 0.5*40
    expect(markers[0].style.top).toBe('210px') // 200 + 0.5*20
    expect(markers[1].style.left).toBe('350px') // 300 + 0.5*100
    expect(markers[1].style.top).toBe('65px') // 40 + 0.5*50
  })

  it('anchors the marker to its host element so it tracks nested-container scroll', () => {
    const target = hostEl('host-el')
    let rect = { left: 100, top: 200, width: 40, height: 20 }
    target.getBoundingClientRect = () => rect as DOMRect

    render(
      <PinMarkers tasks={[task('e', { pin: anchored('#host-el') })]} route="/" viewContext="" />,
    )
    const m = screen.getByTestId('zidl-pin-marker')
    expect(m.style.left).toBe('120px')
    expect(m.style.top).toBe('210px')

    // The element scrolls up 80px inside its container (window did NOT move).
    // A capture-phase scroll listener catches the container's scroll event.
    rect = { ...rect, top: 120 }
    act(() => {
      target.dispatchEvent(new Event('scroll'))
    })
    expect(m.style.top).toBe('130px') // 120 + 0.5*20
  })

  // Most locators are Playwright syntax — getByRole(...) etc. — which
  // querySelector throws on, so the separate CSS path is what actually anchors.
  it('anchors via the CSS path when the locator is not a CSS selector', () => {
    hostEl('host-el')
    const t = task('g', {
      pin: anchored('#host-el', {
        locator: "getByRole('button', { name: \"Buy now\" })",
        locatorMethod: 'role',
      }),
    })
    render(<PinMarkers tasks={[t]} route="/" viewContext="" />)

    const m = screen.getByTestId('zidl-pin-marker')
    expect(m.style.left).toBe('120px')
    expect(m.style.top).toBe('210px')
  })

  // A pin drawn at a guessed position is worse than no pin: it points at
  // whatever now occupies that spot. Nothing is drawn until the real element is
  // on screen to measure.
  describe('unplaceable pins', () => {
    it('renders no marker when the element cannot be resolved', () => {
      render(
        <PinMarkers tasks={[task('f', { pin: anchored('#nope') })]} route="/" viewContext="" />,
      )
      expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()
      expect(screen.queryByTestId('zidl-pin-layer')).toBeNull()
    })

    it('renders no marker for a pin with no anchoring data', () => {
      render(<PinMarkers tasks={[task('legacy', { pin: pin() })]} route="/" viewContext="" />)
      expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()
    })

    it('renders no marker when the resolved element has an empty box', () => {
      hostEl('collapsed', { width: 0, height: 0 })
      render(
        <PinMarkers tasks={[task('z', { pin: anchored('#collapsed') })]} route="/" viewContext="" />,
      )
      expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()
    })

    // On reload the overlay mounts before the host app has rendered: embed.js is
    // a classic script, so it runs ahead of the host's deferred module script,
    // and the task list resolves from IndexedDB before the host has painted.
    it('shows the marker once the host element finally renders', async () => {
      render(
        <PinMarkers tasks={[task('h', { pin: anchored('#late-el') })]} route="/" viewContext="" />,
      )
      expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()

      act(() => {
        hostEl('late-el')
      })

      // No scroll, no resize — the host rendering is the only thing that happened.
      const m = await screen.findByTestId('zidl-pin-marker')
      expect(m.style.left).toBe('120px')
      expect(m.style.top).toBe('210px')
    })

    it('hides the marker again when its element leaves the DOM', async () => {
      const target = hostEl('host-el')
      render(
        <PinMarkers tasks={[task('i', { pin: anchored('#host-el') })]} route="/" viewContext="" />,
      )
      expect(screen.getByTestId('zidl-pin-marker')).toBeInTheDocument()

      act(() => {
        target.remove()
      })
      await waitFor(() => expect(screen.queryByTestId('zidl-pin-marker')).toBeNull())
    })
  })

  // Route is not enough to scope a pin: a modal opening does not change the URL,
  // so a base-page pin would otherwise float on top of the modal.
  describe('view-context scoping', () => {
    const basePin = () => task('base', { pin: anchored('#one') })
    const modalPin = () =>
      task('modal', { pin: anchored('#two', { viewContext: 'label:Edit profile' }) })

    it('hides base-page pins while a host modal is open', () => {
      hostEl('one')
      hostEl('two')
      render(
        <PinMarkers
          tasks={[basePin(), modalPin()]}
          route="/"
          viewContext="label:Edit profile"
        />,
      )
      const markers = screen.getAllByTestId('zidl-pin-marker')
      expect(markers).toHaveLength(1)
      expect(markers[0].title).toBe('task modal · Bug')
    })

    it('hides modal pins once the modal is closed', () => {
      hostEl('one')
      hostEl('two')
      render(<PinMarkers tasks={[basePin(), modalPin()]} route="/" viewContext="" />)
      const markers = screen.getAllByTestId('zidl-pin-marker')
      expect(markers).toHaveLength(1)
      expect(markers[0].title).toBe('task base · Bug')
    })

    it('hides pins from a different modal on the same route', () => {
      hostEl('one')
      hostEl('two')
      render(
        <PinMarkers
          tasks={[basePin(), modalPin()]}
          route="/"
          viewContext="label:Delete account"
        />,
      )
      expect(screen.queryByTestId('zidl-pin-layer')).toBeNull()
    })

    // Pins captured before view contexts existed have no key; they belong to
    // the base page so old sessions keep working.
    it('treats a pin with no recorded context as a base-page pin', () => {
      hostEl('one')
      render(<PinMarkers tasks={[basePin()]} route="/" viewContext="" />)
      expect(screen.getAllByTestId('zidl-pin-marker')).toHaveLength(1)
    })
  })

  it('renders nothing when the route has no pinned tasks', () => {
    render(
      <PinMarkers
        tasks={[task('x', { route: '/elsewhere', pin: anchored('#one') })]}
        route="/"
        viewContext=""
      />,
    )
    expect(screen.queryByTestId('zidl-pin-layer')).toBeNull()
  })
})

import type { Label } from '@common/labels'

const customLabels: Label[] = [{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }]

describe('PinMarkers label colour', () => {
  it('colours a marker by its task label', () => {
    hostEl('one')
    render(
      <PinMarkers
        tasks={[task('a', { label: 'feature', pin: anchored('#one') })]}
        route="/"
        viewContext=""
        labels={customLabels}
      />,
    )
    const marker = screen.getByTestId('zidl-pin-marker')
    expect(marker.style.getPropertyValue('--zidl-pin-color')).toBe('#52c41a')
  })

  it('colours a marker by a team custom label', () => {
    hostEl('one')
    render(
      <PinMarkers
        tasks={[task('a', { label: 'lbl_perf', pin: anchored('#one') })]}
        route="/"
        viewContext=""
        labels={customLabels}
      />,
    )
    expect(
      screen.getByTestId('zidl-pin-marker').style.getPropertyValue('--zidl-pin-color'),
    ).toBe('#13c2c2')
  })

  it('greys a marker whose label resolves to nothing', () => {
    hostEl('one')
    render(
      <PinMarkers
        tasks={[task('a', { label: 'lbl_gone', pin: anchored('#one') })]}
        route="/"
        viewContext=""
        labels={customLabels}
      />,
    )
    expect(
      screen.getByTestId('zidl-pin-marker').style.getPropertyValue('--zidl-pin-color'),
    ).toBe('#8c8c8c')
  })

  it('falls back to the bug red for a task with no label', () => {
    hostEl('one')
    render(<PinMarkers tasks={[task('a', { pin: anchored('#one') })]} route="/" viewContext="" />)
    expect(
      screen.getByTestId('zidl-pin-marker').style.getPropertyValue('--zidl-pin-color'),
    ).toBe('#ff4d4f')
  })
})

describe('focused pin after a jump', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.useRealTimers())

  it('emphasises only the pin the jump asked for', () => {
    hostEl('one')
    hostEl('two')
    rememberFocusedPin('b')
    render(
      <PinMarkers
        tasks={[
          task('a', { pin: anchored('#one') }),
          task('b', { pin: anchored('#two') }),
        ]}
        route="/"
        viewContext=""
      />,
    )
    const focused = screen.getAllByTestId('zidl-pin-marker').filter(
      (m) => m.dataset.focused === 'true',
    )
    expect(focused).toHaveLength(1)
  })

  it('fades back into the crowd after a few seconds', () => {
    // The emphasis answers "which of these did I click", which stops being a
    // question once seen. A permanent highlight would read as a second severity.
    vi.useFakeTimers()
    hostEl('one')
    rememberFocusedPin('a')
    render(<PinMarkers tasks={[task('a', { pin: anchored('#one') })]} route="/" viewContext="" />)
    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBe('true')

    act(() => { vi.advanceTimersByTime(FOCUS_MS + 50) })
    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBeUndefined()
  })

  it('does not re-highlight on a later unrelated render', () => {
    hostEl('one')
    rememberFocusedPin('a')
    const { unmount } = render(
      <PinMarkers tasks={[task('a', { pin: anchored('#one') })]} route="/" viewContext="" />,
    )
    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBe('true')
    unmount()

    // The id was consumed on the first read — a reload must not resurrect it.
    render(<PinMarkers tasks={[task('a', { pin: anchored('#one') })]} route="/" viewContext="" />)
    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBeUndefined()
  })
})

// Clicking a task in the panel points at one pin among many, so that pin has to
// be findable. The jump highlight already does this after a navigation; a click
// is the same question asked without leaving the page.
describe('selected pin', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.useRealTimers())

  const pair = () => {
    hostEl('one')
    hostEl('two')
    return [task('a', { pin: anchored('#one') }), task('b', { pin: anchored('#two') })]
  }

  it('emphasises the selected task and nothing else', () => {
    render(<PinMarkers tasks={pair()} route="/" viewContext="" selectedId="b" />)

    const emphasised = screen
      .getAllByTestId('zidl-pin-marker')
      .filter((m) => m.dataset.focused === 'true')
    expect(emphasised).toHaveLength(1)
    expect(emphasised[0].title).toBe('task b · Bug')
  })

  // The jump highlight fades because nobody asked for it and it answers a
  // question that expires. A selection is deliberate and reversible, so it holds
  // until the panel says otherwise — anything else leaves the card outlined and
  // the pin looking like every other dot.
  it('holds the emphasis rather than fading it on the jump timer', () => {
    vi.useFakeTimers()
    hostEl('one')
    render(
      <PinMarkers
        tasks={[task('a', { pin: anchored('#one') })]}
        route="/"
        viewContext=""
        selectedId="a"
      />,
    )

    act(() => {
      vi.advanceTimersByTime(FOCUS_MS + 50)
    })

    expect(screen.getByTestId('zidl-pin-marker').dataset.focused).toBe('true')
  })

  it('outranks a jump highlight left over from the navigation', () => {
    const tasks = pair()
    rememberFocusedPin('a')

    render(<PinMarkers tasks={tasks} route="/" viewContext="" selectedId="b" />)

    const emphasised = screen
      .getAllByTestId('zidl-pin-marker')
      .filter((m) => m.dataset.focused === 'true')
    expect(emphasised).toHaveLength(1)
    expect(emphasised[0].title).toBe('task b · Bug')
  })

  it('drops the emphasis when the task is deselected', () => {
    const tasks = pair()
    const { rerender } = render(
      <PinMarkers tasks={tasks} route="/" viewContext="" selectedId="b" />,
    )
    expect(
      screen.getAllByTestId('zidl-pin-marker').filter((m) => m.dataset.focused === 'true'),
    ).toHaveLength(1)

    rerender(<PinMarkers tasks={tasks} route="/" viewContext="" selectedId={null} />)

    expect(
      screen.getAllByTestId('zidl-pin-marker').filter((m) => m.dataset.focused === 'true'),
    ).toHaveLength(0)
  })
})

// The element can be present and still unmeasurable: a modal mid-open, a tab
// panel mid-layout. Those settle without mutating the DOM and without a scroll,
// so none of the layer's usual triggers fire and the pin stays missing until
// something unrelated happens to the page.
describe('selecting a pin the host has not finished laying out', () => {
  afterEach(() => vi.useRealTimers())

  const placed = { left: 100, top: 200, width: 40, height: 20 }

  it('renders it as soon as it has a box, with no scroll and no mutation', async () => {
    const el = hostEl('slow', { width: 0, height: 0 })
    const tasks = [task('a', { pin: anchored('#slow') })]
    const { rerender } = render(
      <PinMarkers tasks={tasks} route="/" viewContext="" selectedId={null} />,
    )
    expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()

    rerender(<PinMarkers tasks={tasks} route="/" viewContext="" selectedId="a" />)
    // The modal finishes animating open: same node, same DOM, a real box now.
    el.getBoundingClientRect = () => placed as DOMRect

    const marker = await screen.findByTestId('zidl-pin-marker')
    expect(marker.style.left).toBe('120px')
  })

  it('stops re-measuring once the settle window is over', async () => {
    const el = hostEl('slow', { width: 0, height: 0 })
    const tasks = [task('a', { pin: anchored('#slow') })]
    const { rerender } = render(
      <PinMarkers tasks={tasks} route="/" viewContext="" selectedId={null} />,
    )
    rerender(<PinMarkers tasks={tasks} route="/" viewContext="" selectedId="a" />)

    await act(async () => {
      for (let i = 0; i < SETTLE_FRAMES + 4; i++) {
        await new Promise((r) => requestAnimationFrame(r))
      }
    })
    el.getBoundingClientRect = () => placed as DOMRect

    // A loop that never gives up would find it here.
    await act(async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r))
    })
    expect(screen.queryByTestId('zidl-pin-marker')).toBeNull()

    // The ordinary triggers still work — this is a settle window, not a latch.
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    expect(screen.getByTestId('zidl-pin-marker')).toBeInTheDocument()
  })
})

// A marker drawn at a viewport position below the fold is rendered correctly and
// still invisible, which reads as the same bug as not rendering at all.
describe('revealing a selected pin that is off screen', () => {
  const spyOn = (el: HTMLElement) => {
    const spy = vi.fn()
    el.scrollIntoView = spy
    return spy
  }

  it('scrolls the anchor into view', () => {
    const el = hostEl('below', { left: 20, top: 5000, width: 40, height: 20 })
    const spy = spyOn(el)

    render(
      <PinMarkers
        tasks={[task('a', { pin: anchored('#below') })]}
        route="/"
        viewContext=""
        selectedId="a"
      />,
    )

    expect(spy).toHaveBeenCalledWith({
      block: 'center',
      inline: 'center',
      behavior: 'smooth',
    })
  })

  it('leaves the page alone when the anchor is already in view', () => {
    const el = hostEl('here', { left: 20, top: 100, width: 40, height: 20 })
    const spy = spyOn(el)

    render(
      <PinMarkers
        tasks={[task('a', { pin: anchored('#here') })]}
        route="/"
        viewContext=""
        selectedId="a"
      />,
    )

    expect(spy).not.toHaveBeenCalled()
  })

  it('does not scroll to a pin nobody selected', () => {
    const el = hostEl('below', { left: 20, top: 5000, width: 40, height: 20 })
    const spy = spyOn(el)

    render(
      <PinMarkers
        tasks={[task('a', { pin: anchored('#below') })]}
        route="/"
        viewContext=""
        selectedId={null}
      />,
    )

    expect(spy).not.toHaveBeenCalled()
  })

  it('scrolls once per selection, not on every re-render', () => {
    const el = hostEl('below', { left: 20, top: 5000, width: 40, height: 20 })
    const spy = spyOn(el)
    const tasks = [task('a', { pin: anchored('#below') })]

    const { rerender } = render(
      <PinMarkers tasks={tasks} route="/" viewContext="" selectedId="a" />,
    )
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    rerender(<PinMarkers tasks={tasks} route="/" viewContext="" selectedId="a" />)

    expect(spy).toHaveBeenCalledTimes(1)
  })
})

// jsdom's viewport is 1024×768; a 380px panel docked on the right covers x ≥ 644.
const panelRect = { left: 644, top: 0, width: 380, height: 768 } as DOMRect
const underPanel = () => [panelRect]

describe('a selected pin under the panel', () => {
  it('scrolls it into the uncovered part, with the panel width as a right margin', () => {
    const el = hostEl('under', { left: 800, top: 300, width: 40, height: 20 })
    let marginDuringCall = ''
    el.scrollIntoView = vi.fn(() => { marginDuringCall = el.style.scrollMarginRight })

    render(
      <PinMarkers tasks={[task('a', { pin: anchored('#under') })]} route="/" viewContext="" selectedId="a" occluders={underPanel} />,
    )

    expect(el.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(marginDuringCall).toBe('380px')
    expect(el.style.scrollMarginRight).toBe('')
  })

  it('leaves the page alone when the pin is left of the panel', () => {
    const el = hostEl('clear', { left: 200, top: 300, width: 40, height: 20 })
    el.scrollIntoView = vi.fn()
    render(
      <PinMarkers tasks={[task('a', { pin: anchored('#clear') })]} route="/" viewContext="" selectedId="a" occluders={underPanel} />,
    )
    expect(el.scrollIntoView).not.toHaveBeenCalled()
  })

  it('leaves the hint to the task drawer, with nothing drawn beside the panel', () => {
    vi.useFakeTimers()
    try {
      hostEl('under', { left: 800, top: 300, width: 40, height: 20 }).scrollIntoView = vi.fn()
      render(
        <PinMarkers tasks={[task('a', { pin: anchored('#under') })]} route="/" viewContext="" selectedId="a" occluders={underPanel} />,
      )
      act(() => { vi.advanceTimersByTime(1000) })
      expect(screen.queryByText('Pin is behind the panel')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('reporting a covered pin', () => {
  it('reports covered once it holds, and uncovered when the selection clears', () => {
    vi.useFakeTimers()
    try {
      hostEl('under', { left: 800, top: 300, width: 40, height: 20 }).scrollIntoView = vi.fn()
      const onCoveredChange = vi.fn()
      const tasks = [task('a', { pin: anchored('#under') })]
      const { rerender } = render(
        <PinMarkers tasks={tasks} route="/" viewContext="" selectedId="a" occluders={underPanel} onCoveredChange={onCoveredChange} />,
      )
      expect(onCoveredChange).toHaveBeenLastCalledWith(false)
      act(() => { vi.advanceTimersByTime(400) })
      expect(onCoveredChange).toHaveBeenLastCalledWith(true)

      rerender(
        <PinMarkers tasks={tasks} route="/" viewContext="" selectedId={null} occluders={underPanel} onCoveredChange={onCoveredChange} />,
      )
      expect(onCoveredChange).toHaveBeenLastCalledWith(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
