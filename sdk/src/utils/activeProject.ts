import type { ProjectSummary } from './api'
import { readSlice, writeSlice } from './store'

export function readActiveProject(): ProjectSummary | null {
  return readSlice('activeProject', (raw) => {
    const p = raw as ProjectSummary | null | undefined
    if (p && typeof p.id === 'string' && typeof p.writeKey === 'string') return p
    return null
  })
}

export function writeActiveProject(p: ProjectSummary | null): void {
  writeSlice('activeProject', p)
}
