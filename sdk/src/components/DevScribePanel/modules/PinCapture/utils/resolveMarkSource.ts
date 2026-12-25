import type { ScreenMark } from '@/utils/mark'
import { rememberLocalRoot } from '@/utils/localSourceRoot'
import { resolveFrame } from './sourceMap'

// The second half of source detection under React 19.
//
// `captureMark` runs while the overlay is hidden and must stay synchronous —
// it is measuring a page that is about to move. What it can collect there is a
// list of positions in the dev bundle. Turning those into files means fetching
// source maps, so it happens here, after the mark exists and the modal is
// already on screen. The mark is patched in place of the original; a tester who
// saves before the lookup lands simply stores what React could tell us
// synchronously, which is what they got before any of this existed.

/** A resolved file inside a dependency answers "which component", not "whose bug". */
const VENDOR = /(^|\/)(node_modules|\.pnpm|\.yarn)\//

export interface ResolveOptions {
  /** Give up and keep the unresolved mark. Pinning must never hang on a fetch. */
  timeoutMs?: number
}

/**
 * Resolve a mark's bundled frames to a real file, returning a patched copy.
 *
 * Returns the mark unchanged when there is nothing to resolve (React 18 already
 * answered, or the dev server serves no maps), so callers can apply the result
 * unconditionally.
 */
export async function resolveMarkSource(
  mark: ScreenMark,
  { timeoutMs = 4000 }: ResolveOptions = {},
): Promise<ScreenMark> {
  const frames = mark.bundledFrames
  if (mark.detectedFile || !frames?.length) return mark

  const lookup = (async () => {
    for (const frame of frames) {
      const hit = await resolveFrame(frame)
      // A frame inside a dependency is not the tester's bug: keep climbing to
      // the app code that rendered it.
      if (!hit || VENDOR.test(hit.file)) continue
      return hit
    }
    return null
  })()

  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
  const hit = await Promise.race([lookup, timeout])
  if (!hit) return mark

  // Same reasoning as in captureMark: this path resolved on this machine, so
  // the prefix in front of the repo is this machine's.
  rememberLocalRoot(hit.file)

  return {
    ...mark,
    detectedFile: hit.file,
    detectedLine: hit.line,
    columnNumber: hit.column,
    detectionMethod: 'react-debug-stack',
  }
}
