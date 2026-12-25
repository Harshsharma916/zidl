export type WorkspaceErrorCode = 'bad_path' | 'forbidden' | 'not_found' | 'no_match' | 'many_matches'

export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode

  constructor(code: WorkspaceErrorCode, message: string) {
    super(message)
    this.name = 'WorkspaceError'
    this.code = code
  }
}

/** Model-supplied paths are untrusted: everything stays inside the granted folder. */
export function normalizeRepoPath(input: string): string {
  const raw = (input ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw) || raw.includes('\u0000')) {
    throw new WorkspaceError('bad_path', `Not a repo-relative path: ${input}`)
  }
  const segments = raw.split('/').filter((s) => s.length > 0)
  if (!segments.length || segments.some((s) => s === '.' || s === '..')) {
    throw new WorkspaceError('bad_path', `Not a repo-relative path: ${input}`)
  }
  return segments.join('/')
}

export function isForbidden(path: string): boolean {
  return path
    .split('/')
    .some((raw) => {
      // Case-fold and strip trailing dots/spaces: filesystems that resolve
      // ".ENV" or ".git." to the real file must not slip past this guard.
      const segment = raw.toLowerCase().replace(/[. ]+$/, '')
      return segment === '.git' || segment === 'node_modules' || segment.startsWith('.env')
    })
}

const SKIPPED_DIRS = ['dist', 'build', '.next']

export function parseGitignore(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('!'))
}

function toRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split('*')
    .map((part) => part.replace(/[.+^${}()|[\]\\?]/g, '\\$&'))
    .join('[^/]*')
  return new RegExp(`^${escaped}$`)
}

export function isIgnored(path: string, patterns: string[]): boolean {
  const segments = path.split('/')
  if (isForbidden(path) || segments.some((s) => SKIPPED_DIRS.includes(s))) return true
  return patterns.some((pattern) => {
    const anchored = pattern.startsWith('/')
    const body = (anchored ? pattern.slice(1) : pattern).replace(/\/$/, '')
    if (!body) return false
    const re = toRegExp(body)
    if (anchored || body.includes('/')) return re.test(path) || path.startsWith(`${body}/`)
    return segments.some((segment) => re.test(segment))
  })
}
