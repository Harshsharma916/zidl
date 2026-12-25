import { describe, it, expect } from 'vitest'
import {
  BASE64_OVERHEAD,
  MAX_IMAGE_BYTES,
  formatBytes,
  imageTooLargeMessage,
} from '../components/DevScribePanel/modules/Tasks/utils/taskForm'

// The server's request limit.
const SERVER_BODY_LIMIT = 2 * 1024 * 1024

describe('image cap', () => {
  it('leaves a published screenshot inside the server body limit once base64-encoded', () => {
    // The whole point of the number. The previous 2 MB cap encoded to ~2.7 MB,
    // so an image at exactly the limit could never be published — it failed at
    // publish time with an opaque 413, long after the upload looked fine.
    const encoded = MAX_IMAGE_BYTES * BASE64_OVERHEAD
    expect(encoded).toBeLessThan(SERVER_BODY_LIMIT)
    // And with room to spare for the rest of the patch alongside it.
    expect(encoded).toBeLessThan(SERVER_BODY_LIMIT * 0.7)
  })
})

describe('imageTooLargeMessage', () => {
  it('names the size picked and the size allowed', () => {
    const msg = imageTooLargeMessage(3_400_000)
    expect(msg).toContain('3.4 MB')
    expect(msg).toContain('1.0 MB')
  })

  it('derives the limit from the constant, so the two cannot drift', () => {
    // The old message hardcoded "2 MB" and silently outlived its own constant.
    expect(imageTooLargeMessage(9_000_000)).toContain(formatBytes(MAX_IMAGE_BYTES))
  })
})

describe('formatBytes', () => {
  it('scales the unit to the size', () => {
    expect(formatBytes(512)).toBe('512 bytes')
    expect(formatBytes(64_000)).toBe('64 KB')
    expect(formatBytes(2_500_000)).toBe('2.5 MB')
  })
})
