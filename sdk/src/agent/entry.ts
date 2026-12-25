// The lazily loaded agent bundle: providers, the loop, the workspace and tools.
// Nothing here is imported by embed.js, which only loads it on first chat use.
import { installConsoleCollector } from './consoleCollector'
import { buildTaskContext } from './context'
import type { AgentGlobal } from './global'
import { runAgent } from './loop'
import { systemPrompt } from './prompt'
import { createProvider } from './providers'
import { runTool, TOOL_SPECS } from './tools'
import { directoryBackend, memoryBackend } from './workspace/backends'
import { currentChange, revertFile } from './workspace/edits'
import { createWorkspace } from './workspace/workspace'

// Installed on load, so the errors the agent sees start from first chat open.
const collector = installConsoleCollector(window)

const api: AgentGlobal = {
  runAgent,
  createProvider,
  createWorkspace,
  memoryBackend,
  directoryBackend,
  revertFile,
  currentChange,
  runTool,
  toolSpecs: TOOL_SPECS,
  buildTaskContext,
  systemPrompt,
  recentConsoleErrors: () => collector.recent(),
}

window.ZidlAgent = api
