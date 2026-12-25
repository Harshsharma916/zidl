import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Step } from '@common/session'
import StepList from '../components/DevScribePanel/modules/Recorder/StepList'
import { groupByTab } from '../components/DevScribePanel/modules/Recorder/utils/steps'
import { confirm } from './confirm'

const BASE = 1_700_000_000_000
let n = 0
function step(over: Partial<Step> = {}): Step {
  n += 1
  return {
    id: `s${n}`,
    t: BASE + n,
    tabId: 'tab-a',
    kind: 'click',
    label: `Step ${n}`,
    url: 'http://localhost:4173/',
    route: '/',
    viewContext: '',
    ...over,
  }
}

beforeEach(() => {
  n = 0
})

describe('groupByTab', () => {
  it('groups consecutive runs and numbers tabs by first appearance', () => {
    const groups = groupByTab([
      step({ tabId: 'a' }),
      step({ tabId: 'a' }),
      step({ tabId: 'b' }),
      step({ tabId: 'a' }),
    ])
    expect(groups.map((g) => [g.tab, g.steps.length])).toEqual([
      [1, 2],
      [2, 1],
      [1, 1],
    ])
  })
})

describe('StepList', () => {
  it('renders numbered sentences', () => {
    render(<StepList steps={[step({ label: 'Clicked Buy now' }), step({ label: 'Pressed Enter' })]} />)
    expect(screen.getByText('Clicked Buy now')).toBeInTheDocument()
    expect(screen.getByText('Pressed Enter')).toBeInTheDocument()
    expect(screen.getByTestId('zidl-step-1')).toHaveTextContent('1')
    expect(screen.getByTestId('zidl-step-2')).toHaveTextContent('2')
  })

  it('deletes a row on demand', async () => {
    const onDelete = vi.fn()
    render(<StepList steps={[step({ label: 'Clicked Buy now' })]} onDelete={onDelete} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete step 1' }))
    await confirm()
    expect(onDelete).toHaveBeenCalledWith('s1')
  })

  it('copies the recording as a Playwright spec', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    render(
      <StepList
        steps={[
          step({
            label: 'Clicked Buy now',
            locator: "getByRole('button', { name: \"Buy now\" })",
            locatorMethod: 'role',
          }),
        ]}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Copy as Playwright test' }))
    expect(writeText).toHaveBeenCalled()
    expect(writeText.mock.calls[0][0]).toContain("import { test, expect } from '@playwright/test'")
  })

  it('shows a tab header only once more than one tab is involved', () => {
    const { rerender } = render(<StepList steps={[step({ tabId: 'a' })]} />)
    expect(screen.queryByText('Tab 1')).not.toBeInTheDocument()
    rerender(<StepList steps={[step({ tabId: 'a' }), step({ tabId: 'b' })]} />)
    expect(screen.getByText('Tab 1')).toBeInTheDocument()
    expect(screen.getByText('Tab 2')).toBeInTheDocument()
  })

  it('renders nothing when there are no steps', () => {
    const { container } = render(<StepList steps={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('numbers rows by position even when two steps share an id', () => {
    // Numbering must not depend on step.id: if two steps were ever to share an
    // id, an id-keyed numbering scheme would collapse both rows onto the same
    // number (last write wins) and skip a number entirely. Position-based
    // numbering has no such failure mode.
    const first = step({ label: 'First step' })
    const second = { ...step({ label: 'Second step' }), id: first.id }
    render(<StepList steps={[first, second]} onDelete={vi.fn()} />)

    expect(screen.getByTestId('zidl-step-1')).toHaveTextContent('First step')
    expect(screen.getByTestId('zidl-step-2')).toHaveTextContent('Second step')
    expect(screen.getByRole('button', { name: 'Delete step 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete step 2' })).toBeInTheDocument()
  })

  it('degrades silently when the clipboard write is rejected', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    Object.assign(navigator, { clipboard: { writeText } })
    const onUnhandledRejection = vi.fn()
    process.on('unhandledRejection', onUnhandledRejection)

    render(<StepList steps={[step({ label: 'Clicked Buy now' })]} />)
    const button = screen.getByRole('button', { name: 'Copy as Playwright test' })
    await expect(userEvent.click(button)).resolves.not.toThrow()

    expect(writeText).toHaveBeenCalled()
    // Never flips to the "Copied" state on a rejected write.
    expect(button).toHaveTextContent('Playwright')

    // Let any dangling rejection surface before asserting none did.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onUnhandledRejection).not.toHaveBeenCalled()
    process.off('unhandledRejection', onUnhandledRejection)
  })

  it('clears the pending "copied" timer on unmount instead of leaking it', async () => {
    // A successful copy schedules a timer to revert the button label after
    // 1.5s. If the panel unmounts inside that window — plausible, since
    // copying is often the last thing a tester does before closing it — the
    // timer must be cancelled rather than firing a state update against an
    // unmounted component.
    vi.useFakeTimers()
    try {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.assign(navigator, { clipboard: { writeText } })
      const { unmount } = render(<StepList steps={[step({ label: 'Clicked Buy now' })]} />)
      const button = screen.getByRole('button', { name: 'Copy as Playwright test' })

      await act(async () => {
        fireEvent.click(button)
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(button).toHaveTextContent('Copied')

      const clearSpy = vi.spyOn(global, 'clearTimeout')
      unmount()
      expect(clearSpy).toHaveBeenCalled()

      // Advancing time past the 1.5s window after unmount must not throw.
      expect(() => vi.advanceTimersByTime(2000)).not.toThrow()
    } finally {
      vi.useRealTimers()
    }
  })
})
