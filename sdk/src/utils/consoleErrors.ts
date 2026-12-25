import { installConsoleCollector, type ConsoleCollector } from '@/agent/consoleCollector'

// The agent bundle installs its own collector when it loads, but the Claude
// Code path never loads it — so the errors the tester just saw had no way to
// reach the prompt. Installed here instead, on first use rather than at page
// load: wrapping the host app's console from the moment embed.js runs is more
// than a prompt improvement is worth.
//
// Both collectors coexist happily when the agent bundle is also loaded: the
// wrappers nest, each buffers, and each calls through.

let collector: ConsoleCollector | null = null

/** Idempotent: safe to call on every mount. */
export function ensureConsoleErrors(win: Window = window): void {
  if (collector) return
  try {
    collector = installConsoleCollector(win)
  } catch {
    /* a host that will not let us touch console; the prompt just omits them */
  }
}

export function recentConsoleErrors(): string[] {
  return collector ? collector.recent() : []
}

/** Tests only: drop the singleton so the next ensure installs afresh. */
export function resetConsoleErrors(): void {
  collector?.uninstall()
  collector = null
}
