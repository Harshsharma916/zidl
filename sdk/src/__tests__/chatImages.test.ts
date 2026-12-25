import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { CHAT_IMAGE_ID } from '@common/chat'
import {
  __resetImageCache,
  cachedImage,
  imagePartOf,
  imageSrc,
} from '@/components/DevScribePanel/modules/Chat/chatImage'
import { fetchChatImage, putChatImage } from '@/utils/chatApi'

const SHOT = { mediaType: 'image/png' as const, dataUrl: 'data:image/png;base64,QUJD', bytes: 3, width: 1, height: 1 }

beforeEach(() => __resetImageCache())
afterEach(() => vi.unstubAllGlobals())

describe('chat images', () => {
  it('turns a capture into a part that names the image, keeping the bytes locally', () => {
    const { part, bytes } = imagePartOf(SHOT)
    expect(part).toEqual({ type: 'image', mediaType: 'image/png', imageId: expect.stringMatching(CHAT_IMAGE_ID) })
    expect(part).not.toHaveProperty('data')
    expect(bytes).toEqual({ mediaType: 'image/png', data: 'QUJD' })
    expect(cachedImage(part.imageId)).toEqual(bytes)
    expect(imageSrc(bytes)).toBe(SHOT.dataUrl)
  })

  it('uploads the bytes as base64 JSON under the image id', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}'))
    vi.stubGlobal('fetch', fetch)
    await putChatImage('http://api', 'zk', 'p1', 't1', 'img-1', { mediaType: 'image/png', data: 'QUJD' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://api/api/projects/p1/tasks/t1/chat/images/img-1')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ image: { mediaType: 'image/png', data: 'QUJD' } })
  })

  it('reads the bytes back as base64 with their type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([65, 66, 67]), { headers: { 'content-type': 'image/jpeg' } })),
    )
    expect(await fetchChatImage('http://api', 'zk', 'p1', 't1', 'img-1')).toEqual({ mediaType: 'image/jpeg', data: 'QUJD' })
  })

  it('throws when the server will not give the image', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    await expect(fetchChatImage('http://api', 'zk', 'p1', 't1', 'img-1')).rejects.toThrow(/404/)
  })
})
