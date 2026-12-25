import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatChange, ChatMessage } from '@common/chat'
import type { ChatStore } from '@/utils/chatStore'
import { cachedImage } from '../chatImage'

const RETRY_MS = 5000

export type ChatThreadStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface ChatThread {
  messages: ChatMessage[]
  changes: ChatChange[]
  status: ChatThreadStatus
  /** Ids of rows the server has not accepted yet. */
  unsaved: string[]
  upsertMessage(message: ChatMessage): void
  upsertChange(change: ChatChange): void
  reload(): void
}

/**
 * Server history, plus any local row the response could not have seen. A fetch
 * sent before a message was written answers for a moment already past, so it
 * must not speak for rows written since — whether their PUT is still in the
 * air or has already landed behind the response.
 */
function mergeNewer<T extends { id: string }>(fetched: T[], local: T[], newer: Set<string>): T[] {
  const known = new Set(fetched.map((r) => r.id))
  return [...fetched, ...local.filter((r) => newer.has(r.id) && !known.has(r.id))]
}

/**
 * Saves a message, its screenshots first: a message naming an image the server
 * does not hold yet would show a broken thumbnail to everyone else.
 */
async function saveWithImages(store: ChatStore, message: ChatMessage) {
  for (const part of message.parts) {
    if (part.type !== 'image') continue
    const bytes = cachedImage(part.imageId)
    if (bytes) await store.saveImage(message.taskId, part.imageId, bytes)
  }
  await store.saveMessage(message)
}

const replace = <T extends { id: string }>(rows: T[], row: T): T[] => {
  const i = rows.findIndex((r) => r.id === row.id)
  if (i === -1) return [...rows, row]
  const next = [...rows]
  next[i] = row
  return next
}

export function useChatThread({
  store,
  threadId,
}: {
  /** Null while there is nowhere to keep the chat yet. Must be a stable reference. */
  store: ChatStore | null
  threadId: string
}): ChatThread {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [changes, setChanges] = useState<ChatChange[]>([])
  const [status, setStatus] = useState<ChatThreadStatus>('idle')
  const [unsaved, setUnsaved] = useState<string[]>([])
  const [reloads, setReloads] = useState(0)
  // Saves that failed, kept by row id so a retry sends the latest version.
  const pending = useRef(new Map<string, () => Promise<void>>())
  // Ids written since the in-flight fetch was sent. Its response was computed
  // before they existed, so it cannot be allowed to erase them.
  const sinceFetch = useRef(new Set<string>())
  // Rows written while there was nowhere to save them. Kept until a project
  // turns up, which is the common path for the first message in a new account.
  const unsent = useRef<ChatMessage[]>([])
  const projectId = store?.projectId ?? null
  const ready = Boolean(store && threadId)

  // Retries are bound to whichever thread queued them; carrying a failed save
  // across a switch would attach "Not saved yet" to the wrong conversation
  // forever (the retry itself still targets the right task/row, so nothing
  // is corrupted — the banner was just left behind on the one you switched
  // away from). Keyed on identity, not `ready`, so this also fires switching
  // between two tasks that are both already ready.
  useEffect(() => {
    pending.current.clear()
    setUnsaved([])
  }, [projectId, threadId])

  // Rows waiting for a home survive a project ARRIVING — that is the whole
  // point of holding them — but not a move to another thread or project.
  const previousProject = useRef(projectId)
  useEffect(() => {
    const movedOn = previousProject.current !== null && previousProject.current !== projectId
    previousProject.current = projectId
    if (movedOn) unsent.current = []
  }, [projectId])
  useEffect(() => {
    unsent.current = []
  }, [threadId])

  useEffect(() => {
    if (!store || !threadId) {
      setStatus('idle')
      setMessages([])
      setChanges([])
      return
    }
    let cancelled = false
    setStatus('loading')
    sinceFetch.current = new Set()
    store
      .readThread(threadId)
      .then((thread) => {
        if (cancelled) return
        const newer = sinceFetch.current
        setMessages((local) => mergeNewer(thread.messages, local, newer))
        setChanges((local) => mergeNewer(thread.changes, local, newer))
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [store, threadId, reloads])

  const save = useCallback((id: string, send: () => Promise<void>) => {
    // Own the ledger entry before sending, so a superseded attempt that
    // settles late can tell it is no longer the current owner and no-op.
    pending.current.set(id, send)
    void send()
      .then(() => {
        if (pending.current.get(id) !== send) return
        pending.current.delete(id)
        setUnsaved((u) => u.filter((x) => x !== id))
      })
      .catch(() => {
        if (pending.current.get(id) !== send) return
        setUnsaved((u) => (u.includes(id) ? u : [...u, id]))
      })
  }, [])

  // One timer drains everything that failed; nothing is lost while the tab lives.
  useEffect(() => {
    if (!unsaved.length) return
    const timer = setTimeout(() => {
      for (const [id, send] of [...pending.current.entries()]) save(id, send)
    }, RETRY_MS)
    return () => clearTimeout(timer)
  }, [unsaved, save])

  // A message written before a project existed has somewhere to go now.
  useEffect(() => {
    if (!store || !ready || !unsent.current.length) return
    const rows = unsent.current
    unsent.current = []
    for (const message of rows) {
      save(message.id, () => saveWithImages(store, message))
    }
  }, [ready, store, save])

  const upsertMessage = useCallback(
    (message: ChatMessage) => {
      sinceFetch.current.add(message.id)
      setMessages((rows) => replace(rows, message))
      if (!store || !ready) {
        unsent.current = replace(unsent.current, message)
        return
      }
      save(message.id, () => saveWithImages(store, message))
    },
    [ready, store, save],
  )

  const upsertChange = useCallback(
    (change: ChatChange) => {
      sinceFetch.current.add(change.id)
      setChanges((rows) => replace(rows, change))
      if (!store || !ready) return
      save(change.id, () => store.saveChange(change))
    },
    [ready, store, save],
  )

  return {
    messages,
    changes,
    status,
    unsaved,
    upsertMessage,
    upsertChange,
    reload: useCallback(() => setReloads((n) => n + 1), []),
  }
}
