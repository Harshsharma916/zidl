import { chatChangeId, MAX_DIFF_BYTES, type ChatChange, type ChatMessage, type ChatPart } from '@common/chat'
import type { NeutralMessage } from '@/agent/messages'
import { cachedImage, type ImageBytes } from './chatImage'

/** What a message that is only a screenshot says. */
export const SCREENSHOT_ONLY_TEXT = 'See the screenshot.'
const EARLIER_SCREENSHOT = '[screenshot shared earlier]'

type ImagePart = Extract<ChatPart, { type: 'image' }>

interface ChangeSummaryLike {
  path: string
  added: number
  removed: number
  diff: string
}

/**
 * A stored thread as the model's history. Tool steps come back as one-line
 * notes, so the model re-reads files instead of trusting a stale copy.
 *
 * Only the latest screenshot is sent again; every one before it is a note, as
 * re-sending each image on every turn costs far more than it tells. Pass
 * `keepLatestImage: false` when the message being sent brings a newer one.
 * Bytes come from `bytesOf`; a latest image whose bytes are not to hand is a
 * note too, rather than a request the model cannot read.
 */
export function historyFromThread(
  messages: ChatMessage[],
  {
    keepLatestImage = true,
    bytesOf = cachedImage,
  }: { keepLatestImage?: boolean; bytesOf?: (imageId: string) => ImageBytes | undefined } = {},
): NeutralMessage[] {
  const images = messages.flatMap((m) => m.parts.filter((p): p is ImagePart => p.type === 'image'))
  const last = keepLatestImage ? images[images.length - 1] : undefined
  const latestBytes = last ? bytesOf(last.imageId) : undefined
  const latest = latestBytes ? last : undefined

  const out: NeutralMessage[] = []
  for (const message of messages) {
    const text = message.parts
      .filter((p) => p.type === 'text')
      .map((p) => (p as { text: string }).text)
      .join('\n')
    const notes = message.parts
      .filter((p) => p.type === 'tool')
      .map((p) => `Earlier: ${(p as { summary: string }).summary}`)
      .join('\n')
    const image = message.parts.find((p): p is ImagePart => p.type === 'image' && p === latest)
    const earlier = message.parts.some((p) => p.type === 'image' && p !== latest) ? EARLIER_SCREENSHOT : ''
    const body = [notes, earlier, text].filter(Boolean).join('\n\n')
    if (!body && !image) continue
    if (message.role === 'user') {
      out.push({
        role: 'user',
        text: body || SCREENSHOT_ONLY_TEXT,
        ...(image && latestBytes ? { image: { mediaType: latestBytes.mediaType, dataBase64: latestBytes.data } } : {}),
      })
    } else out.push({ role: 'assistant', text: body, toolCalls: [] })
  }
  return out
}

export function toChatChange(taskId: string, summary: ChangeSummaryLike, machineId: string): ChatChange {
  return {
    id: chatChangeId(taskId, summary.path),
    taskId,
    path: summary.path,
    diff: summary.diff.length > MAX_DIFF_BYTES ? undefined : summary.diff,
    added: summary.added,
    removed: summary.removed,
    status: 'applied',
    machineId,
    updatedAt: Date.now(),
  }
}
