import { createProject, type ProjectSummary } from '@/utils/api'

/** Names the project after its host, so it is recognisable in a dashboard listing. */
export function projectNameForHost(href: string): string {
  try {
    return new URL(href).host || 'My project'
  } catch {
    return 'My project'
  }
}

// Shared while a request is running, so a burst of captures makes one project.
// Cleared once it settles: a cached failure would block retries, and a cached
// success would hand back a project deleted later.
let inFlight: Promise<ProjectSummary | null> | null = null

export async function ensureProject({
  apiBase,
  zidlKey,
  existing,
  href,
  teamId,
}: {
  apiBase: string
  zidlKey: string
  existing: ProjectSummary | null
  href: string
  teamId?: string | null
}): Promise<ProjectSummary | null> {
  if (existing) return existing
  if (inFlight) return inFlight

  const name = projectNameForHost(href)
  const attempt = (teamId ? createProject(apiBase, zidlKey, name, teamId) : createProject(apiBase, zidlKey, name))
    .catch((e) => {
      // Never throw into the host page; null is the ordinary "no project" state.
      console.error('[zidl] could not create a project', e)
      return null
    })
    .finally(() => {
      inFlight = null
    })
  inFlight = attempt
  return attempt
}

/** Test-only. */
export function __resetForTests(): void {
  inFlight = null
}
