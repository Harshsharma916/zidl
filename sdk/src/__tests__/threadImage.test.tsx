import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import ThreadView from '../components/DevScribePanel/modules/Chat/ThreadView'
import { __resetImageCache, rememberImage } from '../components/DevScribePanel/modules/Chat/chatImage'
import type { ChatMessage } from '@common/chat'

const message: ChatMessage = {
  id: 'm1', taskId: 't1', role: 'user', createdAt: 1,
  parts: [{ type: 'image', mediaType: 'image/png', imageId: 'img-1' }, { type: 'text', text: 'see' }],
}
const view = (loadImage?: Parameters<typeof ThreadView>[0]['loadImage']) =>
  render(<ThreadView messages={[message]} streamingText="" steps={[]} loadImage={loadImage} />)

beforeEach(() => __resetImageCache())

describe('screenshots in the thread', () => {
  it('shows one this page already holds without fetching it', () => {
    rememberImage('img-1', { mediaType: 'image/png', data: 'QUJD' })
    const loadImage = vi.fn()
    view(loadImage)
    expect(screen.getByAltText('Screenshot')).toHaveAttribute('src', 'data:image/png;base64,QUJD')
    expect(loadImage).not.toHaveBeenCalled()
  })

  it('fetches one it does not hold, by its message\'s task', async () => {
    const loadImage = vi.fn(async () => ({ mediaType: 'image/jpeg' as const, data: 'WFla' }))
    view(loadImage)
    expect(screen.getByText('Loading screenshot…')).toBeInTheDocument()
    expect(await screen.findByAltText('Screenshot')).toHaveAttribute('src', 'data:image/jpeg;base64,WFla')
    expect(loadImage).toHaveBeenCalledWith(message.parts[0], 't1')
  })

  it('says so when it cannot be fetched', async () => {
    view(vi.fn(async () => Promise.reject(new Error('404'))))
    expect(await screen.findByText('Screenshot unavailable')).toBeInTheDocument()
  })
})
