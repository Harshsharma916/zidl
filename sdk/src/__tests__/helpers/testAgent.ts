import { vi } from 'vitest'
import type { AgentGlobal } from '@/agent/global'

/** A ZidlAgent global that answers immediately, so loadAgent never injects a script. */
export function installTestAgent(
  opts: { text?: string; change?: { path: string; added: number; removed: number; diff: string } } = {},
): AgentGlobal {
  const agent = {
    runAgent: vi.fn(async ({ onEvent, runTool }: any) => {
      if (opts.change) {
        await runTool({ id: 'c1', name: 'replace_in_file', input: {} })
      }
      onEvent({ type: 'text', delta: opts.text ?? 'Done' })
      return { history: [], stop: 'end', usage: { input: 1, output: 1 } }
    }),
    createProvider: vi.fn(() => ({ id: 'openai', listModels: async () => [], streamTurn: async function* () {} })),
    createWorkspace: vi.fn(() => ({}) as never),
    memoryBackend: vi.fn(() => ({}) as never),
    directoryBackend: vi.fn(() => ({}) as never),
    revertFile: vi.fn(async () => ({ status: 'reverted' as const })),
    currentChange: vi.fn(async () => null),
    runTool: vi.fn(async (_call: unknown, env: any) => {
      if (opts.change) await env.onChange(opts.change)
      return { result: 'ok', isError: false, summary: `Edited ${opts.change?.path ?? 'nothing'}` }
    }),
    toolSpecs: [],
    buildTaskContext: vi.fn(() => '{}'),
    systemPrompt: vi.fn(() => 'S'),
    recentConsoleErrors: () => [],
  } as unknown as AgentGlobal

  ;(window as { ZidlAgent?: AgentGlobal }).ZidlAgent = agent
  return agent
}
