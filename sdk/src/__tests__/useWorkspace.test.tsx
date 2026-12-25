import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useWorkspace } from '@/components/DevScribePanel/modules/Chat/hooks/useWorkspace'
import { __resetForTests, loadHandle, saveHandle } from '@/utils/workspaceStore'

// The real workspaceStore.saveHandle does a structured-clone Dexie put, which
// rejects the vi.fn() properties on the fake handles below with DataCloneError.
// A real FileSystemDirectoryHandle is cloneable (its methods live on the
// prototype), so this mock only stands in for this test's hand-built fakes.
vi.mock('@/utils/workspaceStore', () => {
  const store = new Map<string, unknown>()
  return {
    __resetForTests: async () => {
      store.clear()
    },
    saveHandle: async (projectId: string, handle: unknown) => {
      store.set(projectId, handle)
    },
    loadHandle: async (projectId: string) => {
      if (projectId === 'blocked') throw new DOMException('blocked', 'InvalidStateError')
      return store.get(projectId)
    },
  }
})

const handle = (name = 'shop', permission: PermissionState = 'granted') =>
  ({
    name,
    kind: 'directory',
    queryPermission: vi.fn(async () => permission),
    requestPermission: vi.fn(async () => 'granted' as PermissionState),
  }) as unknown as FileSystemDirectoryHandle

function fakeWindow(over: Partial<Window> = {}): Window {
  return { ...over } as Window
}

beforeEach(() => {
  sessionStorage.clear()
  return __resetForTests()
})

