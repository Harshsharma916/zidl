import type { AgentGlobal } from '@/agent/global'
import { siblingScriptUrl } from './scriptUrl'

// Module-level singleton: assumes a single document. `doc` is for test injection only.
let loading: Promise<AgentGlobal> | null = null

/** Loads agent.js from beside embed.js, exactly as the Excalidraw bundle loads. */
export function loadAgent(doc: Document = document): Promise<AgentGlobal> {
  const existing = doc.defaultView?.ZidlAgent
  if (existing) return Promise.resolve(existing)
  if (loading) return loading

  const url = siblingScriptUrl(doc, 'agent.js')
  if (!url) return Promise.reject(new Error('zidl: cannot derive agent.js url'))

  loading = new Promise<AgentGlobal>((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = url
    script.async = true
    script.onload = () => {
      const api = doc.defaultView?.ZidlAgent
      if (api) resolve(api)
      else {
        loading = null
        reject(new Error('zidl: agent global missing after load'))
      }
    }
    script.onerror = () => {
      loading = null
      reject(new Error('zidl: failed to load agent.js'))
    }
    doc.head.appendChild(script)
  })
  return loading
}

/** Test-only. */
export function __resetForTests(): void {
  loading = null
}
