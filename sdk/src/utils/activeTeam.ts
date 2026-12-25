/**
 * The team the panel is working under, and who the tester says they are.
 *
 * Mirrors `activeProject.ts`: localStorage, guarded on every access because it
 * throws in sandboxed host contexts, and validated field by field so one
 * corrupt entry cannot discard the rest.
 *
 * `meId` is self-declared and is NOT authentication — anyone holding the zidl
 * key can claim to be any member. It exists so a tester on a five-person team
 * is not re-picking the assignee on every task.
 */
import { readSlice, writeSlice } from './store'

export interface ActiveTeamState {
  teamId: string | null
  meId: string | null
}

const EMPTY: ActiveTeamState = { teamId: null, meId: null }

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

export function readActiveTeam(): ActiveTeamState {
  return readSlice('activeTeam', (raw) => {
    const o = raw as Record<string, unknown> | null | undefined
    if (!o || typeof o !== 'object') return EMPTY
    return { teamId: str(o.teamId), meId: str(o.meId) }
  })
}

/** Read-merge-write, so each caller persists only the field it owns. */
export function writeActiveTeam(patch: Partial<ActiveTeamState>): void {
  writeSlice('activeTeam', { ...readActiveTeam(), ...patch })
}
