import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import {
  useLauncherReveal,
  PARK_MS,
  DWELL_MS,
  LEAVE_GRACE_MS,
  KEEP_W,
  CORNER_W,
  KEEP_H,
} from '@/components/DevScribePanel/hooks/useLauncherReveal'

beforeEach(() => {
  vi.useFakeTimers()
  window.innerWidth = 1000
  window.innerHeight = 800
})
afterEach(() => {
  vi.useRealTimers()
})

function renderPhase(tucked: boolean) {
  return renderHook(({ tucked }) => useLauncherReveal(tucked).phase, {
    initialProps: { tucked },
  })
}

describe('useLauncherReveal — hiding', () => {
  // The sliver is the receipt for the click: it shows WHERE the button went,
  // which is what makes the hot corner findable later.
  it('holds the sliver briefly after tucking, then slides fully off', () => {
    const { result, rerender } = renderPhase(false)

    rerender({ tucked: true })
    expect(result.current).toBe('parking')

    act(() => vi.advanceTimersByTime(PARK_MS))
    expect(result.current).toBe('gone')
  })

  // A tester reloads constantly while hunting; re-showing the sliver every time
  // is the flashing the persisted tuck exists to avoid.
  it('starts fully hidden when the page loads already tucked', () => {
    const { result } = renderPhase(true)

    expect(result.current).toBe('gone')
  })
})

/** Move the pointer to a viewport position, as the window listener sees it. */
function pointerTo(x: number, y: number) {
  act(() => {
    window.dispatchEvent(
      new MouseEvent('pointermove', { clientX: x, clientY: y }),
    )
  })
}

/** Somewhere inside the bottom-right hot corner of the 1000x800 test viewport. */
const IN_CORNER = { x: 990, y: 780 }

describe('useLauncherReveal — the hot corner', () => {
  function hidden() {
    const h = renderPhase(false)
    h.rerender({ tucked: true })
    act(() => vi.advanceTimersByTime(PARK_MS))
    expect(h.result.current).toBe('gone')
    return h
  }

  it('slides the button back in after the pointer rests in the corner', () => {
    const { result } = hidden()

    pointerTo(IN_CORNER.x, IN_CORNER.y)
    act(() => vi.advanceTimersByTime(DWELL_MS))

    expect(result.current).toBe('revealed')
  })

  // Only the strip at the very right edge counts, not the whole corner.
  it('stays hidden near the corner but short of the right edge', () => {
    const { result } = hidden()

    pointerTo(window.innerWidth - CORNER_W - 10, IN_CORNER.y)
    act(() => vi.advanceTimersByTime(DWELL_MS * 2))

    expect(result.current).toBe('gone')
  })

  // Passing through the corner on the way somewhere else is not a request.
  it('stays hidden when the pointer only passes through the corner', () => {
    const { result } = hidden()

    pointerTo(IN_CORNER.x, IN_CORNER.y)
    act(() => vi.advanceTimersByTime(DWELL_MS - 50))
    pointerTo(100, 100)
    act(() => vi.advanceTimersByTime(DWELL_MS))

    expect(result.current).toBe('gone')
  })

  it('hides again once the pointer leaves, after a grace period', () => {
    const { result } = hidden()
    pointerTo(IN_CORNER.x, IN_CORNER.y)
    act(() => vi.advanceTimersByTime(DWELL_MS))

    pointerTo(100, 100)
    expect(result.current).toBe('revealed') // grace: not yet
    act(() => vi.advanceTimersByTime(LEAVE_GRACE_MS))

    expect(result.current).toBe('gone')
  })

  // The keep-region is larger than the corner that triggered the reveal, so the
  // button does not flicker away while the pointer travels toward it.
  it('stays revealed while the pointer is near the button', () => {
    const { result } = hidden()
    pointerTo(IN_CORNER.x, IN_CORNER.y)
    act(() => vi.advanceTimersByTime(DWELL_MS))

    pointerTo(window.innerWidth - KEEP_W + 10, window.innerHeight - KEEP_H + 10)
    act(() => vi.advanceTimersByTime(LEAVE_GRACE_MS * 3))

    expect(result.current).toBe('revealed')
  })
})

describe('useLauncherReveal — devices without a hovering pointer', () => {
  // A hot corner needs a pointer that can hover without committing. On touch
  // there is none, so going fully off would strand a reader who dismissed the
  // button with no gesture left to bring it back.
  it('stops at the tappable sliver instead of hiding completely', () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) =>
      ({ ...real(q), matches: q === '(hover: none)' })) as typeof window.matchMedia

    const { result, rerender } = renderPhase(false)
    rerender({ tucked: true })
    act(() => vi.advanceTimersByTime(PARK_MS * 3))

    expect(result.current).toBe('parking')
    window.matchMedia = real
  })

  // The phase is derived at mount, so a tucked reload must not resolve to
  // `gone` — the one state with no way out when you cannot hover.
  it('comes back as the sliver on a reload that starts tucked', () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) =>
      ({ ...real(q), matches: q === '(hover: none)' })) as typeof window.matchMedia

    const { result } = renderPhase(true)
    act(() => vi.advanceTimersByTime(PARK_MS * 3))

    expect(result.current).toBe('parking')
    window.matchMedia = real
  })
})

describe('useLauncherReveal — the slide transition', () => {
  // The shadow root's stylesheet arrives after the first paint, so a transition
  // that is live from mount animates the button out from its resting spot on
  // every reload — a flash of the thing the reader dismissed.
  it('is off for the first paint and on once the phase moves', () => {
    const { result, rerender } = renderHook(
      ({ tucked }) => useLauncherReveal(tucked),
      { initialProps: { tucked: true } },
    )
    expect(result.current.animated).toBe(false)

    rerender({ tucked: false })
    rerender({ tucked: true })

    expect(result.current.phase).toBe('parking')
    expect(result.current.animated).toBe(true)
  })
})
