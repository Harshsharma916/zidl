export type CaptureErrorKind = 'load' | 'render' | 'too_large'

/** Why a screenshot could not be taken. Shared by the embed and capture.js. */
export class CaptureError extends Error {
  readonly kind: CaptureErrorKind

  constructor(kind: CaptureErrorKind, message: string) {
    super(message)
    this.name = 'CaptureError'
    this.kind = kind
  }
}

// By name, not instanceof: capture.js carries its own copy of the class.
export function isCaptureError(e: unknown): e is CaptureError {
  return e instanceof Error && e.name === 'CaptureError' && typeof (e as CaptureError).kind === 'string'
}

/** What the reader is told, where the screenshot would have gone. */
export function captureErrorMessage(e: unknown): string {
  if (!isCaptureError(e)) return "Couldn't capture that area."
  if (e.kind === 'load') return "Couldn't load the screenshot tool."
  if (e.kind === 'too_large') return 'That area is too large to attach. Select a smaller part.'
  return "Couldn't capture that area."
}
