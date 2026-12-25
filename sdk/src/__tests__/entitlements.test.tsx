import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { ALL_FEATURES } from '@common/features'
import { fetchEntitlements } from '../utils/entitlements'
import { useEntitlements } from '../hooks/useEntitlements'

afterEach(() => vi.restoreAllMocks())

describe('fetchEntitlements', () => {
  it('returns the server plan/features on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] }), { status: 200 }),
    )
    expect(await fetchEntitlements('http://api.test', 'zk_1')).toEqual({
      plan: 'builder',
      features: ['annotate', 'pin-bug', 'share'],
      keyStatus: 'valid',
    })
  })

  it('reports a key the server rejects as invalid', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 403 }))
    expect((await fetchEntitlements('http://api.test', 'zk_bad')).keyStatus).toBe('invalid')
  })

  it('falls back to every feature on failure or missing config', async () => {
    const fallback = { plan: 'local', features: ALL_FEATURES }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    // A dead server is not the key's fault: unreachable, not invalid.
    expect(await fetchEntitlements('http://api.test', 'zk_1')).toEqual({ ...fallback, keyStatus: 'unreachable' })
    fetchSpy.mockClear()
    // No key (local mode): no request at all.
    expect(await fetchEntitlements(undefined, undefined)).toEqual(fallback)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('useEntitlements', () => {
  it('starts unlocked then applies the server result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ plan: 'builder', features: ['annotate', 'pin-bug', 'share'] }), { status: 200 }),
    )
    const { result } = renderHook(() => useEntitlements({ apiBase: 'http://api.test', zidlKey: 'zk_1' }))
    expect(result.current.plan).toBe('local') // until the server answers
    await waitFor(() => expect(result.current.plan).toBe('builder'))
    expect(result.current.features).toContain('pin-bug')
  })
})
