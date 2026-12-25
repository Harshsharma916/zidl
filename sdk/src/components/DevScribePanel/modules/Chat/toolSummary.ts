import type { ChatPart } from '@common/chat'

/**
 * A tool call as a line worth reading: the file or pattern, not just the verb.
 *
 * The BYOK path gets this from the tool's own outcome summary (useAgentRun),
 * but Claude Code reports only the call, so the detail has to come from the
 * input it was called with — which was being thrown away, leaving a column of
 * identical one-word rows.
 */
export function describeToolCall(name: string, input: unknown): string {
  const arg = (key: string): string | undefined => {
    const v = (input as Record<string, unknown> | null | undefined)?.[key]
    return typeof v === 'string' && v.trim() ? v.trim() : undefined
  }
  const leaf = (p?: string) => (p ? p.split('/').filter(Boolean).pop() ?? p : undefined)

  const path = leaf(arg('file_path') ?? arg('notebook_path') ?? arg('path'))
  const pattern = arg('pattern')
  const command = arg('command')

  if (pattern) return path ? `${name} ${pattern} in ${path}` : `${name} ${pattern}`
  if (command) return `${name} ${command.slice(0, 60)}`
  if (path) return `${name} ${path}`
  return name
}

export interface ToolRun {
  /** Index of the first part in this run, for a stable React key. */
  at: number
  summaries: string[]
  /** "Read x3 · Grep x2", in first-seen order. */
  label: string
  isError: boolean
}

export type ThreadBlock =
  | { kind: 'part'; at: number; part: ChatPart }
  | { kind: 'tools'; run: ToolRun }

/**
 * Folds each run of consecutive tool parts into one block.
 *
 * A single call still renders as itself — collapsing one line into a summary of
 * one line helps nobody. Text between two runs breaks them apart, so the order
 * of the turn survives.
 */
export function groupToolRuns(parts: ChatPart[]): ThreadBlock[] {
  const out: ThreadBlock[] = []
  let run: { at: number; parts: Extract<ChatPart, { type: 'tool' }>[] } | null = null

  const flush = () => {
    if (!run) return
    if (run.parts.length === 1) {
      out.push({ kind: 'part', at: run.at, part: run.parts[0] })
    } else {
      const counts = new Map<string, number>()
      for (const p of run.parts) counts.set(p.name, (counts.get(p.name) ?? 0) + 1)
      out.push({
        kind: 'tools',
        run: {
          at: run.at,
          summaries: run.parts.map((p) => p.summary),
          label: [...counts].map(([name, n]) => (n > 1 ? `${name} x${n}` : name)).join(' · '),
          isError: run.parts.some((p) => p.isError === true),
        },
      })
    }
    run = null
  }

  parts.forEach((part, at) => {
    if (part.type === 'tool') {
      if (!run) run = { at, parts: [] }
      run.parts.push(part)
      return
    }
    flush()
    out.push({ kind: 'part', at, part })
  })
  flush()
  return out
}
