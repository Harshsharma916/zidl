import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useTeams } from '@/components/DevScribePanel/hooks/useTeams'
import * as api from '@/utils/api'
import { readActiveTeam, writeActiveTeam } from '@/utils/activeTeam'

const personal: api.TeamSummary = {
  id: 'tm_personal',
  name: 'Personal',
  createdBy: 'usr_ann',
  members: [{ id: 'usr_ann', name: 'Ann', role: 'owner' }],
  labels: [],
}
const web: api.TeamSummary = {
  id: 'tm_web',
  name: 'Web',
  createdBy: 'usr_ann',
  members: [
    { id: 'usr_ann', name: 'Ann', role: 'owner' },
    { id: 'usr_bo', name: 'Bo', role: 'member' },
  ],
  labels: [{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }],
}

const opts = { apiBase: 'http://api.test', zidlKey: 'zk_a', enabled: true }

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('useTeams', () => {
  it('loads teams and selects the first when none is stored', async () => {
    vi.spyOn(api, 'listTeams').mockResolvedValue([personal, web])
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.available).toBe(true))
    expect(result.current.teamId).toBe('tm_personal')
    expect(result.current.members).toHaveLength(1)
  })

  it('restores the stored team', async () => {
    writeActiveTeam({ teamId: 'tm_web', meId: 'usr_bo' })
    vi.spyOn(api, 'listTeams').mockResolvedValue([personal, web])
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.teamId).toBe('tm_web'))
    expect(result.current.labels).toEqual(web.labels)
    expect(result.current.meId).toBe('usr_bo')
  })

  // A stored team that has gone away must not leave the panel pointing
  // at nothing.
  it('falls back to the first team when the stored one no longer exists', async () => {
    writeActiveTeam({ teamId: 'tm_gone', meId: 'usr_ann' })
    vi.spyOn(api, 'listTeams').mockResolvedValue([personal, web])
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.teamId).toBe('tm_personal'))
    // Persisted, or the dead id survives the reload and the fallback runs again
    // on every mount.
    const stored = readActiveTeam()
    expect(stored.teamId).toBe('tm_personal')
    expect(stored.meId).toBe('usr_ann')
  })

  it('reports unavailable and stays empty when the fetch fails', async () => {
    vi.spyOn(api, 'listTeams').mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.teams).toEqual([]))
    expect(result.current.available).toBe(false)
    expect(result.current.members).toEqual([])
    expect(result.current.labels).toEqual([])
  })

  it('never fetches without an apiBase or key', async () => {
    const spy = vi.spyOn(api, 'listTeams')
    const { result } = renderHook(() => useTeams({ ...opts, zidlKey: undefined }))
    await waitFor(() => expect(result.current.available).toBe(false))
    expect(spy).not.toHaveBeenCalled()
  })

  it('defaults the assignee to me, falling back to the team creator', async () => {
    vi.spyOn(api, 'listTeams').mockResolvedValue([web])
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.teamId).toBe('tm_web'))
    expect(result.current.defaultAssigneeId).toBe('usr_ann') // creator, nobody declared

    act(() => result.current.setMeId('usr_bo'))
    await waitFor(() => expect(result.current.defaultAssigneeId).toBe('usr_bo'))
  })

  it('appends a created label to the active team', async () => {
    vi.spyOn(api, 'listTeams').mockResolvedValue([web])
    const created = { id: 'lbl_new', name: 'Chore', color: '#faad14' }
    vi.spyOn(api, 'createTeamLabel').mockResolvedValue(created)
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.teamId).toBe('tm_web'))

    await act(async () => {
      await result.current.addLabel('Chore', '#faad14')
    })
    expect(result.current.labels).toContainEqual(created)
  })

  it('persists a team switch', async () => {
    vi.spyOn(api, 'listTeams').mockResolvedValue([personal, web])
    const { result } = renderHook(() => useTeams(opts))
    await waitFor(() => expect(result.current.available).toBe(true))
    act(() => result.current.setTeamId('tm_web'))
    await waitFor(() => expect(result.current.teamId).toBe('tm_web'))
    expect(readActiveTeam().teamId).toBe('tm_web')
  })
})
