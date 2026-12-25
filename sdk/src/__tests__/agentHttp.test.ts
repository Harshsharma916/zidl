import { describe, it, expect, vi } from 'vitest'
import { getJson, openStream } from '@/agent/http'
import { ProviderError } from '@/agent/errors'
import { sseStream } from './helpers/sse'

const fetchReturning = (res: Response) => vi.fn(async () => res)

describe('openStream', () => {
  it('posts json and returns the body stream', async () => {
    const fetchImpl = fetchReturning(new Response(sseStream(['data: x\n\n'])))
    const stream = await openStream(fetchImpl as unknown as typeof fetch, 'https://api.test/v1/chat', {
      headers: { authorization: 'Bearer k' },
      body: { model: 'm' },
      signal: new AbortController().signal,
    })
    expect(stream).toBeInstanceOf(ReadableStream)
    const [, init] = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ model: 'm' })
  })

  it.each([
    [401, 'nope', 'auth'],
    [429, 'slow down', 'rate'],
    [503, 'busy', 'server'],
    [400, 'prompt is too long for this model', 'context'],
    [400, 'image input is not supported', 'image_unsupported'],
    [400, 'tools are not supported by this model', 'tools_unsupported'],
    [400, 'something else entirely', 'bad_request'],
  ])('maps %i to the %s kind', async (status, body, kind) => {
    const fetchImpl = fetchReturning(new Response(body, { status }))
    await expect(
      openStream(fetchImpl as unknown as typeof fetch, 'https://api.test/v1/chat', {
        headers: {},
        body: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ name: 'ProviderError', kind })
  })

  it('reports an unreachable host as a network error, keeping the key out of the message', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const err = await openStream(fetchImpl as unknown as typeof fetch, 'https://api.test/v1/chat', {
      headers: { authorization: 'Bearer sk-secret' },
      body: {},
      signal: new AbortController().signal,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect((err as ProviderError).kind).toBe('network')
    expect((err as ProviderError).message).not.toContain('sk-secret')
  })

  it('lets an abort through unchanged', async () => {
    const fetchImpl = vi.fn(async () => {
      const e = new Error('aborted')
      e.name = 'AbortError'
      throw e
    })
    await expect(
      openStream(fetchImpl as unknown as typeof fetch, 'https://api.test/v1/chat', {
        headers: {},
        body: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('getJson', () => {
  it('returns parsed json and throws a ProviderError on failure', async () => {
    const ok = fetchReturning(new Response(JSON.stringify({ data: [1] }), { status: 200 }))
    expect(await getJson(ok as unknown as typeof fetch, 'https://api.test/v1/models', {})).toEqual({ data: [1] })

    const bad = fetchReturning(new Response('bad key', { status: 401 }))
    await expect(getJson(bad as unknown as typeof fetch, 'https://api.test/v1/models', {})).rejects.toMatchObject({
      kind: 'auth',
    })
  })
})
