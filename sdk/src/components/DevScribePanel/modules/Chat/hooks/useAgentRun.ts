import { useCallback, useRef, useState } from 'react'
import type { CapturedImage } from '@/capture/global'
import { imagePartOf, type ChatImagePart } from '../chatImage'
import type { Pin, Task } from '@common/session'
import { newId } from '@common/id'
import { type ChatMessage, type ChatPart } from '@common/chat'
import type { AgentGlobal } from '@/agent/global'
import type { ProviderId } from '@/utils/aiSettings'
import { getRoute } from '@/utils/hostRoute'
import { machineId } from '@/utils/workspaceStore'
import type { ChatThread } from './useChatThread'
import type { WorkspaceSource } from './useWorkspace'
import { historyFromThread, toChatChange } from '../history'
import { describeRunError, type RunErrorView } from '../runErrors'

export interface RunStep {
  id: string
  summary: string
  state: 'running' | 'done' | 'error'
}

export interface AgentRunOptions {
  thread: ChatThread
  task: Task | null
  /** Where a message with no task goes: the project's current task-less chat. */
  threadId: string
  /** An element picked in the chat with no task behind it. */
  pin?: Pin | null
  provider: ProviderId
  model: string | null
  apiKey: string | null
  source: WorkspaceSource | null
  supportsImages: boolean
  /** Console errors reach the model only when this is on. */
  shareConsole: boolean
  authorId?: string
  authorName?: string
  loadAgent: () => Promise<AgentGlobal>
  /** Fetches a thread screenshot's bytes into the page's cache, if it can. */
  ensureImage?: (part: ChatImagePart, taskId: string) => Promise<void>
}

export function useAgentRun(opts: AgentRunOptions) {
  const [running, setRunning] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [steps, setSteps] = useState<RunStep[]>([])
  const [error, setError] = useState<RunErrorView | null>(null)
  const abort = useRef<AbortController | null>(null)

  const stop = useCallback(() => abort.current?.abort(), [])
  const clearError = useCallback(() => setError(null), [])

  const send = useCallback(
    // `taskOverride` is for a task minted from a pin on this very message: the
    // caller creates it and passes it straight through, rather than waiting a
    // render for `opts.task` to catch up (it would otherwise see the task this
    // hook was still constructed with — null — and silently no-op below).
    async (text: string, taskOverride?: Task | null, image?: CapturedImage | null, context?: string) => {
      const task = taskOverride ?? opts.task ?? null
      // No task is a conversation about the page rather than about a bug; the
      // thread it saves to is the project's, not a task's.
      const threadId = task?.id ?? opts.threadId
      if (!opts.model || !opts.apiKey || running) return

      setError(null)
      setRunning(true)
      setSteps([])
      setStreamingText('')

      const shot = image ? imagePartOf(image) : null
      // Only this thread's rows: right after New chat the old thread is still held until the fetch lands.
      const own = opts.thread.messages.filter((m) => m.taskId === threadId)
      // Context like a network log goes to the model, not into the saved thread.
      const modelText = context ? `${context}\n\n${text}` : text
      // The thread's latest screenshot goes to the model with the history; after
      // a reload its bytes are on the server, not in this page.
      if (!shot && opts.ensureImage) {
        const latest = own
          .flatMap((m) => m.parts)
          .filter((p): p is ChatImagePart => p.type === 'image')
          .pop()
        if (latest) await opts.ensureImage(latest, threadId).catch(() => {})
      }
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
      let answerText = ''
      const controller = new AbortController()
      abort.current = controller

      const saveAnswer = (incomplete: boolean) => {
        const body: ChatPart[] = answerText ? [...parts, { type: 'text', text: answerText }] : parts
        if (!body.length) return
        opts.thread.upsertMessage({
          id: answerId,
          taskId: threadId,
          role: 'assistant',
          createdAt: Date.now(),
          provider: opts.provider,
          model: opts.model ?? undefined,
          parts: body,
          ...(incomplete ? { incomplete: true } : {}),
        })
      }

      try {
        const agent = await opts.loadAgent()
        const workspace = opts.source
          ? agent.createWorkspace(
              opts.source.kind === 'memory'
                ? agent.memoryBackend(opts.source.files)
                : agent.directoryBackend(opts.source.handle),
            )
          : null
        const mine = await machineId()

        const result = await agent.runAgent({
          provider: agent.createProvider(opts.provider, opts.apiKey),
          model: opts.model,
          system: agent.systemPrompt({ hasWorkspace: Boolean(workspace), shareConsole: opts.shareConsole }),
          history: [
            ...historyFromThread(own, { keepLatestImage: !image }),
            shot
              ? { role: 'user', text: modelText, image: { mediaType: shot.bytes.mediaType, dataBase64: shot.bytes.data } }
              : { role: 'user', text: modelText },
          ],
          tools: agent.toolSpecs,
          signal: controller.signal,
          runTool: (call) =>
            agent.runTool(call, {
              workspace,
              taskId: threadId,
              taskContext: () =>
                agent.buildTaskContext(
                  { task: task ?? undefined, pin: task ? task.pin : (opts.pin ?? undefined), route: task?.route ?? getRoute(window), currentRoute: getRoute(window) },
                  document,
                  opts.shareConsole ? agent.recentConsoleErrors() : undefined,
                ),
              onChange: (summary) => opts.thread.upsertChange(toChatChange(threadId, summary, mine)),
            }),
          onEvent: (event) => {
            if (event.type === 'text') {
              answerText += event.delta
              setStreamingText(answerText)
            } else if (event.type === 'tool_started') {
              setSteps((s) => [...s, { id: event.call.id, summary: event.call.name, state: 'running' }])
            } else if (event.type === 'tool_finished') {
              parts.push({ type: 'tool', name: event.call.name, summary: event.outcome.summary, isError: event.outcome.isError })
              setSteps((s) =>
                s.map((step) =>
                  step.id === event.call.id
                    ? { ...step, summary: event.outcome.summary, state: event.outcome.isError ? 'error' : 'done' }
                    : step,
                ),
              )
            }
          },
        })

        saveAnswer(result.stop === 'aborted')
        if (result.stop === 'max_steps') setError(describeRunError({ name: 'MaxSteps' }, opts.provider))
      } catch (e) {
        saveAnswer(true)
        setError(describeRunError(e, opts.provider))
      } finally {
        abort.current = null
        setStreamingText('')
        // Live progress; once a turn ends the same tool calls live in the
        // saved message's parts, so a lingering step would render twice.
        setSteps([])
        setRunning(false)
      }
    },
    [opts, running],
  )

  return { running, streamingText, steps, error, send, stop, clearError }
}
