import type { ToolCall, ToolSpec } from './messages'
import { applyCreate, applyReplace, type ChangeSummary } from './workspace/edits'
import { WorkspaceError } from './workspace/paths'
import type { Workspace } from './workspace/workspace'

export interface ToolEnv {
  workspace: Workspace | null
  taskId: string
  taskContext: () => string
  onChange: (change: ChangeSummary) => void | Promise<void>
}

export interface ToolOutcome {
  result: string
  isError: boolean
  summary: string
}

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'task_context',
    description: 'The task being fixed: title, description, route, pinned element, recorded steps, comments and recent console errors.',
    parameters: object({}),
  },
  {
    name: 'list_files',
    description: 'List files and folders in the repo. Build output and ignored paths are hidden.',
    parameters: object({
      path: { type: 'string', description: 'Repo-relative folder. Omit for the repo root.' },
      depth: { type: 'number', description: 'How many levels to descend. Default 2.' },
    }),
  },
  {
    name: 'search',
    description: 'Find a string in the repo. Returns path:line: text, up to 100 matches.',
    parameters: object({ query: { type: 'string' }, path: { type: 'string' } }, ['query']),
  },
  {
    name: 'read_file',
    description: 'Read a repo file with line numbers.',
    parameters: object(
      { path: { type: 'string' }, startLine: { type: 'number' }, endLine: { type: 'number' } },
      ['path'],
    ),
  },
  {
    name: 'replace_in_file',
    description: 'Replace an exact snippet in a file. oldText must appear exactly once; include surrounding lines to make it unique.',
    parameters: object({ path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, [
      'path',
      'oldText',
      'newText',
    ]),
  },
  {
    name: 'create_file',
    description: 'Create a repo file, or overwrite one entirely.',
    parameters: object({ path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
  },
]

const str = (input: Record<string, unknown>, key: string, allowEmpty = false): string => {
  const value = input[key]
  if (typeof value !== 'string' || (!allowEmpty && !value)) {
    throw new Error(allowEmpty ? `${key} must be a string` : `${key} must be a non-empty string`)
  }
  return value
}

const num = (input: Record<string, unknown>, key: string): number | undefined => {
  const value = input[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a number`)
  return value
}

function ok(result: string, summary: string): ToolOutcome {
  return { result, isError: false, summary }
}

export async function runTool(call: ToolCall, env: ToolEnv): Promise<ToolOutcome> {
  const input = (call.input ?? {}) as Record<string, unknown>
  try {
    if (call.name === 'task_context') return ok(env.taskContext(), 'Read the task context')

    if (!TOOL_SPECS.some((spec) => spec.name === call.name)) {
      return { result: `Unknown tool: ${call.name}`, isError: true, summary: `Unknown tool ${call.name}` }
    }

    const ws = env.workspace
    if (!ws) {
      return {
        result: 'No repo folder is connected, so files cannot be read or edited. Answer from task_context instead.',
        isError: true,
        summary: 'No repo folder connected',
      }
    }

    if (call.name === 'list_files') {
      const path = typeof input.path === 'string' ? input.path : ''
      const entries = await ws.list(path, num(input, 'depth') ?? 2)
      return ok(entries.join('\n') || '(empty)', `Listed ${path || 'the repo'}`)
    }

    if (call.name === 'search') {
      const query = str(input, 'query')
      const hits = await ws.search(query, typeof input.path === 'string' ? input.path : '')
      const lines = hits.map((h) => `${h.path}:${h.line}: ${h.text}`)
      return ok(lines.join('\n') || 'No matches', `Searched "${query}"`)
    }

    if (call.name === 'read_file') {
      const path = str(input, 'path')
      const file = await ws.read(path)
      if (!file) return { result: `${path} does not exist`, isError: true, summary: `Missing ${path}` }
      const start = num(input, 'startLine')
      const end = num(input, 'endLine')
      const all = file.content.split('\n')
      if (all.length && all[all.length - 1] === '') all.pop()
      const from = start ? Math.max(1, start) : 1
      const to = end ? Math.min(all.length, end) : all.length
      const body = all
        .slice(from - 1, to)
        .map((line, i) => `${from + i}: ${line}`)
        .join('\n')
      const ranged = start || end ? ` lines ${from}-${to}` : ''
      return ok(file.truncated ? `${body}\n[truncated]` : body, `Read ${path}${ranged}`)
    }

    if (call.name === 'replace_in_file') {
      const change = await applyReplace(
        ws,
        env.taskId,
        str(input, 'path'),
        str(input, 'oldText'),
        str(input, 'newText', true),
      )
      await env.onChange(change)
      return ok(`Edited ${change.path}`, `Edited ${change.path} +${change.added} -${change.removed}`)
    }

    if (call.name === 'create_file') {
      const change = await applyCreate(ws, env.taskId, str(input, 'path'), str(input, 'content', true))
      await env.onChange(change)
      return ok(`Wrote ${change.path}`, `Created ${change.path}`)
    }

    return { result: `Unknown tool: ${call.name}`, isError: true, summary: `Unknown tool ${call.name}` }
  } catch (e) {
    // Tool failures are the model's to recover from, never the loop's to crash on.
    const message = e instanceof WorkspaceError || e instanceof Error ? e.message : String(e)
    return { result: message, isError: true, summary: `${call.name} failed` }
  }
}
