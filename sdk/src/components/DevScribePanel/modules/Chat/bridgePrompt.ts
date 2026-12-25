import type { Pin, Task } from '@common/session'
import type { ChatMessage } from '@common/chat'
import { MAX_ELEMENT_HTML } from '@/agent/context'

/** How much of the earlier conversation a fresh session is re-seeded with. */
export const MAX_TRANSCRIPT = 6000

/** What the pinned element looks like right now, or nothing if it has gone. */
function elementHtml(pin: Pin | undefined, doc: Document | undefined): string | undefined {
  const path = pin?.cssPath
  if (!path || !doc) return undefined
  try {
    return doc.querySelector(path)?.outerHTML.slice(0, MAX_ELEMENT_HTML)
  } catch {
    // An old pin can hold a selector this DOM no longer parses.
    return undefined
  }
}

/**
 * The thread so far, for a session that cannot be resumed.
 *
 * Claude Code retires a session once replaying it costs more than starting
 * over (see @/utils/bridgeSession), and without this the conversation died
 * with it. Tool calls come back as a bare count, not their summaries, for the
 * same reason historyFromThread reduces them (see ./history): the model should
 * re-read files rather than trust a stale account of them.
 */
export function transcriptDigest(messages: ChatMessage[]): string {
  const rows: string[] = []
  for (const message of messages) {
    const text = message.parts
      .filter((p) => p.type === 'text')
      .map((p) => (p as { text: string }).text)
      .join('\n')
      .trim()
    const calls = message.parts.filter((p) => p.type === 'tool').length
    const note = calls ? `(${calls} tool call${calls > 1 ? 's' : ''})` : ''
    // The image itself went to the session that is gone; a fresh one only hears of it.
    const shot = message.parts.some((p) => p.type === 'image') ? '(shared a screenshot)' : ''
    const body = [note, shot, text].filter(Boolean).join(' ')
    if (!body) continue
    rows.push(`${message.role === 'user' ? 'You' : 'Claude'}: ${body}`)
  }
  if (!rows.length) return ''

  // Keep the most recent exchanges; the oldest are the ones worth losing.
  while (rows.length > 1 && rows.join('\n').length > MAX_TRANSCRIPT) rows.shift()
  const body = rows.join('\n')
  return `Earlier in this conversation:\n${body.length > MAX_TRANSCRIPT ? body.slice(-MAX_TRANSCRIPT) : body}`
}

/** An element picked in the chat with no task behind it: its file and markup. */
export function selectedElementLines(pin: Pin | null | undefined, doc: Document | undefined): string[] {
  if (!pin) return []
  const lines: string[] = []
  if (pin.detectedFile) {
    const line = pin.detectedLine
    lines.push(`File: ${pin.detectedFile}${typeof line === 'number' ? `:${line}` : ''}`)
  }
  const html = elementHtml(pin, doc)
  if (html) lines.push('Selected element:', html)
  return lines
}

/**
 * What Claude Code is told about the task before the reader's own words.
 *
 * The BYOK path hands this over through the `task_context` tool, but Claude
 * Code is granted only Read/Write/Edit/Glob/Grep — it can never call that tool,
 * so without this it sees a bare instruction and no idea which file or task it
 * refers to.
 */
export function composeBridgePrompt(
  task: Task | null | undefined,
  text: string,
  extra: {
    doc?: Document
    consoleErrors?: string[]
    history?: ChatMessage[]
    currentRoute?: string
    /** Picked in the chat; only read when no task frames the question. */
    pin?: Pin | null
  } = {},
): string {
  // No task: the page the reader is on is the only context there is, and it
  // beats nothing when the model has to guess what "this" means.
  if (!task) {
    const digest = transcriptDigest(extra.history ?? [])
    const lines = [
      ...(extra.currentRoute ? [`Tester is on route: ${extra.currentRoute}`] : []),
      ...selectedElementLines(extra.pin, extra.doc),
      // A fresh session for a task-less chat needs the thread as much as a task's does.
      ...(digest ? ['', digest] : []),
    ]
    return lines.length ? `${lines.join('\n')}\n\n${text}` : text
  }

  const lines: string[] = []
  const title = task.title.trim()
  if (title) lines.push(`Zidl task: ${title}`)

  const file = task.pin?.detectedFile
  if (file) {
    const line = task.pin?.detectedLine
    lines.push(`File: ${file}${typeof line === 'number' ? `:${line}` : ''}`)
  }

  if (task.route) lines.push(`Filed on route: ${task.route}`)
  if (extra.currentRoute) lines.push(`Tester is now on route: ${extra.currentRoute}`)

  const description = task.description.trim()
  if (description) lines.push(`Description: ${description}`)

  const html = elementHtml(task.pin, extra.doc)
  if (html) lines.push('', 'Pinned element:', html)

  const errors = extra.consoleErrors ?? []
  if (errors.length) lines.push('', 'Recent console errors:', ...errors.map((e) => `- ${e}`))

  const digest = transcriptDigest(extra.history ?? [])
  if (digest) lines.push('', digest)

  // A task with nothing filled in yet has nothing to add.
  if (!lines.length) return text
  return `${lines.join('\n')}\n\n${text}`
}
