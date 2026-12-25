import { readLocalRoots, readRootOverride } from '@/utils/localSourceRoot'

/**
 * A changed file as it exists on THIS machine. The folder grant gives a name,
 * not a path, so the repo root comes from the same place "Open in code" uses.
 */
export function absoluteChangedPath(folderName: string | null, relPath: string): string {
  if (!folderName) return relPath
  const learned = readLocalRoots()[folderName]
  const typed = readRootOverride()
  const root = learned ?? (typed ? normaliseRoot(typed, folderName) : '')
  return root ? `${root}/${folderName}/${relPath}` : relPath
}

/** Trailing slashes off, and the repo folder off if the reader included it. */
function normaliseRoot(prefix: string, folderName: string): string {
  const trimmed = prefix.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/')
  return trimmed.endsWith(`/${folderName}`) ? trimmed.slice(0, -(folderName.length + 1)) : trimmed
}
