import { describe, it, expect } from 'vitest'
import { createTask } from '@common/session'
import type { ChatMessage } from '@common/chat'
import {
  composeBridgePrompt,
  MAX_TRANSCRIPT,
  transcriptDigest,
} from '@/components/DevScribePanel/modules/Chat/bridgePrompt'

const pin = (over: Record<string, unknown> = {}) =>
  ({ locator: 'button', locatorMethod: 'css', xNorm: 0, yNorm: 0, captureW: 1, captureH: 1, ...over }) as never

describe('composeBridgePrompt', () => {
  it('leads with the task, the file and the description', () => {
    const task = createTask({
      route: '/cart',
      title: 'Buy button broken',
      description: 'It does nothing on click.',
      pin: pin({ detectedFile: 'src/Cart.tsx', detectedLine: 42 }),
    })

    expect(composeBridgePrompt(task, 'make it smaller')).toBe(
      'Zidl task: Buy button broken\nFile: src/Cart.tsx:42\nFiled on route: /cart\nDescription: It does nothing on click.\n\nmake it smaller',
    )
  })

  it('omits the file line when nothing was pinned', () => {
    const task = createTask({ route: '/cart', title: 'Buy button broken' })
    expect(composeBridgePrompt(task, 'fix it')).toBe('Zidl task: Buy button broken\nFiled on route: /cart\n\nfix it')
  })

  it('names the file without a line when only the file is known', () => {
    const task = createTask({ route: '/cart', title: 'T', pin: pin({ detectedFile: 'src/App.tsx' }) })
    expect(composeBridgePrompt(task, 'fix it')).toContain('File: src/App.tsx\n')
  })

  it('shows the pinned element as it stands right now', () => {
    document.body.innerHTML = '<button id="buy" class="cta">Buy</button>'
    const task = createTask({ route: '/cart', title: 'T', pin: pin({ cssPath: '#buy' }) })

    const out = composeBridgePrompt(task, 'fix it', { doc: document })
    expect(out).toContain('Pinned element:')
    expect(out).toContain('<button id="buy" class="cta">Buy</button>')
  })

  it('says nothing about an element the page no longer has', () => {
    document.body.innerHTML = '<div></div>'
    const task = createTask({ route: '/cart', title: 'T', pin: pin({ cssPath: '#gone' }) })
    expect(composeBridgePrompt(task, 'fix it', { doc: document })).not.toContain('Pinned element')
  })

  // An old pin can carry a selector this DOM will not parse.
  it('survives a selector querySelector rejects', () => {
    const task = createTask({ route: '/cart', title: 'T', pin: pin({ cssPath: ':::not-a-selector' }) })
    expect(() => composeBridgePrompt(task, 'fix it', { doc: document })).not.toThrow()
  })

  it('caps a large element rather than sending the whole DOM', () => {
    document.body.innerHTML = `<div id="big">${'x'.repeat(20000)}</div>`
    const task = createTask({ route: '/cart', title: 'T', pin: pin({ cssPath: '#big' }) })
    const out = composeBridgePrompt(task, 'fix it', { doc: document })
    // Both halves matter: that the element went in at all, and that it was cut
    // down. Asserting only the upper bound passed with the feature removed.
    expect(out).toContain('Pinned element:')
    expect(out.length).toBeGreaterThan(4000)
    expect(out.length).toBeLessThan(6000)
  })

  it('lists the errors the tester just saw', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    const out = composeBridgePrompt(task, 'fix it', { consoleErrors: ['Uncaught TypeError: x', 'boom'] })
    expect(out).toContain('Recent console errors:')
    expect(out).toContain('- Uncaught TypeError: x')
    expect(out).toContain('- boom')
  })

  it('omits the section when the console was quiet', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    expect(composeBridgePrompt(task, 'fix it', { consoleErrors: [] })).not.toContain('console errors')
  })

  // A pin filed straight from the page has no title or description yet; there
  // is nothing to say, and a bare header would only spend tokens.
  it('names the route the task was filed on and the one the tester is on now', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    const out = composeBridgePrompt(task, 'fix it', { currentRoute: '/checkout?step' })
    expect(out).toContain('Filed on route: /cart\n')
    expect(out).toContain('Tester is now on route: /checkout?step\n')
  })

  it('sends the words alone when there is no task', () => {
    expect(composeBridgePrompt(null, 'fix it')).toBe('fix it')
  })
})

