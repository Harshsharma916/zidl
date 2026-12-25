import '../styles/global.css'
import { RADIUS_VARS } from './designTokens'

// Create an isolated shadow-DOM host for the overlay. Defaults to the light
// theme; the host attribute drives the `:host([data-theme=...])` rules and the
// overlay updates it from the persisted preference once React mounts.
export function createOverlayHost(doc: Document): {
  host: HTMLElement
  shadow: ShadowRoot
  container: HTMLElement
} {
  const host = doc.createElement('div')
  host.id = 'zidl-root'
  host.setAttribute('data-theme', 'light')
  host.style.cssText = 'all: initial;'
  // Design-token custom properties inherit through the shadow boundary, so every
  // stylesheet in the tree (panel CSS modules + injected Excalidraw CSS) shares
  // them. `all: initial` does not reset custom properties.
  for (const [name, value] of Object.entries(RADIUS_VARS)) host.style.setProperty(name, value)
  doc.body.appendChild(host)
  const shadow = host.attachShadow({ mode: 'open' })
  const container = doc.createElement('div')
  container.style.color = 'var(--text)'
  container.style.fontFamily = 'var(--font)'
  container.style.fontSize = '14px'
  container.style.lineHeight = 'normal'
  shadow.appendChild(container)
  return { host, shadow, container }
}
