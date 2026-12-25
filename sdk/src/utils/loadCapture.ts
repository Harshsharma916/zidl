import { CaptureError } from '@/capture/errors'
import type { CaptureGlobal } from '@/capture/global'
import { siblingScriptUrl } from './scriptUrl'

// Module-level singleton: assumes a single document. `doc` is for test injection only.
let loading: Promise<CaptureGlobal> | null = null

/** Loads capture.js from beside embed.js, exactly as agent.js loads. */
export function loadCapture(doc: Document = document): Promise<CaptureGlobal> {
  const existing = doc.defaultView?.ZidlCapture
  if (existing) return Promise.resolve(existing)
  if (loading) return loading

  const url = siblingScriptUrl(doc, 'capture.js')
  if (!url) return Promise.reject(new CaptureError('load', 'zidl: cannot derive capture.js url'))

  loading = new Promise<CaptureGlobal>((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = url
    script.async = true
    script.onload = () => {
      const api = doc.defaultView?.ZidlCapture
      if (api) resolve(api)
      else {
        loading = null
        reject(new CaptureError('load', 'zidl: capture global missing after load'))
      }
    }
    script.onerror = () => {
      loading = null
      reject(new CaptureError('load', 'zidl: failed to load capture.js'))
    }
    doc.head.appendChild(script)
  })
  return loading
}

/** Test-only. */
export function __resetForTests(): void {
  loading = null
}
