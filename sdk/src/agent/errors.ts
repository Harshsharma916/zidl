export type ProviderErrorKind =
  | 'auth'
  | 'rate'
  | 'server'
  | 'context'
  | 'tools_unsupported'
  | 'image_unsupported'
  | 'bad_request'
  | 'network'

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind
  readonly status?: number

  constructor(kind: ProviderErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'ProviderError'
    this.kind = kind
    this.status = status
  }
}

// The body text is the only signal a 400 gives about which limit was hit.
export function classifyHttpError(status: number, body: string): ProviderError {
  const text = body.slice(0, 500)
  const lower = text.toLowerCase()
  if (status === 401 || status === 403) return new ProviderError('auth', text || 'Key rejected', status)
  if (status === 429) return new ProviderError('rate', text || 'Rate limited', status)
  if (status >= 500) return new ProviderError('server', text || 'Provider error', status)
  if (/context|too long|maximum.*token|token.*maximum/.test(lower)) return new ProviderError('context', text, status)
  if (/image|vision/.test(lower)) return new ProviderError('image_unsupported', text, status)
  if (/tool|function.call/.test(lower)) return new ProviderError('tools_unsupported', text, status)
  return new ProviderError('bad_request', text || `Request failed (${status})`, status)
}

export function isAbortError(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}
