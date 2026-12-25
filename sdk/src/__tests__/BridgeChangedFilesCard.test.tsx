import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import BridgeChangedFilesCard from '@/components/DevScribePanel/modules/Chat/BridgeChangedFilesCard'
import { writeBridgeToken } from '@/utils/bridge'

const changes = (paths: string[]) =>
  new Response(JSON.stringify({ files: paths.map((p) => ({ path: p, added: 1, removed: 0, diff: 'd' })) }), {
    status: 200,
  })

beforeEach(() => {
  localStorage.clear()
  writeBridgeToken('tok')
})
afterEach(() => vi.unstubAllGlobals())

function mount(running: boolean) {
  return render(<BridgeChangedFilesCard taskId="t1" running={running} onViewDiff={vi.fn()} />)
}

describe('BridgeChangedFilesCard', () => {
  // The reported bug: Claude edited the tree and the list stayed as it was,
  // because nothing told the card a run had finished.
  it('refetches when a run finishes', async () => {
    const fetchMock = vi.fn(async () => changes(['src/App.tsx']))
    vi.stubGlobal('fetch', fetchMock)

    const { rerender } = mount(true)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    rerender(<BridgeChangedFilesCard taskId="t1" running={false} onViewDiff={vi.fn()} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  // Only the falling edge. Refetching on any change would fire on run start
  // too, and a test asserting merely "called again" would pass for that.
  it('does not refetch when a run starts', async () => {
    const fetchMock = vi.fn(async () => changes([]))
    vi.stubGlobal('fetch', fetchMock)

    const { rerender } = mount(false)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    rerender(<BridgeChangedFilesCard taskId="t1" running onViewDiff={vi.fn()} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still refetches on a task switch', async () => {
    const fetchMock = vi.fn(async () => changes(['a.tsx']))
    vi.stubGlobal('fetch', fetchMock)

    const { rerender } = mount(false)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    rerender(<BridgeChangedFilesCard taskId="t2" running={false} onViewDiff={vi.fn()} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  it('shows what the bridge reports', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => changes(['src/Cart.tsx'])))
    const { findByText } = mount(false)
    expect(await findByText('src/Cart.tsx')).toBeInTheDocument()
  })
})
