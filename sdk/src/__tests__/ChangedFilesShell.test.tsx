import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChangedFilesShell from '@/components/DevScribePanel/modules/Chat/ChangedFilesShell'
import { readUiState } from '@/utils/uiState'
import { writeSlice } from '@/utils/store'

const body = () => document.querySelector('[data-testid="files"] > div:last-child') as HTMLElement
const grip = () => screen.queryByRole('separator', { name: 'Resize changed files' })

function mount(count = 3) {
  return render(
    <ChangedFilesShell count={count} testId="files">
      <div>src/App.tsx</div>
    </ChangedFilesShell>,
  )
}

describe('ChangedFilesShell', () => {
  beforeEach(() => localStorage.clear())

  it('folds the list away to its header, and says how much it is hiding', async () => {
    mount()
    expect(screen.getByText('src/App.tsx')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Changed files/ }))

    expect(screen.queryByText('src/App.tsx')).toBeNull()
    // The count survives the fold — that is the point of keeping the header.
    expect(screen.getByRole('button', { name: 'Changed files (3)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  it('remembers the fold across a remount', async () => {
    const { unmount } = mount()
    await userEvent.click(screen.getByRole('button', { name: /Changed files/ }))
    expect(readUiState().changedFilesCollapsed).toBe(true)

    unmount()
    mount()

    expect(screen.queryByText('src/App.tsx')).toBeNull()
  })

  it('gives the body a height of its own so the list scrolls instead of the panel', () => {
    mount()

    // The drag sets this inline; the stylesheet makes it the scroller.
    expect(body().style.height).toBe('160px')
  })

  it('resizes from the keyboard, not only by dragging', async () => {
    mount()
    grip()!.focus()

    await userEvent.keyboard('{ArrowUp}')

    expect(body().style.height).toBe('184px')
    expect(readUiState().changedFilesHeight).toBe(184)
  })

  it('will not shrink past the floor, however far it is driven down', async () => {
    mount()
    grip()!.focus()

    for (let i = 0; i < 20; i++) await userEvent.keyboard('{ArrowDown}')

    expect(body().style.height).toBe('72px')
  })

  it('hides the resize handle when there is nothing to resize', async () => {
    mount()
    expect(grip()).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Changed files/ }))

    expect(grip()).toBeNull()
  })

  it('recovers from a height left by a build with different bounds', () => {
    writeSlice('ui', { changedFilesHeight: 9999 })
    mount()

    expect(body().style.height).toBe('520px')
  })
})
