import type { ToolSpec } from './messages'

/** What agent.js publishes. Embed code imports this type only. */
export interface AgentGlobal {
  runAgent: typeof import('./loop').runAgent
  createProvider: typeof import('./providers').createProvider
  createWorkspace: typeof import('./workspace/workspace').createWorkspace
  memoryBackend: typeof import('./workspace/backends').memoryBackend
  directoryBackend: typeof import('./workspace/backends').directoryBackend
  revertFile: typeof import('./workspace/edits').revertFile
  currentChange: typeof import('./workspace/edits').currentChange
  runTool: typeof import('./tools').runTool
  toolSpecs: ToolSpec[]
  buildTaskContext: typeof import('./context').buildTaskContext
  systemPrompt: typeof import('./prompt').systemPrompt
  recentConsoleErrors: () => string[]
}

declare global {
  interface Window {
    ZidlAgent?: AgentGlobal
  }
}
