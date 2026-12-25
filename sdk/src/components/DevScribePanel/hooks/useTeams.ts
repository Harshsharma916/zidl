import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Label } from '@common/labels'
import { listTeams, createTeamLabel, type TeamMember, type TeamSummary } from '@/utils/api'
import { readActiveTeam, writeActiveTeam } from '@/utils/activeTeam'

/**
 * The team the panel is working under: which one, who is on it, its labels, and
 * who the tester says they are.
 *
 * Teams are a network feature and the panel is fully usable without one, so a
 * failed or impossible fetch is not an error state — it is `available: false`
 * with empty lists, and every consumer degrades on that.
 */
export function useTeams({
  apiBase,
  zidlKey,
}: {
  apiBase?: string
  zidlKey?: string
}) {
  const [teams, setTeams] = useState<TeamSummary[]>([])
  const [available, setAvailable] = useState(false)
  const [teamId, setTeamIdState] = useState<string | null>(() => readActiveTeam().teamId)
  const [meId, setMeIdState] = useState<string | null>(() => readActiveTeam().meId)

  const setTeamId = useCallback((id: string | null) => {
    setTeamIdState(id)
    writeActiveTeam({ teamId: id })
  }, [])

  const setMeId = useCallback((id: string | null) => {
    setMeIdState(id)
    writeActiveTeam({ meId: id })
  }, [])

  // The fetch below needs the current selection without re-running whenever it
  // changes — switching team must not refetch the list it was chosen from.
  const teamIdRef = useRef(teamId)
  teamIdRef.current = teamId

  useEffect(() => {
    if (!apiBase || !zidlKey) {
      setTeams([])
      setAvailable(false)
      return
    }
    let cancelled = false
    listTeams(apiBase, zidlKey)
      .then((list) => {
        if (cancelled) return
        setTeams(list)
        setAvailable(true)
        // A stored team that has gone away would leave the panel pointing at
        // nothing, so selection falls back to the first available — and the
        // fallback is PERSISTED, or the dead id stays in localStorage and this
        // runs again on every mount.
        const prev = teamIdRef.current
        if (!prev || !list.some((t) => t.id === prev)) setTeamId(list[0]?.id ?? null)
      })
      .catch(() => {
        if (cancelled) return
        setTeams([])
        setAvailable(false)
      })
    return () => {
      cancelled = true
    }
  }, [apiBase, zidlKey, setTeamId])

  const team = useMemo(() => teams.find((t) => t.id === teamId) ?? null, [teams, teamId])

  // Memoized on `team`, not rebuilt per render: these are dependencies of the
  // memo below and props on the modal, so fresh array literals would recompute
  // and re-render on every pass.
  const members = useMemo<TeamMember[]>(() => team?.members ?? [], [team])
  const labels = useMemo<Label[]>(() => team?.labels ?? [], [team])

  /**
   * Who a new task lands on: whoever the tester said they are, else the team's
   * creator. Both are conveniences — see `activeTeam.ts` on why neither is
   * authentication.
   */
  const defaultAssigneeId = useMemo(() => {
    if (meId && members.some((m) => m.id === meId)) return meId
    return team?.createdBy ?? null
  }, [meId, members, team])

  const addLabel = useCallback(
    async (name: string, color: string): Promise<Label> => {
      if (!apiBase || !zidlKey || !team) throw new Error('no team')
      const label = await createTeamLabel(apiBase, zidlKey, team.id, name, color)
      setTeams((prev) =>
        prev.map((t) => (t.id === team.id ? { ...t, labels: [...t.labels, label] } : t)),
      )
      return label
    },
    [apiBase, zidlKey, team],
  )

  return {
    teams,
    team,
    teamId,
    setTeamId,
    meId,
    setMeId,
    members,
    labels,
    addLabel,
    defaultAssigneeId,
    available,
  }
}