const say = (role: 'user' | 'assistant', text: string, tools = 0): ChatMessage => ({
  id: `m-${role}-${text.slice(0, 6)}-${tools}`,
  taskId: 't1',
  role,
  createdAt: 0,
  parts: [
    ...Array.from({ length: tools }, () => ({ type: 'tool' as const, name: 'Read', summary: 'Read a.tsx' })),
    { type: 'text' as const, text },
  ],
})

describe('transcriptDigest', () => {
  it('names who said what', () => {
    const out = transcriptDigest([say('user', 'make it red'), say('assistant', 'done')])
    expect(out).toContain('Earlier in this conversation:')
    expect(out).toContain('You: make it red')
    expect(out).toContain('Claude: done')
  })

  // Summaries would invite the model to trust a stale account of a file it
  // should just re-read — the same rule historyFromThread follows.
  it('reduces tool calls to a count, not their summaries', () => {
    const out = transcriptDigest([say('assistant', 'fixed', 2)])
    expect(out).toContain('(2 tool calls)')
    expect(out).not.toContain('Read a.tsx')
  })

  it('says nothing at all about an empty thread', () => {
    expect(transcriptDigest([])).toBe('')
  })

  it('keeps the newest exchanges and drops the oldest', () => {
    const many = Array.from({ length: 400 }, (_, i) => say('user', `message number ${i} ${'x'.repeat(40)}`))
    const out = transcriptDigest(many)
    // Both halves matter: that it was cut at all, and that what survived is the
    // recent end. An upper bound alone passes with the feature deleted.
    expect(out.length).toBeLessThanOrEqual(MAX_TRANSCRIPT + 40)
    expect(out).toContain('message number 399')
    expect(out).not.toContain('message number 0 ')
  })
})

describe('composeBridgePrompt with history', () => {
  it('carries the earlier conversation ahead of the new words', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    const out = composeBridgePrompt(task, 'and now the footer', {
      history: [say('user', 'make it red'), say('assistant', 'done')],
    })
    expect(out).toContain('Earlier in this conversation:')
    expect(out.indexOf('Earlier in this conversation:')).toBeLessThan(out.indexOf('and now the footer'))
    expect(out.endsWith('and now the footer')).toBe(true)
  })

  it('adds nothing when the thread is empty', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    expect(composeBridgePrompt(task, 'fix it', { history: [] })).toBe('Zidl task: T\nFiled on route: /cart\n\nfix it')
  })

  // A question asked with nothing selected still happened somewhere, and the
  // page is the only thing framing "this" for the model.
  it('carries the route when there is no task', () => {
    const out = composeBridgePrompt(null, 'why is this slow?', { currentRoute: '/cart' })
    expect(out).toContain('/cart')
    expect(out.endsWith('why is this slow?')).toBe(true)
  })

  // A task-less chat whose session was retired must not forget the thread.
  it('carries the earlier conversation when there is no task', () => {
    const out = composeBridgePrompt(null, 'yes do it', {
      currentRoute: '/cart',
      history: [say('assistant', 'Should I add the hint?')],
    })
    expect(out).toContain('Earlier in this conversation:\nClaude: Should I add the hint?')
    expect(out.indexOf('/cart')).toBeLessThan(out.indexOf('Earlier in this conversation:'))
    expect(out.endsWith('yes do it')).toBe(true)
  })

  it('says nothing extra when there is no task and no route', () => {
    expect(composeBridgePrompt(null, 'hello', {})).toBe('hello')
  })

  // An element picked in the chat frames the question without filing a task.
  it('carries an element picked in the chat when there is no task', () => {
    document.body.innerHTML = '<button id="buy">Buy</button>'
    const out = composeBridgePrompt(null, 'make it red', {
      doc: document,
      currentRoute: '/cart',
      pin: pin({ cssPath: '#buy', detectedFile: 'src/Cart.tsx', detectedLine: 7 }),
    })
    expect(out).toContain('File: src/Cart.tsx:7')
    expect(out).toContain('Selected element:\n<button id="buy">Buy</button>')
    expect(out.endsWith('make it red')).toBe(true)
  })
})
