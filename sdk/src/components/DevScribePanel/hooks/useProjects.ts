import { useCallback, useEffect, useState } from 'react'
import { listProjects, type ProjectSummary } from '@/utils/api'

export interface Projects {
  projects: ProjectSummary[]
  /** False until the first listing settles; the count is not trustworthy before. */
  loaded: boolean
  refresh(): void
}

/**
 * The team's projects, owned by the panel rather than by the picker: whether a
 * capture may create a project depends on this count, and that question is
 * asked with the panel — and the picker — closed.
 */
export function useProjects({
  apiBase,
  zidlKey,
  teamId,
}: {
  apiBase?: string
  zidlKey?: string
  teamId?: string | null
}): Projects {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [reloads, setReloads] = useState(0)
  const refresh = useCallback(() => setReloads((n) => n + 1), [])

  useEffect(() => {
    if (!apiBase || !zidlKey) {
      setProjects([])
      setLoaded(false)
      return
    }
    let cancelled = false
    listProjects(apiBase, zidlKey, teamId)
      .then((list) => {
        if (cancelled) return
        setProjects(list)
        setLoaded(true)
      })
      .catch(() => {
        // A failed listing is not an empty account: staying unloaded keeps
        // auto-create from firing on a network blip.
        if (!cancelled) setProjects([])
      })
    return () => {
      cancelled = true
    }
  }, [apiBase, zidlKey, teamId, reloads])

  return { projects, loaded, refresh }
}
