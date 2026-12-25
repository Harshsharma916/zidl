import { createRoot } from 'react-dom/client'
import { parseConfig, shouldActivate, type ZidlConfig } from './utils/config'
import { createOverlayHost } from './utils/mount'
import { injectShadowStyles, currentScriptCssUrl } from './utils/shadowStyles'
import { DevScribeOverlay } from './components/DevScribePanel'
import { embedSrc, setEmbedScriptSrc } from './utils/scriptUrl'
import { demoPing, versionFromSrc } from './utils/demoPing'
import { readActiveProject } from './utils/activeProject'
import { migrateLegacyStore } from './utils/migrateLegacyStore'

export function activate(config: ZidlConfig, win: Window, doc: Document): boolean {
  if (!shouldActivate(config, win.location?.hostname, win)) return false
  try {
    const { shadow, container } = createOverlayHost(doc)
    const cssUrl = currentScriptCssUrl(doc)
    if (cssUrl) injectShadowStyles(shadow, cssUrl).catch((e) => console.error('[zidl] style injection failed', e))
    // Started before the panel hydrates, but never awaited: mount must not wait on it.
    const project = readActiveProject()
    if (config.apiBase && config.zidlKey && project) {
      void migrateLegacyStore({ apiBase: config.apiBase, zidlKey: config.zidlKey, projectId: project.id })
    }
    if (config.zidlKey && !config.apiBase) {
      console.info('[zidl] this build has no Zidl server, so data-zidl-key does nothing. The panel runs in local mode.')
    }
    // Local mode (no key) is otherwise silent; this anonymous daily ping is the
    // only way Zidl learns a keyless install exists. See utils/demoPing.ts.
    if (!config.zidlKey && config.demoPing !== false) {
      demoPing({ apiBase: config.apiBase, win, version: versionFromSrc(embedSrc()) })
    }
    createRoot(container).render(
      <DevScribeOverlay config={config} shadowRoot={shadow} container={container} />,
    )
    return true
  } catch (err) {
    // The SDK must never break the host app.
    console.error('[zidl] failed to mount', err)
    return false
  }
}

// Run `cb` once the document body is available. If the SDK script is loaded in
// the <head> before the body is parsed, defer until DOMContentLoaded so that
// mounting can safely append to document.body.
export function whenBodyReady(doc: Document, cb: () => void): void {
  if (doc.body) {
    cb()
    return
  }
  doc.addEventListener('DOMContentLoaded', cb)
}

export function boot(win: Window = window, doc: Document = document): boolean {
  const script = doc.currentScript as HTMLScriptElement | null
  setEmbedScriptSrc(script?.src ?? null)
  const config = parseConfig(script, win as Window & typeof globalThis)
  if (!shouldActivate(config, win.location?.hostname, win)) return false
  whenBodyReady(doc, () => activate(config, win, doc))
  return true
}

boot()
