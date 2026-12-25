import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPinComment, type Pin, type PinComment } from '@common/session'
import type { TeamMember } from '@/utils/api'
import {
  CommentFilters,
  CommentInput,
  CommentList,
  commentAsChatSubject,
  filterComments,
  initialOf,
  mentionIdsIn,
} from '../components/DevScribePanel/modules/Comments'
import { composeBridgePrompt } from '../components/DevScribePanel/modules/Chat/bridgePrompt'

const pin: Pin = {
  locator: '#a', locatorMethod: 'css', xNorm: 0, yNorm: 0, captureW: 1, captureH: 1,
  detectedFile: 'src/Button.tsx', detectedLine: 12,
}
const members = [
  { id: 'u1', name: 'Ana', role: 'member' },
  { id: 'u2', name: 'Bo Li', role: 'member' },
] as TeamMember[]

const make = (over: Partial<PinComment> = {}): PinComment => ({
  ...createPinComment({ route: '/home', pin, text: 'Padding is off', authorName: 'Ana', authorId: 'u1' }),
  ...over,
})

describe('comment helpers', () => {
  it('takes the initial from the author, ? when unsigned', () => {
    expect(initialOf('ana')).toBe('A')
    expect(initialOf(undefined)).toBe('?')
  })

  it('collects ids of members still @-mentioned', () => {
    expect(mentionIdsIn('ping @Bo Li and @Ana', members)).toEqual(['u1', 'u2'])
    expect(mentionIdsIn('no one here', members)).toEqual([])
  })

  it('filters open, resolved and mentions-me', () => {
    const open = make({ id: 'o' })
    const done = make({ id: 'd', resolvedAt: 1 })
    const tagged = make({ id: 't', replies: [{ id: 'r', text: '@Bo Li', mentionIds: ['u2'], createdAt: 1 }] })
    const all = [open, done, tagged]
    expect(filterComments(all, 'open', 'u2').map((c) => c.id).sort()).toEqual(['o', 't'])
    expect(filterComments(all, 'resolved', 'u2').map((c) => c.id)).toEqual(['d'])
    expect(filterComments(all, 'mentions', 'u2').map((c) => c.id)).toEqual(['t'])
  })

  it('sorts by latest activity by default, or by when a comment was made', () => {
    const old = make({ id: 'old', createdAt: 1, updatedAt: 9 })
    const fresh = make({ id: 'fresh', createdAt: 5, updatedAt: 5 })
    const ids = (cs: PinComment[]) => cs.map((c) => c.id)
    expect(ids(filterComments([fresh, old], 'open', null))).toEqual(['old', 'fresh'])
    expect(ids(filterComments([old, fresh], 'open', null, 'newest'))).toEqual(['fresh', 'old'])
    expect(ids(filterComments([fresh, old], 'open', null, 'oldest'))).toEqual(['old', 'fresh'])
  })

  it('turns a comment into a chat subject keyed on its id, pin and all', () => {
    const c = make({ replies: [{ id: 'r', text: 'agreed', authorName: 'Bo Li', createdAt: 1 }] })
    const s = commentAsChatSubject(c)
    expect(s.id).toBe(c.id)
    expect(s.title).toBe('Padding is off')
    expect(s.description).toBe('Bo Li: agreed')
    expect(s.pin?.detectedFile).toBe('src/Button.tsx')
  })

  it('builds the AI prompt from comment, file path and the user prompt', () => {
    const prompt = composeBridgePrompt(commentAsChatSubject(make()), 'make it 12px')
    expect(prompt).toContain('Padding is off')
    expect(prompt).toContain('File: src/Button.tsx:12')
    expect(prompt.endsWith('make it 12px')).toBe(true)
  })
})

describe('CommentInput', () => {
  it('posts on Enter and keeps Shift+Enter as a newline', async () => {
    const onSubmit = vi.fn()
    render(<CommentInput members={members} onSubmit={onSubmit} />)
    const box = screen.getByRole('textbox')
    await userEvent.type(box, 'line one{Shift>}{Enter}{/Shift}line two')
    expect(onSubmit).not.toHaveBeenCalled()
    await userEvent.type(box, '{Enter}')
    expect(onSubmit).toHaveBeenCalledWith('line one\nline two', [])
  })
})

describe('CommentList', () => {
  it('lists open comments and asks AI about one', async () => {
    const onAskAi = vi.fn()
    const c = make()
    render(<CommentList comments={[c, make({ id: 'x', text: 'done one', resolvedAt: 1 })]} members={members} onAskAi={onAskAi} />)
    expect(screen.getByText('Padding is off')).toBeInTheDocument()
    expect(screen.queryByText('done one')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ask AI' }))
    expect(onAskAi).toHaveBeenCalledWith(c)
  })
})

describe('CommentFilters', () => {
  it('opens from the filter icon and switches to Resolved', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<CommentFilters value="open" onChange={onChange} open={false} onOpenChange={() => {}} meId="u1" sort="activity" onSortChange={() => {}} />)
    expect(screen.queryByTestId('zidl-comment-filters')).not.toBeInTheDocument()
    rerender(<CommentFilters value="open" onChange={onChange} open onOpenChange={() => {}} meId="u1" sort="activity" onSortChange={() => {}} />)
    await userEvent.click(screen.getByText('Resolved'))
    expect(onChange).toHaveBeenCalledWith('resolved')
  })

  it('lists by the filter it is given, with a way back', async () => {
    const onFilterChange = vi.fn()
    render(<CommentList comments={[make()]} members={members} filter="resolved" onFilterChange={onFilterChange} />)
    expect(screen.queryByText('Padding is off')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
    expect(onFilterChange).toHaveBeenCalledWith('open')
  })
})

describe('CommentList loading', () => {
  it('shows a spinner instead of the empty state while the board loads', () => {
    render(<CommentList comments={[]} loading members={[]} />)
    expect(screen.getByRole('status', { name: 'Loading comments' })).toBeInTheDocument()
  })

  it('shows no spinner once loaded', () => {
    render(<CommentList comments={[]} members={[]} />)
    expect(screen.queryByRole('status', { name: 'Loading comments' })).not.toBeInTheDocument()
  })
})
