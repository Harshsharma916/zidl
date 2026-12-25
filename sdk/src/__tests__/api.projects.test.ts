import { describe, it, expect, vi, afterEach } from 'vitest'
import { listProjects, createProject, updateProject } from '../utils/api'

afterEach(() => vi.restoreAllMocks())

describe('project api', () => {
  it('listProjects sends the activation header and returns the array', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ projects: [{ id: 'p1', name: 'A', writeKey: 'pk_1' }] }), { status: 200 }),
    )
    const out = await listProjects('http://api.test', 'zk_1')
    expect(out).toEqual([{ id: 'p1', name: 'A', writeKey: 'pk_1' }])
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('http://api.test/api/projects')
    expect((init as RequestInit).headers).toMatchObject({ 'x-zidl-activation': 'zk_1' })
  })

  it('createProject posts the name and returns the project', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'p2', name: 'New', writeKey: 'pk_2' }), { status: 201 }),
    )
    const p = await createProject('http://api.test', 'zk_1', 'New')
    expect(p).toEqual({ id: 'p2', name: 'New', writeKey: 'pk_2', teamId: null })
  })

  // teamId has to survive the round trip. Dropping it yielded a summary that
  // looked complete, got persisted as the active project, and then made
  // ProjectPicker's "clear a project that isn't in this team" guard bail on
  // `!active?.teamId` — so the panel kept publishing one team's board into
  // another team's project. This assertion used to omit teamId and so pinned
  // the bug in place.
  it('updateProject PATCHes the name and returns the project, teamId included', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'p1',
          name: 'B',
          writeKey: 'pk_1',
          teamId: 'tm_web',
        }),
        { status: 200 },
      ),
    )
    const p = await updateProject('http://api.test', 'zk_1', 'p1', { name: 'B' })
    expect(p).toEqual({ id: 'p1', name: 'B', writeKey: 'pk_1', teamId: 'tm_web' })
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('http://api.test/api/projects/p1')
    expect((init as RequestInit).method).toBe('PATCH')
    expect((init as RequestInit).headers).toMatchObject({ 'x-zidl-activation': 'zk_1' })
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ name: 'B' })
  })

  it('updateProject throws a SyncError when the server rejects it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('bad', { status: 400 }))
    await expect(
      updateProject('http://api.test', 'zk_1', 'p1', { name: 'nope' }),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('passes teamId as a query param when filtering', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => ({ projects: [] }) })
    vi.stubGlobal('fetch', fetchMock)
    await listProjects('http://api.test', 'zk_a', 'tm_web')
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/projects?teamId=tm_web', {
      headers: { 'x-zidl-activation': 'zk_a' },
    })
  })

  it('omits the query param entirely when no team is given', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => ({ projects: [] }) })
    vi.stubGlobal('fetch', fetchMock)
    await listProjects('http://api.test', 'zk_a')
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/projects', {
      headers: { 'x-zidl-activation': 'zk_a' },
    })
  })

  it('sends teamId when creating a project', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: () => ({ id: 'p1', name: 'N', writeKey: 'w' }) })
    vi.stubGlobal('fetch', fetchMock)
    await createProject('http://api.test', 'zk_a', 'N', 'tm_web')
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ name: 'N', teamId: 'tm_web' }))
  })
})
