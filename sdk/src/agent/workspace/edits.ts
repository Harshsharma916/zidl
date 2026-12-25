import { forgetOriginal, getOriginal, recordWritten, rememberOriginal } from '@/utils/workspaceStore'
import { unifiedDiff } from '../diff'
import { normalizeRepoPath, WorkspaceError } from './paths'
import type { Workspace } from './workspace'

export interface ChangeSummary {
  path: string
  added: number
  removed: number
  diff: string
}

function occurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  return haystack.split(needle).length - 1
}

async function summarize(taskId: string, path: string, now: string | null): Promise<ChangeSummary> {
  const row = await getOriginal(taskId, path)
  const { diff, added, removed } = unifiedDiff(path, row?.original ?? null, now)
  return { path, added, removed, diff }
}

export async function applyReplace(
  ws: Workspace,
  taskId: string,
  path: string,
  oldText: string,
  newText: string,
): Promise<ChangeSummary> {
  const target = normalizeRepoPath(path)
  const current = await ws.readRaw(target)
  if (current === null) throw new WorkspaceError('not_found', `${target} does not exist`)

  const count = occurrences(current, oldText)
  if (count === 0) throw new WorkspaceError('no_match', `oldText does not appear in ${target}`)
  if (count > 1) throw new WorkspaceError('many_matches', `oldText appears ${count} times in ${target}; include more context`)

  await rememberOriginal(taskId, target, current)
  const next = current.replace(oldText, () => newText)
  await ws.write(target, next)
  await recordWritten(taskId, target, next)
  return summarize(taskId, target, next)
}

export async function applyCreate(ws: Workspace, taskId: string, path: string, content: string): Promise<ChangeSummary> {
  const target = normalizeRepoPath(path)
  const existing = await ws.readRaw(target)
  await rememberOriginal(taskId, target, existing)
  await ws.write(target, content)
  await recordWritten(taskId, target, content)
  return summarize(taskId, target, content)
}

export async function currentChange(ws: Workspace, taskId: string, path: string): Promise<ChangeSummary | null> {
  const target = normalizeRepoPath(path)
  if (!(await getOriginal(taskId, target))) return null
  return summarize(taskId, target, await ws.readRaw(target))
}

export type RevertResult = { status: 'reverted' } | { status: 'conflict'; current: string | null } | { status: 'nothing' }

export async function revertFile(
  ws: Workspace,
  taskId: string,
  path: string,
  opts: { force?: boolean } = {},
): Promise<RevertResult> {
  const target = normalizeRepoPath(path)
  const row = await getOriginal(taskId, target)
  if (!row) return { status: 'nothing' }

  const current = await ws.readRaw(target)
  // Someone edited it after the agent did; overwriting would discard their work.
  if (!opts.force && current !== row.written) return { status: 'conflict', current }

  if (row.original === null) await ws.remove(target)
  else await ws.write(target, row.original)
  await forgetOriginal(taskId, target)
  return { status: 'reverted' }
}
