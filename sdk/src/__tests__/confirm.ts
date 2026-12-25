import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/**
 * Answer a Popconfirm.
 *
 * Every destructive control in the panel is wrapped in one, so a test that
 * clicks a trash icon has only ASKED to delete — the handler does not fire
 * until this runs. Queried from `screen` rather than a container, because the
 * confirmation renders in its own portal outside the row that triggered it.
 */
export async function confirm(label: 'Delete' | 'Discard' = 'Delete'): Promise<void> {
  await userEvent.click(
    await screen.findByRole('button', { name: new RegExp(`^${label}$`, 'i') }),
  )
}
