import { describe, it, expect } from 'vitest'
import { readSse } from '@/agent/sse'
import { sseStream } from './helpers/sse'

async function collect(chunks: string[]) {
  const out: { event?: string; data: string }[] = []
  for await (const ev of readSse(sseStream(chunks))) out.push(ev)
  return out
}

describe('readSse', () => {
  it('yields one event per blank-line-terminated block', async () => {
    expect(await collect(['data: one\n\ndata: two\n\n'])).toEqual([{ data: 'one' }, { data: 'two' }])
  })

  it('joins an event split across chunks', async () => {
    expect(await collect(['data: par', 'tial\n', '\n'])).toEqual([{ data: 'partial' }])
  })

  it('keeps the event name and joins multi-line data', async () => {
    expect(await collect(['event: delta\ndata: a\ndata: b\n\n'])).toEqual([{ event: 'delta', data: 'a\nb' }])
  })

  it('ignores comments and tolerates CRLF', async () => {
    expect(await collect([': ping\n\r\ndata: x\r\n\r\n'])).toEqual([{ data: 'x' }])
  })

  it('yields a trailing block with no blank line', async () => {
    expect(await collect(['data: last\n'])).toEqual([{ data: 'last' }])
  })

  it('handles CRLF terminator split across chunks', async () => {
    expect(await collect(['data: x\r', '\r\ndata: y\r\n\r\n'])).toEqual([{ data: 'x' }, { data: 'y' }])
  })

  it('parses identical bytes the same way regardless of chunk boundaries', async () => {
    // Same bytes in two different framings must produce same result
    const split = await collect(['data: x\r', '\ndata: y\n\n'])
    const whole = await collect(['data: x\r\ndata: y\n\n'])
    expect(split).toEqual(whole)
    expect(split).toEqual([{ data: 'x\ny' }])
  })

  it('handles standalone CR as a line terminator separating events', async () => {
    expect(await collect(['data: x\r\r', 'data: y\r\r'])).toEqual([{ data: 'x' }, { data: 'y' }])
  })
})
