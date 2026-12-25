import { useCallback, useEffect, useState } from 'react'
import type { ChatChange } from '@common/chat'
import type { ChatStore } from '@/utils/chatStore'

/**
 * Every task's changed files in the project, so the chat can show them with no
 * task selected. `refresh` re-reads after a run; `update` saves one row.
 */
export function useProjectChanges({
  store,
  enabled = true,
}: {
  store: ChatStore | null
  /** Off on the Claude Code path, which lists its changes from the bridge. */
  enabled?: boolean
}) {
  const [changes, setChanges] = useState<ChatChange[]>([])
  const [reloads, setReloads] = useState(0)
  const source = enabled ? store : null

  useEffect(() => {
    if (!source) {
      setChanges([])
      return
    }
    let cancelled = false
    source
      .listChanges()
      .then((rows) => {
        if (!cancelled) setChanges(rows)
      })
      // Not fatal: the selected task's own changes still show from its thread.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [source, reloads])

  const update = useCallback(
    (change: ChatChange) => {
      setChanges((rows) => {
        const i = rows.findIndex((r) => r.id === change.id)
        if (i === -1) return [...rows, change]
        const next = rows.slice()
        next[i] = change
        return next
      })
      if (!source) return
      void source.saveChange(change).catch((e) =>
        console.error('[zidl] change save failed', e),
      )
    },
    [source],
  )

  return { changes, update, refresh: useCallback(() => setReloads((n) => n + 1), []) }
}
