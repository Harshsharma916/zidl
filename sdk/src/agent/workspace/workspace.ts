import type { FsBackend } from './backends'
import { isIgnored, normalizeRepoPath, parseGitignore, WorkspaceError } from './paths'

export const MAX_READ_BYTES = 200 * 1024
export const MAX_SEARCH_HITS = 100
const MAX_LIST_ENTRIES = 500

export interface SearchHit {
  path: string
  line: number
  text: string
}

export interface Workspace {
  list(path?: string, depth?: number): Promise<string[]>
  read(path: string): Promise<{ content: string; truncated: boolean } | null>
  readRaw(path: string): Promise<string | null>
  write(path: string, content: string): Promise<void>
  remove(path: string): Promise<void>
  search(query: string, path?: string): Promise<SearchHit[]>
}

export function createWorkspace(backend: FsBackend): Workspace {
  let patterns: string[] | null = null

  const ignorePatterns = async (): Promise<string[]> => {
    if (patterns) return patterns
    const text = await backend.readFile('.gitignore')
    patterns = text ? parseGitignore(text) : []
    return patterns
  }

  const guard = (path: string): string => {
    const normalized = normalizeRepoPath(path)
    if (isIgnored(normalized, [])) throw new WorkspaceError('forbidden', `${normalized} is off limits`)
    return normalized
  }

  async function walk(dir: string, depth: number, out: string[], skip: string[]): Promise<void> {
    if (out.length >= MAX_LIST_ENTRIES) return
    for (const entry of await backend.listDir(dir)) {
      const full = dir ? `${dir}/${entry.name}` : entry.name
      if (isIgnored(full, skip)) continue
      if (entry.kind === 'directory') {
        out.push(`${full}/`)
        if (depth > 1) await walk(full, depth - 1, out, skip)
      } else {
        out.push(full)
      }
      if (out.length >= MAX_LIST_ENTRIES) return
    }
  }

  async function files(dir: string, skip: string[], out: string[]): Promise<void> {
    for (const entry of await backend.listDir(dir)) {
      const full = dir ? `${dir}/${entry.name}` : entry.name
      if (isIgnored(full, skip)) continue
      if (entry.kind === 'directory') await files(full, skip, out)
      else out.push(full)
    }
  }

  return {
    async list(path = '', depth = 1) {
      const skip = await ignorePatterns()
      const root = path ? normalizeRepoPath(path) : ''
      const out: string[] = []
      await walk(root, depth, out, skip)
      return out.sort()
    },

    async read(path) {
      const content = await backend.readFile(guard(path))
      if (content === null) return null
      return content.length > MAX_READ_BYTES
        ? { content: content.slice(0, MAX_READ_BYTES), truncated: true }
        : { content, truncated: false }
    },

    async readRaw(path) {
      return backend.readFile(guard(path))
    },

    async write(path, content) {
      return backend.writeFile(guard(path), content)
    },

    async remove(path) {
      return backend.removeFile(guard(path))
    },

    async search(query, path = '') {
      const skip = await ignorePatterns()
      const root = path ? normalizeRepoPath(path) : ''
      const found: string[] = []
      await files(root, skip, found)
      const needle = query.toLowerCase()
      const hits: SearchHit[] = []
      for (const file of found.sort()) {
        const content = await backend.readFile(file)
        if (content === null || content.length > MAX_READ_BYTES) continue
        const lines = content.split('\n')
        for (let i = 0; i < lines.length; i++) {
          if (!lines[i].toLowerCase().includes(needle)) continue
          hits.push({ path: file, line: i + 1, text: lines[i].slice(0, 300) })
          if (hits.length >= MAX_SEARCH_HITS) return hits
        }
      }
      return hits
    },
  }
}
