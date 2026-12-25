import type { ChatImageMediaType, ChatPart } from '@common/chat'
import { newId } from '@common/id'
import type { CapturedImage } from '@/capture/global'

export type ChatImagePart = Extract<ChatPart, { type: 'image' }>

/** A screenshot's bytes, base64 without the `data:` prefix. */
export interface ImageBytes {
  mediaType: ChatImageMediaType
  data: string
}

// Bytes this page already holds, by image id: what it captured, and what it
// has fetched. The thread names images; this is where they are looked up.
const cache = new Map<string, ImageBytes>()

export function rememberImage(imageId: string, bytes: ImageBytes): void {
  cache.set(imageId, bytes)
}

export function cachedImage(imageId: string): ImageBytes | undefined {
  return cache.get(imageId)
}

/** A capture as a chat part with a fresh id; its bytes are kept here to upload. */
export function imagePartOf(shot: CapturedImage): { part: ChatImagePart; bytes: ImageBytes } {
  const bytes = { mediaType: shot.mediaType, data: shot.dataUrl.slice(shot.dataUrl.indexOf(',') + 1) }
  const part: ChatImagePart = { type: 'image', mediaType: shot.mediaType, imageId: newId() }
  rememberImage(part.imageId, bytes)
  return { part, bytes }
}

/** Something an <img> can show. */
export function imageSrc(bytes: ImageBytes): string {
  return `data:${bytes.mediaType};base64,${bytes.data}`
}

/** Test-only. */
export function __resetImageCache(): void {
  cache.clear()
}
