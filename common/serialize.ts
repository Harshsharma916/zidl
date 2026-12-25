import { SCHEMA_VERSION, type Session } from './session'

export class SessionParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionParseError'
  }
}

export function serializeSession(session: Session): string {
  return JSON.stringify(session)
}

const REQUIRED_ARRAY_FIELDS = ['tasks', 'notes', 'drawings', 'tour'] as const
const REQUIRED_STRING_FIELDS = ['id', 'title', 'target', 'targetKind'] as const

export function deserializeSession(json: string): Session {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new SessionParseError('Session JSON is not valid JSON')
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new SessionParseError('Session must be an object')
  }
  const obj = parsed as Record<string, unknown>

  if (obj.schemaVersion !== SCHEMA_VERSION) {
    throw new SessionParseError(
      `Unsupported schemaVersion: ${String(obj.schemaVersion)} (expected ${SCHEMA_VERSION})`,
    )
  }
  for (const f of REQUIRED_STRING_FIELDS) {
    if (typeof obj[f] !== 'string') {
      throw new SessionParseError(`Missing or invalid field: ${f}`)
    }
  }
  for (const f of REQUIRED_ARRAY_FIELDS) {
    if (!Array.isArray(obj[f])) {
      throw new SessionParseError(`Missing or invalid array field: ${f}`)
    }
  }

  return parsed as Session
}
