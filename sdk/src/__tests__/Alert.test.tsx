import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Alert } from '@/components/ui/Alert'

describe('ui Alert', () => {
  it('renders title, description and an actions row, and closes', async () => {
    const onClose = vi.fn()
    render(
      <Alert
        tone="info"
        title="Saved locally"
        description="Sign up to sync."
        actions={<button type="button">Sign up</button>}
        onClose={onClose}
      />,
    )
    const alert = screen.getByRole('status')
    expect(alert).toHaveTextContent('Saved locally')
    expect(alert).toHaveTextContent('Sign up to sync.')
    expect(screen.getByRole('button', { name: 'Sign up' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('announces warnings and errors, and has no close button without onClose', () => {
    render(<Alert tone="warning" title="Wrong key" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong key')
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  })
})
