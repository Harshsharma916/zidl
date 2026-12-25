import type { Session } from '@common/session'
import type { BoardPatch } from '@common/board'
import type { Label } from '@common/labels'

export class SyncError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'SyncError'
    this.status = status
  }
}

export interface ProjectSummary {
  id: string
  name: string
  writeKey: string
  /** The team this project belongs to. Null on a project filed under no team. */
  teamId?: string | null
}

export async function listProjects(
  apiBase: string,
  zidlKey: string,
  teamId?: string | null,
): Promise<ProjectSummary[]> {
  const q = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
  const res = await fetch(`${apiBase}/api/projects${q}`, {
    headers: { 'x-zidl-activation': zidlKey },
  })
  if (!res.ok) throw new SyncError(res.status, `zidl list projects failed (${res.status})`)
  const body = (await res.json()) as { projects: ProjectSummary[] }
  return body.projects
}

export async function createProject(
  apiBase: string,
  zidlKey: string,
  name: string,
  teamId?: string | null,
): Promise<ProjectSummary> {
  const res = await fetch(`${apiBase}/api/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zidl-activation': zidlKey },
    body: JSON.stringify(teamId ? { name, teamId } : { name }),
  })
  if (!res.ok) throw new SyncError(res.status, `zidl create project failed (${res.status})`)
  const { id, name: n, writeKey, teamId: tid } = (await res.json()) as ProjectSummary
  return { id, name: n, writeKey, teamId: tid ?? null }
}

export async function updateProject(
  apiBase: string,
  zidlKey: string,
  id: string,
  patch: { name?: string },
): Promise<ProjectSummary> {
  const res = await fetch(`${apiBase}/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'x-zidl-activation': zidlKey },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new SyncError(res.status, `zidl update project failed (${res.status})`)
  const { id: pid, name, writeKey, teamId: tid } = (await res.json()) as ProjectSummary
  // teamId must survive the round trip. Dropping it produced a ProjectSummary
  // that looked complete, got persisted as the active project, and then made
  // ProjectPicker's "clear a project that isn't in this team" guard bail on
  // `!active?.teamId` — so the panel went on publishing one team's board into
  // another team's project.
  return { id: pid, name, writeKey, teamId: tid ?? null }
}

/**
 * Delete a project, its board and every session filed under it. Irreversible,
 * and share links handed out for those sessions stop resolving — the panel
 * confirms before calling this.
 */
export async function deleteProject(apiBase: string, zidlKey: string, id: string): Promise<void> {
  const res = await fetch(`${apiBase}/api/projects/${id}`, {
    method: 'DELETE',
    headers: { 'x-zidl-activation': zidlKey },
  })
  if (!res.ok) throw new SyncError(res.status, `zidl delete project failed (${res.status})`)
}

// --- Team board -------------------------------------------------------------
// Authenticated with the zidl key, not the project write key: the board is
// read-write for anyone holding the key, which is the point of it.

export interface BoardResponse {
  // No session id: the server stopped returning it. Handing the board's id to
  // every caller made it readable through the unauthenticated GET
  // /api/sessions/:id. Nothing here ever used it.
  board: Session
}

export async function fetchBoard(
  apiBase: string,
  zidlKey: string,
  projectId: string,
): Promise<BoardResponse> {
  const res = await fetch(`${apiBase}/api/projects/${projectId}/board`, {
    headers: { 'x-zidl-activation': zidlKey },
  })
  if (!res.ok) throw new SyncError(res.status, `zidl pull board failed (${res.status})`)
  return (await res.json()) as BoardResponse
}

export async function publishBoard(
  apiBase: string,
  zidlKey: string,
  projectId: string,
  patch: BoardPatch,
): Promise<BoardResponse> {
  const res = await fetch(`${apiBase}/api/projects/${projectId}/board`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-zidl-activation': zidlKey },
    body: JSON.stringify({ patch }),
  })
  if (!res.ok) throw new SyncError(res.status, `zidl publish board failed (${res.status})`)
  return (await res.json()) as BoardResponse
}

// --- Teams ------------------------------------------------------------------
// Read with the page's key: the panel has no signed-in user. See docs/server-api.md.

export interface TeamMember {
  id: string
  /**
   * Display name, already resolved by the server — never a raw email address:
   * the key is in the page source, so anyone who opens the page can read this.
   */
  name: string
  role: string
}

export interface TeamSummary {
  id: string
  name: string
  /** userId of the creator — the assignee fallback when nobody has said "I am". */
  createdBy: string
  members: TeamMember[]
  labels: Label[]
}

export async function listTeams(apiBase: string, zidlKey: string): Promise<TeamSummary[]> {
  const res = await fetch(`${apiBase}/api/sdk/teams`, {
    headers: { 'x-zidl-activation': zidlKey },
  })
  if (!res.ok) throw new SyncError(res.status, `zidl list teams failed (${res.status})`)
  const body = (await res.json()) as { teams: TeamSummary[] }
  return body.teams
}

export async function createTeamLabel(
  apiBase: string,
  zidlKey: string,
  teamId: string,
  name: string,
  color: string,
): Promise<Label> {
  const res = await fetch(`${apiBase}/api/sdk/teams/${teamId}/labels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zidl-activation': zidlKey },
    body: JSON.stringify({ name, color }),
  })
  if (!res.ok) throw new SyncError(res.status, `zidl create label failed (${res.status})`)
  const body = (await res.json()) as { label: Label }
  return body.label
}
