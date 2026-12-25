import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

const fetchProjectChanges = vi.fn(async () => [])
vi.mock('@/utils/chatApi', () => ({
  fetchProjectChanges: (...a: unknown[]) => fetchProjectChanges(...(a as [])),
  putChatChange: vi.fn(async () => {}),
}))

import { remoteChatStore } from '@/utils/chatStore'
import { useProjectChanges } from '@/components/DevScribePanel/modules/Chat/hooks/useProjectChanges'

const base = { store: remoteChatStore({ apiBase: 'http://api.test', zidlKey: 'k', projectId: 'p1' }) }

describe('useProjectChanges', () => {
  beforeEach(() => fetchProjectChanges.mockClear())

  it("reads the project's changes", async () => {
    renderHook(() => useProjectChanges(base))
    await waitFor(() => expect(fetchProjectChanges).toHaveBeenCalledWith('http://api.test', 'k', 'p1'))
  })

  // Claude Code lists its changes from the bridge; the server's rows would be fetched for nothing.
  it('fetches nothing while disabled, refresh included', async () => {
    const { result } = renderHook(() => useProjectChanges({ ...base, enabled: false }))
    result.current.refresh()
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchProjectChanges).not.toHaveBeenCalled()
  })
})
