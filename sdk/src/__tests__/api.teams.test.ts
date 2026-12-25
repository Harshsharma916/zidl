import { describe, it, expect, vi, afterEach } from 'vitest'
import { listTeams, createTeamLabel, SyncError } from '@/utils/api'

const team = {
  id: 'tm_web',
  name: 'Web',
  createdBy: 'usr_ann',
  members: [{ id: 'usr_ann', name: 'Ann', role: 'owner' }],
  labels: [{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }],
}

afterEach(() => vi.unstubAllGlobals())

function stubFetch(res: { ok?: boolean; status?: number; json?: () => unknown }) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, ...res })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('listTeams', () => {
  it('sends the activation header and returns the teams', async () => {
    const fetchMock = stubFetch({ json: () => ({ teams: [team] }) })
    const teams = await listTeams('http://api.test', 'zk_a')
    expect(teams).toEqual([team])
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/sdk/teams', {
      headers: { 'x-zidl-activation': 'zk_a' },
    })
  })

  it('throws a SyncError carrying the status', async () => {
    stubFetch({ ok: false, status: 403 })
    await expect(listTeams('http://api.test', 'zk_a')).rejects.toBeInstanceOf(SyncError)
  })
})

describe('createTeamLabel', () => {
  it('posts the label and returns the minted one', async () => {
    const label = { id: 'lbl_new', name: 'Chore', color: '#faad14' }
    const fetchMock = stubFetch({ json: () => ({ label }) })
    const created = await createTeamLabel('http://api.test', 'zk_a', 'tm_web', 'Chore', '#faad14')
    expect(created).toEqual(label)
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/sdk/teams/tm_web/labels', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-zidl-activation': 'zk_a' },
      body: JSON.stringify({ name: 'Chore', color: '#faad14' }),
    })
  })
})
