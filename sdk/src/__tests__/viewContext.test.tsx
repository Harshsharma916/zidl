import { describe, it, expect, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { BASE_VIEW_CONTEXT } from '@/utils/viewContext'
import { useViewContext } from '../hooks/useViewContext'

function Probe() {
  const ctx = useViewContext(window)
  return <span data-testid="ctx">{ctx || '(base)'}</span>
}

afterEach(() => {
  document.body.querySelectorAll('.host-modal').forEach((n) => n.remove())
})

function openModal(label: string) {
  const el = document.createElement('div')
  el.className = 'host-modal'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', label)
  document.body.appendChild(el)
  return el
}

describe('useViewContext', () => {
  it('starts on the base page context', () => {
    render(<Probe />)
    expect(screen.getByTestId('ctx').textContent).toBe('(base)')
    expect(BASE_VIEW_CONTEXT).toBe('')
  })

  it('tracks a host modal opening and closing', async () => {
    render(<Probe />)
    expect(screen.getByTestId('ctx').textContent).toBe('(base)')

    let modal!: HTMLElement
    act(() => {
      modal = openModal('Edit profile')
    })
    await waitFor(() =>
      expect(screen.getByTestId('ctx').textContent).toBe('label:Edit profile'),
    )

    act(() => {
      modal.remove()
    })
    await waitFor(() => expect(screen.getByTestId('ctx').textContent).toBe('(base)'))
  })

  // Libraries often keep the node mounted and toggle display, so an attribute
  // change alone must re-evaluate the context.
  it('tracks a modal hidden via a style change', async () => {
    const modal = openModal('Settings')
    render(<Probe />)
    await waitFor(() =>
      expect(screen.getByTestId('ctx').textContent).toBe('label:Settings'),
    )

    act(() => {
      modal.style.display = 'none'
    })
    await waitFor(() => expect(screen.getByTestId('ctx').textContent).toBe('(base)'))
  })
})