describe('useWorkspace', () => {
  it('reports unsupported where the browser has no folder picker', async () => {
    const { result } = renderHook(() => useWorkspace('p1', fakeWindow()))
    await waitFor(() => expect(result.current.status).toBe('unsupported'))
    expect(result.current.source).toBeNull()
  })

  it('reports none when nothing has been granted for this project', async () => {
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('none'))
  })

  it('reports none when browser storage is blocked', async () => {
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('blocked', win))
    await waitFor(() => expect(result.current.status).toBe('none'))
  })

  it('grants a folder, remembers it, and exposes it as a directory source', async () => {
    const picked = handle()
    const win = fakeWindow({ showDirectoryPicker: vi.fn(async () => picked) })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('none'))

    await act(async () => result.current.grant())
    expect(result.current.status).toBe('ready')
    expect(result.current.folderName).toBe('shop')
    expect(result.current.source).toEqual({ kind: 'directory', handle: picked })
    expect(await loadHandle('p1')).toBe(picked)
  })

  it('comes back needing permission, and reconnects on request', async () => {
    const stored = handle('shop', 'prompt')
    await saveHandle('p1', stored)
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('needs_permission'))

    await act(async () => result.current.reconnect())
    expect(stored.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(result.current.status).toBe('ready')
  })

  it('keeps quiet when the picker is dismissed', async () => {
    const win = fakeWindow({
      showDirectoryPicker: vi.fn(async () => {
        const e = new Error('The user aborted a request.')
        e.name = 'AbortError'
        throw e
      }),
    })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('none'))
    await act(async () => result.current.grant())
    expect(result.current.status).toBe('none')
    expect(result.current.error).toBeNull()
  })

  it('uses the e2e in-memory repo when the test hook is present', async () => {
    const win = fakeWindow({ __ZIDL_TEST_WORKSPACE__: { 'src/App.tsx': 'x' } })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.source).toEqual({ kind: 'memory', files: { 'src/App.tsx': 'x' } })
  })

  it('sets an error when reconnect fails, without throwing to the caller', async () => {
    const stored = handle('shop', 'prompt')
    stored.requestPermission = vi.fn(async () => {
      throw new Error('SecurityError')
    })
    await saveHandle('p1', stored)
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('needs_permission'))

    await act(async () => {
      await expect(result.current.reconnect()).resolves.toBeUndefined()
    })
    expect(result.current.error).not.toBeNull()
    expect(result.current.status).toBe('needs_permission')
  })

  it('leaves the real picker and store untouched when grant is called under the test hook', async () => {
    const picker = vi.fn(async () => handle())
    const win = fakeWindow({
      __ZIDL_TEST_WORKSPACE__: { 'src/App.tsx': 'x' },
      showDirectoryPicker: picker,
    })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('ready'))

    await act(async () => result.current.grant())
    expect(picker).not.toHaveBeenCalled()
    expect(await loadHandle('p1')).toBeUndefined()
  })

  it('never exposes a source before status is ready, for the test-hook mount', async () => {
    const renders: Array<{ status: string; source: unknown }> = []
    function useProbe() {
      const r = useWorkspace('p1', win)
      renders.push({ status: r.status, source: r.source })
      return r
    }
    const win = fakeWindow({ __ZIDL_TEST_WORKSPACE__: { 'src/App.tsx': 'x' } })
    const { result } = renderHook(() => useProbe())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    for (const r of renders) {
      if (r.status !== 'ready') expect(r.source).toBeNull()
    }
  })

  it('treats a stored handle with no queryPermission as needing permission, not ready', async () => {
    const stored = { name: 'shop', kind: 'directory' } as unknown as FileSystemDirectoryHandle
    await saveHandle('p1', stored)
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).not.toBe('none'))
    expect(result.current.status).toBe('needs_permission')
  })

  it('treats a handle with no requestPermission as granted on reconnect', async () => {
    const stored = {
      name: 'shop',
      kind: 'directory',
      queryPermission: vi.fn(async () => 'prompt' as PermissionState),
    } as unknown as FileSystemDirectoryHandle
    await saveHandle('p1', stored)
    const win = fakeWindow({ showDirectoryPicker: vi.fn() })
    const { result } = renderHook(() => useWorkspace('p1', win))
    await waitFor(() => expect(result.current.status).toBe('needs_permission'))

    await act(async () => result.current.reconnect())
    expect(result.current.status).toBe('ready')
  })

  // Two apps on one localhost port share storage, so the remembered folder may be the other app's.
  describe('confirming a remembered folder', () => {
    const win = () => fakeWindow({ showDirectoryPicker: vi.fn(async () => handle('blog')), sessionStorage })
    const open = (w = win()) => renderHook(() => useWorkspace('local', w, { confirmRemembered: true }))

    it('holds the folder back until someone says it is the right one', async () => {
      await saveHandle('local', handle())
      const { result } = open()
      await waitFor(() => expect(result.current.status).toBe('needs_confirmation'))
      expect(result.current.source).toBeNull()
      expect(result.current.folderName).toBe('shop')

      act(() => result.current.confirm())
      expect(result.current.status).toBe('ready')
      expect(result.current.source).toMatchObject({ kind: 'directory' })
    })

    it('asks once per browser session', async () => {
      await saveHandle('local', handle())
      const first = open()
      await waitFor(() => expect(first.result.current.status).toBe('needs_confirmation'))
      act(() => first.result.current.confirm())
      first.unmount()
      const again = open()
      await waitFor(() => expect(again.result.current.status).toBe('ready'))
      again.unmount()
      sessionStorage.clear()
      const later = open()
      await waitFor(() => expect(later.result.current.status).toBe('needs_confirmation'))
    })

    it('takes picking a folder as confirming it', async () => {
      const first = open()
      await waitFor(() => expect(first.result.current.status).toBe('none'))
      await act(async () => first.result.current.grant())
      expect(first.result.current.status).toBe('ready')
      first.unmount()
      const again = open()
      await waitFor(() => expect(again.result.current.status).toBe('ready'))
    })

    it('does not carry a yes over to a different folder', async () => {
      await saveHandle('local', handle())
      const first = open()
      await waitFor(() => expect(first.result.current.status).toBe('needs_confirmation'))
      act(() => first.result.current.confirm())
      first.unmount()
      await saveHandle('local', handle('blog'))
      const again = open()
      await waitFor(() => expect(again.result.current.status).toBe('needs_confirmation'))
    })

    it('asks again, without failing, when session storage is blocked', async () => {
      await saveHandle('local', handle())
      const w = win()
      Object.defineProperty(w, 'sessionStorage', { get: () => { throw new Error('blocked') } })
      const { result } = open(w)
      await waitFor(() => expect(result.current.status).toBe('needs_confirmation'))
      act(() => result.current.confirm())
      expect(result.current.status).toBe('ready')
    })
  })
})
