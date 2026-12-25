import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Markdown, { parseInline, parseMarkdown } from '@/components/DevScribePanel/modules/Chat/markdown'

describe('parseInline', () => {
  it('marks a double-asterisk run as bold', () => {
    expect(parseInline('see **this** now')).toEqual([
      { text: 'see ' },
      { text: 'this', bold: true },
      { text: ' now' },
    ])
  })

  it('marks a backtick run as code', () => {
    expect(parseInline('call `groupToolRuns`')).toEqual([
      { text: 'call ' },
      { text: 'groupToolRuns', code: true },
    ])
  })

  // Single asterisks are not emphasis here: they collide with "* " bullets, and
  // a reader's stray asterisk must survive as itself.
  it('leaves a lone asterisk alone', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([{ text: '2 * 3 = 6' }])
  })

  it('leaves an unclosed pair as text', () => {
    expect(parseInline('**not closed')).toEqual([{ text: '**not closed' }])
  })
})

describe('parseMarkdown', () => {
  it('reads bullets, numbers and headings as their own blocks', () => {
    const nodes = parseMarkdown('## Title\n- first\n- second\n1. one')
    expect(nodes.map((n) => n.kind)).toEqual(['h', 'li', 'li', 'li'])
    expect(nodes.filter((n) => n.kind === 'li').map((n) => (n as { marker: string }).marker)).toEqual([
      '•',
      '•',
      '1.',
    ])
  })

  it('keeps a fenced block whole, markup and all', () => {
    const nodes = parseMarkdown('before\n```ts\nconst a = **1**\n```\nafter')
    const code = nodes.find((n) => n.kind === 'code') as { text: string }
    expect(code.text).toBe('const a = **1**')
    expect(nodes.map((n) => n.kind)).toEqual(['p', 'code', 'p'])
  })

  // A stream renders mid-fence on every chunk; swallowing the tail would make
  // the reply vanish until the closing ticks arrived.
  it('still ends an unclosed fence at the last line', () => {
    const nodes = parseMarkdown('```\nstill typing')
    expect((nodes[0] as { text: string }).text).toBe('still typing')
  })
})

describe('Markdown', () => {
  it('renders asterisk emphasis as real bold', () => {
    render(<Markdown text="**How the label is produced**" />)
    const strong = screen.getByText('How the label is produced')
    expect(strong.tagName).toBe('STRONG')
  })

  it('renders inline code in its own element, not as backticks', () => {
    render(<Markdown text="call `groupToolRuns` first" />)
    expect(screen.getByText('groupToolRuns').tagName).toBe('CODE')
    expect(screen.queryByText(/`/)).not.toBeInTheDocument()
  })

  it('renders a bullet list as rows with markers', () => {
    render(<Markdown text={'- first\n- second'} />)
    expect(screen.getByText('first')).toBeInTheDocument()
    expect(screen.getByText('second')).toBeInTheDocument()
    expect(screen.getAllByText('•')).toHaveLength(2)
  })

  // The whole reason this renderer exists rather than an HTML one: the input is
  // model output, inside someone else's page.
  it('never builds HTML out of the reply', () => {
    const { container } = render(<Markdown text={'<img src=x onerror="boom">'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument()
  })
})
