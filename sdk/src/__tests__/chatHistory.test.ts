import { describe, it, expect } from 'vitest'
import { historyFromThread, toChatChange } from '@/components/DevScribePanel/modules/Chat/history'
import { chatChangeId, MAX_DIFF_BYTES, type ChatMessage } from '@common/chat'

describe('historyFromThread', () => {
  it('rebuilds text turns and folds tool steps into short notes', () => {
    const messages: ChatMessage[] = [
      { id: 'm1', taskId: 't1', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'fix it' }] },
      {
        id: 'm2',
        taskId: 't1',
        role: 'assistant',
        createdAt: 2,
        parts: [
          { type: 'tool', name: 'read_file', summary: 'Read Cart.tsx' },
          { type: 'change', changeId: 'chg_1' },
          { type: 'text', text: 'Fixed it' },
        ],
      },
    ]
    expect(historyFromThread(messages)).toEqual([
      { role: 'user', text: 'fix it' },
      { role: 'assistant', text: 'Earlier: Read Cart.tsx\n\nFixed it', toolCalls: [] },
    ])
  })

  describe('screenshots', () => {
    // The part names the image; its bytes are looked up by id.
    const img = (id: string) => ({ type: 'image' as const, mediaType: 'image/png' as const, imageId: id })
    const bytesOf = (id: string) => ({ mediaType: 'image/png' as const, data: id })
    const said = (id: string, ...parts: ChatMessage['parts']): ChatMessage => ({ id, taskId: 't1', role: 'user', createdAt: 1, parts })

    it('re-sends only the latest screenshot; earlier ones become a note', () => {
      const history = historyFromThread([
        said('m1', img('OLD'), { type: 'text', text: 'this one' }),
        said('m2', img('NEW'), { type: 'text', text: 'now this' }),
      ], { bytesOf })
      expect(history).toEqual([
        { role: 'user', text: '[screenshot shared earlier]\n\nthis one' },
        { role: 'user', text: 'now this', image: { mediaType: 'image/png', dataBase64: 'NEW' } },
      ])
    })

    it('drops even the latest when a newer one is about to be sent', () => {
      const history = historyFromThread([said('m1', img('OLD'), { type: 'text', text: 'see' })], { keepLatestImage: false, bytesOf })
      expect(history).toEqual([{ role: 'user', text: '[screenshot shared earlier]\n\nsee' }])
    })

    it('keeps a message that is only a screenshot', () => {
      expect(historyFromThread([said('m1', img('X'))], { bytesOf })).toEqual([
        // Never an empty text block: the Anthropic API refuses one.
        { role: 'user', text: 'See the screenshot.', image: { mediaType: 'image/png', dataBase64: 'X' } },
      ])
    })

    it('makes a latest screenshot whose bytes are not to hand a note, not a broken image', () => {
      const history = historyFromThread([said('m1', img('GONE'), { type: 'text', text: 'see' })], { bytesOf: () => undefined })
      expect(history).toEqual([{ role: 'user', text: '[screenshot shared earlier]\n\nsee' }])
    })
  })

  it('skips a message with nothing in it', () => {
    expect(historyFromThread([{ id: 'm1', taskId: 't1', role: 'assistant', createdAt: 1, parts: [] }])).toEqual([])
  })
})

describe('toChatChange', () => {
  it('builds an applied record with a stable id', () => {
    const change = toChatChange('t1', { path: 'src/App.tsx', added: 2, removed: 1, diff: '-a\n+b\n' }, 'mc1')
    expect(change).toMatchObject({
      id: chatChangeId('t1', 'src/App.tsx'),
      taskId: 't1',
      path: 'src/App.tsx',
      added: 2,
      removed: 1,
      status: 'applied',
      machineId: 'mc1',
      diff: '-a\n+b\n',
    })
  })

  it('drops a diff too large to store, keeping the counts', () => {
    const change = toChatChange('t1', { path: 'big.ts', added: 1, removed: 0, diff: 'x'.repeat(MAX_DIFF_BYTES + 1) }, 'mc1')
    expect(change.diff).toBeUndefined()
    expect(change.added).toBe(1)
  })
})
