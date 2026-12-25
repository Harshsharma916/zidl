import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NoteList from '../components/DevScribePanel/modules/Notes/NoteList'
import type { Note } from '@common/session'
import { confirm } from './confirm'

const notes: Note[] = [
  { id: 'n1', scope: 'route', route: '/home', text: 'check dark mode', createdAt: Date.now() },
  { id: 'n2', scope: 'session', text: 'global reminder', createdAt: Date.now() },
]

describe('NoteList sticky notes', () => {
  it('renders each note text and its scope label', () => {
    render(<NoteList notes={notes} currentRoute="/home" onAdd={() => {}} onDelete={() => {}} />)
    expect(screen.getByText('check dark mode')).toBeInTheDocument()
    expect(screen.getByText('global reminder')).toBeInTheDocument()
    expect(screen.getByText('# /home')).toBeInTheDocument()
    expect(screen.getByText('# session')).toBeInTheDocument()
  })

  it('calls onDelete with the note id when its delete button is clicked', async () => {
    const onDelete = vi.fn()
    render(<NoteList notes={notes} currentRoute="/home" onAdd={() => {}} onDelete={onDelete} />)
    const buttons = screen.getAllByRole('button', { name: /delete note/i })
    await userEvent.click(buttons[0])
    await confirm()
    expect(onDelete).toHaveBeenCalledWith('n1')
  })
})
