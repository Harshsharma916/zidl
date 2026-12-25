import { useCallback, useEffect, useRef, useState } from 'react'
import type { CapturedImage } from '@/capture/global'
import { imagePartOf } from '../chatImage'
import type { Pin, Task } from '@common/session'
import { newId } from '@common/id'
import { type ChatMessage, type ChatPart } from '@common/chat'
import { readBridgeToken, streamBridgeRun } from '@/utils/bridge'
import { readObservedRepo } from '@/utils/aiSettings'
import { clearSession, readSession, shouldResume, writeSession } from '@/utils/bridgeSession'
import type { ChatThread } from './useChatThread'
import { describeBridgeError, type RunErrorView } from '../runErrors'
import { composeBridgePrompt, selectedElementLines } from '../bridgePrompt'
import { describeToolCall } from '../toolSummary'
import { ensureConsoleErrors, recentConsoleErrors } from '@/utils/consoleErrors'
import { getRoute } from '@/utils/hostRoute'
import type { RunStep } from './useAgentRun'

/** Claude's own words when --resume names a session it cannot find. */
const SESSION_GONE = /no conversation found with session id/i

export interface BridgeRunOptions {
  thread: ChatThread
  task: Task | null
  /** Where a message with no task goes: the project's current task-less chat. */
  threadId: string
  /** An element picked in the chat with no task behind it. */
  pin?: Pin | null
  authorId?: string
  authorName?: string
  /** Console errors reach the prompt only when this is on. */
  shareConsole: boolean
}

/**
 * Parallel to useAgentRun, for the Claude Code bridge path. Claude Code runs
 * its own agent loop on the other end of the socket (the bridge launches it
 * as `claude -p --output-format stream-json --verbose`, no partial-message
 * streaming) — this hook only relays its per-turn events onto the shapes
 * ThreadView/Composer already render:
 *
 *  - `assistant` message content: a `text` block appends to streamingText, a
 *    `tool_use` block opens a running step
 *  - `user` message content: a `tool_result` block finishes the matching
 *    step (by tool_use_id) and becomes a saved tool part
 *  - `system`/`result` carry the session_id, persisted per repo and task so
 *    the next send resumes the same Claude Code session (`--resume`) even
 *    across a reload; `result` also carries the usage that says how much
 *    context a resume would replay (see @/utils/bridgeSession)
 *  - `zidl_done` -> the bridge closing the SSE stream once the child process
 *    exits; a nonzero code is an error
 *
 * The exposed surface — { running, streamingText, steps, error, send, stop } —
 * is identical to useAgentRun's, so ChatPanel can swap between the two.
 */
