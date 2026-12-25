import { normalizeRepoPath, WorkspaceError } from './paths'

export interface FsEntry {
  name: string
  kind: 'file' | 'directory'
}

export interface FsBackend {
  readFile(path: string): Promise<string | null>
  writeFile(path: string, content: string): Promise<void>
  removeFile(path: string): Promise<void>
  /** '' is the root. Returns [] for a directory that does not exist. */
  listDir(path: string): Promise<FsEntry[]>
}

/**
 * Used by tests and by the e2e test hook. Writes go through to `seed` too
 * (the e2e hook's `__ZIDL_TEST_WORKSPACE__`), which a second call to this
 * function — a fresh Map each time — reads back from as its starting point.
 * Without that, e.g. the agent's own backend and the changed-files card's
 * revert-time backend would silently diverge after the first edit.
 */
export function memoryBackend(seed: Record<string, string> = {}): FsBackend & { files: Map<string, string> } {
  const files = new Map(Object.entries(seed))
  return {
    files,
    async readFile(path) {
      return files.get(path) ?? null
    },
    async writeFile(path, content) {
      files.set(path, content)
      seed[path] = content
    },
    async removeFile(path) {
      files.delete(path)
      delete seed[path]
    },
    async listDir(path) {
      const prefix = path ? `${path}/` : ''
      const entries = new Map<string, FsEntry>()
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        if (!rest) continue
        const slash = rest.indexOf('/')
        const name = slash === -1 ? rest : rest.slice(0, slash)
        entries.set(name, { name, kind: slash === -1 ? 'file' : 'directory' })
      }
      return [...entries.values()]
    },
  }
}

function isNotFound(err: unknown): boolean {
  return err instanceof Error && err.name === 'NotFoundError'
}

async function dirHandle(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let handle = root
  for (const segment of segments) {
    try {
      handle = await handle.getDirectoryHandle(segment, { create })
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }
  return handle
}

export function directoryBackend(root: FileSystemDirectoryHandle): FsBackend {
  const split = (path: string) => {
    const segments = normalizeRepoPath(path).split('/')
    return { dir: segments.slice(0, -1), name: segments[segments.length - 1] }
  }

  return {
    async readFile(path) {
      const { dir, name } = split(path)
      const parent = await dirHandle(root, dir, false)
      if (!parent) return null
      try {
        const file = await (await parent.getFileHandle(name)).getFile()
        return await file.text()
      } catch (err) {
        if (isNotFound(err)) return null
        throw err
      }
    },

    async writeFile(path, content) {
      const { dir, name } = split(path)
      const parent = await dirHandle(root, dir, true)
      if (!parent) throw new WorkspaceError('not_found', `Could not create ${path}`)
      const handle = await parent.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      await writable.write(content)
      await writable.close()
    },

    async removeFile(path) {
      const { dir, name } = split(path)
      const parent = await dirHandle(root, dir, false)
      if (!parent) return
      try {
        await parent.removeEntry(name)
      } catch (err) {
        if (!isNotFound(err)) throw err
        /* already gone */
      }
    },

    async listDir(path) {
      const parent = await dirHandle(root, path ? normalizeRepoPath(path).split('/') : [], false)
      if (!parent) return []
      const entries: FsEntry[] = []
      for await (const [name, handle] of parent.entries()) {
        entries.push({ name, kind: handle.kind === 'directory' ? 'directory' : 'file' })
      }
      return entries
    },
  }
}
