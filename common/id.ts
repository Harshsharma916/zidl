// Stable unique id for client-created entities. Uses the platform UUID when
// available; falls back for older runtimes/test envs.
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `id-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}
