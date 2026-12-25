import { useCallback, useEffect, useState } from 'react'
import { loadHandle, saveHandle } from '@/utils/workspaceStore'

export type WorkspaceStatus = 'unsupported' | 'none' | 'needs_permission' | 'needs_confirmation' | 'ready'

export type WorkspaceSource =
  | { kind: 'memory'; files: Record<string, string> }
  | { kind: 'directory'; handle: FileSystemDirectoryHandle }

const CONFIRMED_KEY = 'zidl.folderConfirmed'

function isConfirmed(win: Window, folder: string): boolean {
  try {
    return win.sessionStorage.getItem(CONFIRMED_KEY) === folder
  } catch {
    return false // storage blocked: ask again
  }
}

function rememberConfirmed(win: Window, folder: string): void {
  try {
    win.sessionStorage.setItem(CONFIRMED_KEY, folder)
  } catch {
    // Storage blocked: the answer lasts until the page reloads.
  }
}

/**
 * The repo folder this project may edit. The grant is remembered per project,
 * but the browser re-asks after a visit, and only a click may request it.
 *
 * `confirmRemembered` is for local mode, where every app on one localhost port
 * shares a project: a remembered folder may be another app's.
 */
export function useWorkspace(
  projectId: string | null,
  win: Window = window,
  { confirmRemembered = false }: { confirmRemembered?: boolean } = {},
) {
  const testFiles = win.__ZIDL_TEST_WORKSPACE__
  const [handle, setHandle] = useState<FileSystemDirectoryHandle | null>(null)
  const [status, setStatus] = useState<WorkspaceStatus>('none')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const settle = (next: WorkspaceStatus, h: FileSystemDirectoryHandle | null = null) => {
      if (cancelled) return
      setStatus(next)
      setHandle(h)
    }

    if (testFiles) {
      settle('ready')
      return
    }
    if (typeof win.showDirectoryPicker !== 'function') {
      settle('unsupported')
      return
    }
    if (!projectId) {
      settle('none')
      return
    }

    void (async () => {
      const stored = (await loadHandle(projectId)) as FileSystemDirectoryHandle | undefined
      if (!stored) return settle('none')
      const permission = (await stored.queryPermission?.({ mode: 'readwrite' })) ?? 'needs_permission'
      if (permission !== 'granted') return settle('needs_permission', stored)
      settle(confirmRemembered && !isConfirmed(win, stored.name) ? 'needs_confirmation' : 'ready', stored)
    })().catch(() => settle('none'))

    return () => {
      cancelled = true
    }
  }, [projectId, testFiles, win, confirmRemembered])

  const confirm = useCallback(() => {
    if (!handle) return
    rememberConfirmed(win, handle.name)
    setStatus('ready')
  }, [handle, win])

  const grant = useCallback(async () => {
    // The e2e in-memory repo already stands in for a workspace; never touch
    // the real picker or store while it's active.
    if (testFiles) return
    if (!projectId || typeof win.showDirectoryPicker !== 'function') return
    setError(null)
    try {
      const picked = await win.showDirectoryPicker({ mode: 'readwrite', id: 'zidl-repo' })
      await saveHandle(projectId, picked)
      rememberConfirmed(win, picked.name)
      setHandle(picked)
      setStatus('ready')
    } catch (e) {
      // Dismissing the picker is an answer, not a failure.
      if ((e as Error).name !== 'AbortError') setError('Could not open that folder')
    }
  }, [projectId, testFiles, win])

  const reconnect = useCallback(async () => {
    if (testFiles) return
    if (!handle) return
    setError(null)
    try {
      const permission = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'granted'
      if (permission === 'granted') {
        // The browser's own prompt named the folder.
        rememberConfirmed(win, handle.name)
        setStatus('ready')
      } else setError('Zidl needs permission to edit that folder')
    } catch {
      setError('Zidl needs permission to edit that folder')
    }
  }, [handle, testFiles, win])

  const source: WorkspaceSource | null =
    status !== 'ready'
      ? null
      : testFiles
        ? { kind: 'memory', files: testFiles }
        : handle
          ? { kind: 'directory', handle }
          : null

  return {
    status,
    folderName: testFiles ? 'test repo' : (handle?.name ?? null),
    source,
    error,
    grant,
    reconnect,
    confirm,
  }
}
