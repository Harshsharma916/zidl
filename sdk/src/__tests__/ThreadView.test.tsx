import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ChatMessage, ChatPart } from '@common/chat'
import ThreadView from '@/components/DevScribePanel/modules/Chat/ThreadView'

const tool = (name: string, summary: string): ChatPart => ({ type: 'tool', name, summary })
const message = (parts: ChatPart[]): ChatMessage => ({
  id: 'm1', taskId: 't1', role: 'assistant', createdAt: 0, parts,
})

describe('ThreadView markdown', () => {
  const text = (t: string): ChatPart => ({ type: 'text', text: t })

  it('renders a reply\'s asterisk emphasis as bold', () => {
    render(<ThreadView messages={[message([text('**How the label is produced**')])]} streamingText="" steps={[]} />)
    expect(screen.getByText('How the label is produced').tagName).toBe('STRONG')
  })

  it('bolds the reply while it is still streaming, so it does not reflow at the end', () => {
    render(<ThreadView messages={[]} streamingText="**working on it**" steps={[]} />)
    expect(screen.getByText('working on it').tagName).toBe('STRONG')
  })

  // The reader's own asterisks are theirs.
  it('leaves what the reader typed exactly as typed', () => {
    const asked: ChatMessage = { id: 'u1', taskId: 't1', role: 'user', createdAt: 0, parts: [text('use **these** ones')] }
    render(<ThreadView messages={[asked]} streamingText="" steps={[]} />)
    expect(screen.getByText('use **these** ones')).toBeInTheDocument()
  })
})

describe('ThreadView tool runs', () => {
  // The reported complaint: a long turn was a column of one-word rows.
  it('shows a run as one line until it is asked to open', async () => {
    render(
      <ThreadView
        messages={[message([tool('Read', 'Read a.tsx'), tool('Read', 'Read b.tsx'), tool('Grep', 'Grep x')])]}
        streamingText=""
        steps={[]}
      />,
    )

    expect(screen.getByRole('button', { name: /Read x2 · Grep/ })).toBeInTheDocument()
    expect(screen.queryByText('Read a.tsx')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByText('Read a.tsx')).toBeInTheDocument()
    expect(screen.getByText('Grep x')).toBeInTheDocument()
  })

  it('does not fold a single call away behind a toggle', () => {
    render(<ThreadView messages={[message([tool('Read', 'Read a.tsx')])]} streamingText="" steps={[]} />)

    expect(screen.getByText('Read a.tsx')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  // Collapsing everything mid-run would trade one complaint for another: what
  // Claude is doing right now has to stay legible.
  it('keeps the running step visible while the settled ones fold', () => {
    render(
      <ThreadView
        messages={[]}
        streamingText=""
        steps={[
          { id: '1', summary: 'Read a.tsx', state: 'done' },
          { id: '2', summary: 'Read b.tsx', state: 'done' },
          { id: '3', summary: 'Grep now', state: 'running' },
        ]}
      />,
    )

    expect(screen.getByText('Grep now')).toBeInTheDocument()
    expect(screen.queryByText('Read a.tsx')).not.toBeInTheDocument()
  })
})

describe('ThreadView loading states', () => {
  it('shows a skeleton while the history is loading', () => {
    render(<ThreadView messages={[]} streamingText="" steps={[]} status="loading" running={false} />)
    expect(screen.getByTestId('zidl-thread-loading')).toBeInTheDocument()
  })

  it('shows nothing of the sort once the history is in', () => {
    render(<ThreadView messages={[]} streamingText="" steps={[]} status="ready" running={false} />)
    expect(screen.queryByTestId('zidl-thread-loading')).not.toBeInTheDocument()
  })

  // A run with no text yet looked exactly like an idle chat, so the reader
  // could not tell whether anything was happening.
  it('says the model is working before the first token arrives', () => {
    render(<ThreadView messages={[]} streamingText="" steps={[]} status="ready" running={true} />)
    expect(screen.getByTestId('zidl-thread-working')).toBeInTheDocument()
  })

  it('drops that once text is streaming', () => {
    render(<ThreadView messages={[]} streamingText="Looking at" steps={[]} status="ready" running={true} />)
    expect(screen.queryByTestId('zidl-thread-working')).not.toBeInTheDocument()
  })
})

describe('ThreadView scrolling', () => {
  // jsdom has no layout: give the thread a tall body and a settable scrollTop.
  let height = 1000
  const tops = new WeakMap<Element, number>()
  const saved = {
    scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight'),
    clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight'),
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
  }
  beforeEach(() => {
    height = 1000
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => height })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 200 })
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get() { return tops.get(this) ?? 0 },
      set(v: number) { tops.set(this, v) },
    })
  })
  afterEach(() => {
    for (const [key, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(key === 'scrollTop' ? Element.prototype : HTMLElement.prototype, key, d)
    }
  })
  const say = (id: string, role: 'user' | 'assistant', t: string): ChatMessage => ({
    id, taskId: 't1', role, createdAt: 0, parts: [{ type: 'text', text: t }],
  })
  const thread = () => screen.getByTestId('zidl-chat-thread')

  it('opens at the latest message', () => {
    render(<ThreadView messages={[say('a', 'user', 'hi'), say('b', 'assistant', 'hello')]} streamingText="" steps={[]} />)
    expect(thread().scrollTop).toBe(1000)
  })

  it('follows a reply as it streams', () => {
    const msgs = [say('a', 'user', 'hi')]
    const { rerender } = render(<ThreadView messages={msgs} streamingText="" steps={[]} running />)
    height = 1400
    rerender(<ThreadView messages={msgs} streamingText="partial answer" steps={[]} running />)
    expect(thread().scrollTop).toBe(1400)
  })

  // Reading back up the thread must not be yanked down by every token.
  it('stays put while the reader has scrolled up', () => {
    const msgs = [say('a', 'user', 'hi')]
    const { rerender } = render(<ThreadView messages={msgs} streamingText="" steps={[]} running />)
    thread().scrollTop = 100
    fireEvent.scroll(thread())
    height = 1400
    rerender(<ThreadView messages={msgs} streamingText="more" steps={[]} running />)
    expect(thread().scrollTop).toBe(100)
  })

  it('comes back down when the reader sends a message', () => {
    const first = [say('a', 'user', 'hi'), say('b', 'assistant', 'hello')]
    const { rerender } = render(<ThreadView messages={first} streamingText="" steps={[]} />)
    thread().scrollTop = 100
    fireEvent.scroll(thread())
    height = 1400
    rerender(<ThreadView messages={[...first, say('c', 'user', 'and this?')]} streamingText="" steps={[]} />)
    expect(thread().scrollTop).toBe(1400)
  })
})