export function useBridgeRun(opts: BridgeRunOptions) {
  const [running, setRunning] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [steps, setSteps] = useState<RunStep[]>([])
  const [error, setError] = useState<RunErrorView | null>(null)
  const abort = useRef<AbortController | null>(null)

  // Start collecting while the panel is open, so a prompt can carry the errors
  // the tester just saw. Idempotent, and never at page load — see the module.
  useEffect(() => {
    ensureConsoleErrors()
  }, [])

  const stop = useCallback(() => abort.current?.abort(), [])
  const clearError = useCallback(() => setError(null), [])

  const send = useCallback(
    async (text: string, taskOverride?: Task | null, image?: CapturedImage | null, context?: string) => {
      const task = taskOverride ?? opts.task ?? null
      // No task is a conversation about the page rather than about a bug; the
      // thread — and the Claude Code session keyed beside it — is the project's.
      const threadId = task?.id ?? opts.threadId
      if (running) return

      const token = readBridgeToken()
      if (!token) {
        setError(describeBridgeError(new Error('no bridge token')))
        return
      }

      // Keyed by repo as well as task: a session id names a transcript under
      // one working directory and means nothing under another. With no repo
      // known yet, start fresh — one preamble costs less than a run that fails
      // because the id belonged somewhere else.
      const repo = readObservedRepo()
      const stored = repo ? readSession(repo, threadId) : null
      const resume = shouldResume(stored, Date.now()) ? stored?.id : undefined
      // Only a new conversation needs telling what it is about; a resumed one
      // already holds it. A retired or compacted session starts fresh, so the
      // header comes back exactly when it is needed again.
      // history is read BEFORE the question below is added to the thread, so a
      // send can never quote itself back. Moving upsertMessage above this line
      // would silently double every prompt.
      // The route can change between messages, so a resumed session still hears it.
      // A pick can be newer than the session, so a resumed one hears it too.
      const pin = task ? null : opts.pin
      // Context like a network log goes to Claude Code, not into the saved thread.
      const modelText = context ? `${context}\n\n${text}` : text
      const prompt = resume
        ? [`Tester is now on route: ${getRoute(window)}`, ...selectedElementLines(pin, document), '', modelText].join('\n')
        : composeBridgePrompt(task, modelText, {
            pin,
            doc: document,
            currentRoute: getRoute(window),
            consoleErrors: opts.shareConsole ? recentConsoleErrors() : undefined,
            // Only this thread's rows: right after New chat the old thread is still held until the fetch lands.
            history: opts.thread.messages.filter((m) => m.taskId === threadId),
          })

      setError(null)
      setRunning(true)
      setSteps([])
      setStreamingText('')

      const shot = image ? imagePartOf(image) : null
      const question: ChatMessage = {
        id: newId(),
        taskId: threadId,
        role: 'user',
        createdAt: Date.now(),
        authorId: opts.authorId,
        authorName: opts.authorName,
        parts: shot ? [shot.part, { type: 'text', text }] : [{ type: 'text', text }],
      }
      opts.thread.upsertMessage(question)

      const answerId = newId()
      const parts: ChatPart[] = []
      const toolCalls = new Map<string, { name: string; summary: string }>()
      let answerText = ''
      const controller = new AbortController()
      abort.current = controller

      const saveAnswer = (incomplete: boolean) => {
        // parts already holds the text in the order it arrived.
        const body: ChatPart[] = parts
        if (!body.length) return
        opts.thread.upsertMessage({
          id: answerId,
          taskId: threadId,
          role: 'assistant',
          createdAt: Date.now(),
          provider: 'claude-code',
          parts: body,
          ...(incomplete ? { incomplete: true } : {}),
        })
      }

      let exitCode: number | null = null
      let exitReason: string | undefined
      // Claude reports its session id before it does any work, so a run that
      // dies leaves an id no conversation was ever written for. Holding it made
      // every later send resume a session that never existed — a dead end that
      // outlived the failure that made it. Only a run that got somewhere gets
      // to set the id we resume from.
      let seenSessionId: string | undefined
      // What the next resume would have to replay. Seeded from the stored
      // record so a turn that reports no usage does not look like a reset.
      let contextTokens = stored?.contextTokens ?? 0

      try {
        const params = {
          prompt,
          sessionId: resume,
          ...(shot ? { images: [shot.bytes] } : {}),
        }
        for await (const event of streamBridgeRun(token, params, controller.signal)) {
          if (typeof event.session_id === 'string') seenSessionId = event.session_id

          if (event.type === 'assistant') {
            const message = event.message as Record<string, unknown> | undefined
            const content = Array.isArray(message?.content) ? (message!.content as unknown[]) : []
            for (const block of content) {
              if (!block || typeof block !== 'object') continue
              const b = block as Record<string, unknown>
              if (b.type === 'text' && typeof b.text === 'string') {
                // Recorded where it happened. Appending all the text at the end
                // put a reply above tool calls that ran before it.
                parts.push({ type: 'text', text: b.text })
                answerText += (answerText ? '\n' : '') + b.text
                setStreamingText(answerText)
              } else if (b.type === 'tool_use' && typeof b.id === 'string') {
                const id = b.id
                const name = typeof b.name === 'string' ? b.name : 'tool'
                const summary = describeToolCall(name, b.input)
                toolCalls.set(id, { name, summary })
                setSteps((s) => [...s, { id, summary, state: 'running' }])
              }
            }
          } else if (event.type === 'user') {
            const message = event.message as Record<string, unknown> | undefined
            const content = Array.isArray(message?.content) ? (message!.content as unknown[]) : []
            for (const block of content) {
              if (!block || typeof block !== 'object') continue
              const b = block as Record<string, unknown>
              if (b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue
              const id = b.tool_use_id
              const isError = b.is_error === true
              const call = toolCalls.get(id)
              const name = call?.name ?? 'tool'
              parts.push({ type: 'tool', name, summary: call?.summary ?? name, isError })
              setSteps((s) => s.map((step) => (step.id === id ? { ...step, state: isError ? 'error' : 'done' } : step)))
            }
          } else if (event.type === 'result') {
            // Everything this turn put in front of the model: read from cache
            // plus freshly written. That is what a resume would replay.
            const usage = event.usage as Record<string, unknown> | undefined
            const cached = usage?.cache_read_input_tokens
            const written = usage?.cache_creation_input_tokens
            if (typeof cached === 'number' || typeof written === 'number') {
              contextTokens = (typeof cached === 'number' ? cached : 0) + (typeof written === 'number' ? written : 0)
            }
          } else if (event.type === 'zidl_done') {
            exitCode = typeof event.code === 'number' ? event.code : 0
            if (typeof event.reason === 'string') exitReason = event.reason
          }
        }

        if (exitCode !== null && exitCode !== 0) {
          // Whatever this run minted is not worth keeping; and if Claude says
          // the one we sent is gone, stop sending it.
          if (SESSION_GONE.test(exitReason ?? '') && repo) clearSession(repo, threadId)
          saveAnswer(true)
          setError(
            describeBridgeError(
              Object.assign(new Error(`claude code exited with code ${exitCode}`), { exitCode, reason: exitReason }),
            ),
          )
        } else {
          if (seenSessionId && repo) {
            writeSession(repo, threadId, { id: seenSessionId, updatedAt: Date.now(), contextTokens })
          }
          saveAnswer(false)
        }
      } catch (e) {
        // Stop() aborting the fetch is the reader's own choice, not a failure
        // to explain — same treatment useAgentRun gives an aborted turn. A
        // stopped run has usually written itself out, so its id is kept; if it
        // had not, the SESSION_GONE rule above clears it on the next send.
        if (seenSessionId && repo) {
          writeSession(repo, threadId, { id: seenSessionId, updatedAt: Date.now(), contextTokens })
        }
        saveAnswer(true)
        if ((e as { name?: string }).name !== 'AbortError') setError(describeBridgeError(e))
      } finally {
        abort.current = null
        setStreamingText('')
        setSteps([])
        setRunning(false)
      }
    },
    [opts, running],
  )

  return { running, streamingText, steps, error, send, stop, clearError }
}
