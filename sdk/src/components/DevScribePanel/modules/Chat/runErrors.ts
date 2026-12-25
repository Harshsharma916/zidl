import { PROVIDER_DOMAINS, PROVIDERS, type ProviderId } from '@/utils/aiSettings'
import { SyncError } from '@/utils/api'

export interface RunErrorView {
  kind: string
  message: string
  action: 'settings' | 'retry' | 'pick_model' | 'continue' | 'none'
}

const label = (provider: ProviderId) => PROVIDERS.find((p) => p.id === provider)?.label ?? provider

/** One sentence and one next step, per failure the run can end with. */
export function describeRunError(err: unknown, provider: ProviderId): RunErrorView {
  const error = err as { name?: string; error?: { kind?: string; message?: string } }
  if (error?.name === 'MaxSteps') return { kind: 'max_steps', message: 'Stopped after 25 steps.', action: 'continue' }

  const kind = error?.error?.kind
  if (kind === 'auth') return { kind, message: `Key rejected by ${label(provider)}.`, action: 'settings' }
  if (kind === 'network') {
    return {
      kind,
      message: `Could not reach ${PROVIDER_DOMAINS[provider]}. Check your connection, or allow it in this page's Content-Security-Policy connect-src.`,
      action: 'retry',
    }
  }
  if (kind === 'tools_unsupported') {
    return { kind, message: 'This model cannot use tools. Pick another model.', action: 'pick_model' }
  }
  if (kind === 'rate') return { kind, message: 'Rate limited. Try again in a moment.', action: 'retry' }
  if (kind === 'context') return { kind, message: 'This conversation is too long for the model.', action: 'retry' }
  if (kind === 'server') return { kind, message: `${label(provider)} had a problem.`, action: 'retry' }
  return { kind: kind ?? 'unknown', message: 'Something went wrong.', action: 'retry' }
}

/**
 * Own copy for the bridge path. Claude's raw text is kept out of every case but
 * one: a nonzero exit, where its own last line is the only account of why it
 * stopped. Reporting that as "the bridge is unreachable" sent a real debugging
 * session after a bridge that was answering perfectly well.
 */
export function describeBridgeError(err: unknown): RunErrorView {
  if (err instanceof SyncError) {
    if (err.status === 401) {
      return { kind: 'auth', message: 'The bridge rejected its token. Reconnect Claude Code in settings.', action: 'settings' }
    }
    return { kind: 'server', message: 'The Claude Code bridge had a problem running that.', action: 'retry' }
  }
  const exitCode = (err as { exitCode?: unknown } | null | undefined)?.exitCode
  if (typeof exitCode === 'number') {
    const reason = (err as { reason?: unknown }).reason
    const line = typeof reason === 'string' ? reason.trim().split('\n').filter(Boolean).pop() : undefined
    return {
      kind: 'claude_exit',
      message: line
        ? `Claude Code stopped: ${line.slice(0, 200)}`
        : `Claude Code exited with code ${exitCode}. The bridge is running; Claude itself stopped.`,
      action: 'retry',
    }
  }
  return {
    kind: 'network',
    message: 'Could not reach the Claude Code bridge on this machine. Make sure it is still running.',
    action: 'retry',
  }
}
