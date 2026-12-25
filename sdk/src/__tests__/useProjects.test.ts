import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import * as api from '@/utils/api'
import { useProjects } from '@/components/DevScribePanel/hooks/useProjects'

const opts = { apiBase: 'http://api.test', zidlKey: 'zk_1', teamId: 'tm_web' }
const project = { id: 'p1', name: 'Shop', writeKey: 'wk' }

// Braces matter: an arrow returning the spy hands vitest a function, which it
// takes for a teardown callback and calls after the test — against the real
// api, since restoreAllMocks has run by then.
beforeEach(() => {
  vi.spyOn(api, 'listProjects').mockResolvedValue([project])
})
afterEach(() => vi.restoreAllMocks())

describe('useProjects', () => {
  it('lists the team projects and reports when the count is trustworthy', async () => {
    const { result } = renderHook(() => useProjects(opts))
    expect(result.current.loaded).toBe(false)
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.projects).toEqual([project])
  })

  // Without a key there is nothing to list, and "no projects" must not be
  // mistaken for "this account has none" — that is what triggers auto-create.
  it('never claims to be loaded without a key', () => {
    const { result } = renderHook(() => useProjects({ ...opts, zidlKey: undefined }))
    expect(result.current.loaded).toBe(false)
    expect(api.listProjects).not.toHaveBeenCalled()
  })

  it('reports an empty account as loaded and empty', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([])
    const { result } = renderHook(() => useProjects(opts))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.projects).toEqual([])
  })

  // A blip is not an empty account. Staying unloaded is what keeps a failed
  // listing from being read as permission to create a project.
  it('stays unloaded when the listing fails', async () => {
    vi.mocked(api.listProjects).mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useProjects(opts))
    await waitFor(() => expect(result.current.projects).toEqual([]))
    expect(result.current.loaded).toBe(false)
  })
})
