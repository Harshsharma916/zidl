import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ensureProject, projectNameForHost, __resetForTests } from '@/utils/ensureProject'
import * as api from '@/utils/api'

const made = { id: 'p_new', name: 'localhost:3000', writeKey: 'wk', teamId: 't1' }

beforeEach(() => {
  __resetForTests()
  vi.spyOn(api, 'createProject').mockResolvedValue(made)
})
afterEach(() => vi.restoreAllMocks())

describe('projectNameForHost', () => {
  it('names the project after the host, so it is recognisable in the dashboard', () => {
    expect(projectNameForHost('http://localhost:3000/checkout?x=1')).toBe('localhost:3000')
    expect(projectNameForHost('https://staging.acme.com/')).toBe('staging.acme.com')
  })

  it('falls back to a generic name for an unparseable href', () => {
    expect(projectNameForHost('not a url')).toBe('My project')
  })
})

describe('ensureProject', () => {
  it('returns the existing project without creating one', async () => {
    const existing = { id: 'p1', name: 'P', writeKey: 'wk', teamId: 't1' }
    expect(await ensureProject({ apiBase: 'b', zidlKey: 'k', existing, href: 'http://localhost:3000/' })).toBe(existing)
    expect(api.createProject).not.toHaveBeenCalled()
  })

  it('creates one named after the host when there is none', async () => {
    const out = await ensureProject({ apiBase: 'b', zidlKey: 'k', existing: null, href: 'http://localhost:3000/' })
    expect(out).toEqual(made)
    expect(api.createProject).toHaveBeenCalledWith('b', 'k', 'localhost:3000')
  })

  it('only attempts creation once, even when called repeatedly', async () => {
    const args = { apiBase: 'b', zidlKey: 'k', existing: null, href: 'http://localhost:3000/' }
    await Promise.all([ensureProject(args), ensureProject(args), ensureProject(args)])
    expect(api.createProject).toHaveBeenCalledTimes(1)
  })

  it('returns null and does not throw into the host page when creation fails', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValue(new Error('down'))
    expect(await ensureProject({ apiBase: 'b', zidlKey: 'k', existing: null, href: 'http://x/' })).toBeNull()
  })

  it('retries after a failed attempt instead of caching the failure', async () => {
    const args = { apiBase: 'b', zidlKey: 'k', existing: null, href: 'http://x/' }
    vi.spyOn(api, 'createProject').mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(made)
    expect(await ensureProject(args)).toBeNull()
    expect(await ensureProject(args)).toEqual(made)
  })
})

describe('ensureProject team', () => {
  it('files the new project under the active team when there is one', async () => {
    await ensureProject({ apiBase: 'b', zidlKey: 'k', existing: null, href: 'http://localhost:3000/', teamId: 't9' })
    expect(api.createProject).toHaveBeenCalledWith('b', 'k', 'localhost:3000', 't9')
  })
})
