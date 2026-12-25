import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChangedFilesCard from '@/components/DevScribePanel/modules/Chat/ChangedFilesCard'
import type { ChatChange } from '@common/chat'
import type { AgentGlobal } from '@/agent/global'

const change: ChatChange = {
  id: 'chg_1',
  taskId: 't1',
  path: 'src/App.tsx',
  diff: '--- a/src/App.tsx\n+++ b/src/App.tsx\n@@ -1,1 +1,1 @@\n-old\n+new\n',
  added: 1,
  removed: 1,
  status: 'applied',
  machineId: 'mine',
  updatedAt: 1,
}

function agent(over: Partial<AgentGlobal> = {}): AgentGlobal {
  return {
    createWorkspace: vi.fn(() => ({}) as never),
    memoryBackend: vi.fn(() => ({}) as never),
    directoryBackend: vi.fn(() => ({}) as never),
    revertFile: vi.fn(async () => ({ status: 'reverted' as const })),
    currentChange: vi.fn(async () => null),
    ...over,
  } as unknown as AgentGlobal
}

function mount(
  over: {
    changes?: ChatChange[]
    machineId?: string
    agent?: AgentGlobal
    onChangeUpdated?: () => void
    currentTaskId?: string | null
  } = {},
) {
  const onChangeUpdated = over.onChangeUpdated ?? vi.fn()
  const onViewDiff = vi.fn()
  const a = over.agent ?? agent()
  render(
    <ChangedFilesCard
      changes={over.changes ?? [change]}
      currentTaskId={over.currentTaskId === undefined ? 't1' : over.currentTaskId}
      taskLabel={(id) => ({ t1: 'Fix checkout', t2: 'Header spacing' })[id]}
      machineId={over.machineId ?? 'mine'}
      source={{ kind: 'memory', files: {} }}
      folderName="shop"
      loadAgent={async () => a}
      onChangeUpdated={onChangeUpdated}
      onViewDiff={onViewDiff}
    />,
  )
  return { onChangeUpdated, onViewDiff, agent: a }
}

beforeEach(() => localStorage.clear())

describe('ChangedFilesCard', () => {
  it('lists each file with its counts', () => {
    mount()
    expect(screen.getByText('src/App.tsx')).toBeInTheDocument()
    expect(screen.getByText('+1 -1')).toBeInTheDocument()
  })

  // The diff opens beside the panel now, so the card hands it up rather than
  // unfolding a block inside a conversation.
  it('hands the stored diff up for the drawer', async () => {
    const { onViewDiff } = mount()
    await userEvent.click(screen.getByRole('button', { name: 'View diff src/App.tsx' }))
    expect(onViewDiff).toHaveBeenCalledWith({
      path: 'src/App.tsx',
      diff: expect.stringContaining('+new'),
    })
    expect(screen.queryByText(/\+new/)).toBeNull()
  })

  it('reverts a file and reports the new status', async () => {
    const { onChangeUpdated, agent: a } = mount()
    await userEvent.click(screen.getByRole('button', { name: 'Revert src/App.tsx' }))
    await waitFor(() => expect(a.revertFile).toHaveBeenCalled())
    expect(onChangeUpdated).toHaveBeenCalledWith(expect.objectContaining({ id: 'chg_1', status: 'reverted' }))
  })

  it('asks before overwriting a file edited since the agent wrote it', async () => {
    // Mirrors the real revertFile: force skips the conflict check entirely,
    // so only the unforced call can come back as a conflict.
    const revertFile = vi.fn(async (_ws: unknown, _taskId: string, _path: string, opts?: { force?: boolean }) =>
      opts?.force ? { status: 'reverted' as const } : { status: 'conflict' as const, current: 'edited by hand' },
    )
    const a = agent({ revertFile })
    const { onChangeUpdated } = mount({ agent: a })
    await userEvent.click(screen.getByRole('button', { name: 'Revert src/App.tsx' }))
    expect(await screen.findByText(/changed since Zidl edited it/i)).toBeInTheDocument()
    expect(onChangeUpdated).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Revert anyway' }))
    await waitFor(() => expect(onChangeUpdated).toHaveBeenCalled())
    expect(a.revertFile).toHaveBeenLastCalledWith(expect.anything(), 't1', 'src/App.tsx', { force: true })
  })

  // directoryBackend deliberately rethrows a revoked-permission failure;
  // with no catch that became an unhandled rejection (fed to the model as a
  // console error) and left the button un-busy with no explanation.
  it("surfaces a revert failure instead of throwing an unhandled rejection", async () => {
    const revertFile = vi.fn(async () => {
      throw new Error('NotAllowedError: permission revoked')
    })
    const { onChangeUpdated } = mount({ agent: agent({ revertFile }) })

    await userEvent.click(screen.getByRole('button', { name: 'Revert src/App.tsx' }))

    expect(await screen.findByText(/couldn't revert/i)).toBeInTheDocument()
    // Its own copy, never the thrown error's message.
    expect(screen.queryByText(/permission revoked/i)).not.toBeInTheDocument()
    expect(onChangeUpdated).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Revert src/App.tsx' })).not.toHaveAttribute('aria-busy', 'true'))
  })

  it('disables revert for a change made in another browser', () => {
    mount({ changes: [{ ...change, machineId: 'someone else' }] })
    expect(screen.getByRole('button', { name: 'Revert src/App.tsx' })).toBeDisabled()
    expect(screen.getByText(/made on another machine/i)).toBeInTheDocument()
  })

  it('drops a reverted file from the list, and the card with its last file', () => {
    const other = { ...change, id: 'chg_2', path: 'src/Other.tsx' }
    mount({ changes: [{ ...change, status: 'reverted' }, other] })
    expect(screen.queryByText('src/App.tsx')).not.toBeInTheDocument()
    expect(screen.getByText('src/Other.tsx')).toBeInTheDocument()
    cleanup()
    mount({ changes: [{ ...change, status: 'reverted' }] })
    expect(screen.queryByTestId('zidl-changed-files')).not.toBeInTheDocument()
  })

  it('lists changes from other tasks, labelled, and reverts them against their own task', async () => {
    const other = { ...change, id: 'chg_2', taskId: 't2', path: 'src/Header.tsx' }
    const { agent: a, onChangeUpdated } = mount({ changes: [change, other] })
    expect(screen.getByText('· Header spacing')).toBeInTheDocument()
    expect(screen.queryByText('· Fix checkout')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Revert src/Header.tsx' }))
    await waitFor(() => expect(a.revertFile).toHaveBeenCalledWith(expect.anything(), 't2', 'src/Header.tsx', {}))
    expect(onChangeUpdated).toHaveBeenCalledWith(expect.objectContaining({ id: 'chg_2', taskId: 't2', status: 'reverted' }))
  })

  it('shows every task\'s changes when nothing is selected', () => {
    mount({ changes: [change, { ...change, id: 'chg_2', taskId: 't2', path: 'src/Header.tsx' }], currentTaskId: null })
    expect(screen.getByText('· Fix checkout')).toBeInTheDocument()
    expect(screen.getByText('· Header spacing')).toBeInTheDocument()
  })
})
