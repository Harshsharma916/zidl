import { siblingScriptUrl } from './scriptUrl'

// Derive the sibling embed.css URL from the running <script src=".../embed.js">.
export function currentScriptCssUrl(doc: Document): string | null {
  return siblingScriptUrl(doc, 'embed.css')
}

// `:root` doesn't match inside a shadow tree (the design-token variables live
// there), so rewrite it to `:host`. Attribute forms like `:root[data-theme=…]`
// must become the functional `:host([…])` — `:host` is featureless, so a bare
// `:host[data-theme=…]` never matches (which silently broke the light theme).
export function scopeRootSelectorsToHost(css: string): string {
  return css.replace(/:root(\[[^\]]+\])/g, ':host($1)').replace(/:root\b/g, ':host')
}

// Some at-rules are registered against the DOCUMENT, not the tree they are
// written in, so a shadow root silently drops them:
//
//   @font-face  the font never resolves and text falls back
//   @property   the custom property stays UNREGISTERED, which is worse than
//               being ignored — it still parses, but an animation over it
//               becomes discrete instead of interpolating, so a sweeping angle
//               turns into a two-frame flicker
//
// Both are split out here and adopted at document level, while everything else
// stays scoped to the shadow.
const DOCUMENT_RULE_RE = /@(?:font-face|property\s+--[\w-]+)\s*\{[^}]*\}/g

export function splitDocumentRules(css: string): { documentRules: string; rest: string } {
  const documentRules = (css.match(DOCUMENT_RULE_RE) ?? []).join('\n')
  return { documentRules, rest: css.replace(DOCUMENT_RULE_RE, '') }
}

/** @deprecated Use splitDocumentRules — kept so the name still reads in tests. */
export function splitFontFaces(css: string): { fontFaces: string; rest: string } {
  const { documentRules, rest } = splitDocumentRules(css)
  return { fontFaces: documentRules, rest }
}

const DOCUMENT_STYLE_ID = 'zidl-fonts'

// Adopt the document-scoped rules into the host document (idempotent — multiple
// overlays or re-mounts share one sheet).
export function injectDocumentRules(doc: Document, rules: string): void {
  if (!rules || doc.getElementById(DOCUMENT_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = DOCUMENT_STYLE_ID
  style.textContent = rules
  doc.head.appendChild(style)
}

/** @deprecated Use injectDocumentRules. */
export const injectDocumentFonts = injectDocumentRules

// In draw mode (not interacting) the draw layer captures the pointer, so the
// Excalidraw canvas cursor shows. Swap it for a Figma-style move arrow (dark
// fill, white outline + drop shadow so it reads on any background) as a clear
// "you're annotating" signal. The rule lives in the shadow root alongside the
// canvas and is gated by DRAW_CURSOR_CLASS on the draw-layer element. In
// interact mode the layer is click-through, so the host page's own cursor shows.
export const DRAW_CURSOR_CLASS = 'zidl-draw-cursor'

const DRAW_CURSOR_STYLE_ID = 'zidl-draw-cursor-style'

// Authored at 396×433; rendered at 21×23 (browsers ignore cursor images beyond
// ~128px). Only the root width/height change — keeping the viewBox scales the
// arrow and its drop shadow down proportionally.
const CURSOR_SVG =
  '<svg width="21" height="23" viewBox="0 0 396 433" fill="none" xmlns="http://www.w3.org/2000/svg">' +
  '<g filter="url(#filter0_d_2_20)">' +
  '<path d="M39.9744 31.8759C38.2182 23.4825 47.2034 16.9545 54.6432 21.2183L351.11 191.127C358.653 195.45 357.401 206.692 349.09 209.248L205.199 253.511C202.971 254.196 201.054 255.643 199.785 257.599L127.77 368.534C122.94 375.973 111.523 373.84 109.707 365.158L39.9744 31.8759Z" fill="#333333"/>' +
  '<path d="M346.169 199.749L202.277 244.012C197.821 245.383 193.988 248.277 191.449 252.188L119.434 363.121L49.7012 29.8407L346.169 199.749Z" stroke="white" stroke-width="19.8759"/>' +
  '</g>' +
  '<defs>' +
  '<filter id="filter0_d_2_20" x="0" y="0" width="395.86" height="432.694" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">' +
  '<feFlood flood-opacity="0" result="BackgroundImageFix"/>' +
  '<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>' +
  '<feOffset dy="19.8759"/>' +
  '<feGaussianBlur stdDeviation="19.8759"/>' +
  '<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.28 0"/>' +
  '<feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow_2_20"/>' +
  '<feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow_2_20" result="shape"/>' +
  '</filter>' +
  '</defs>' +
  '</svg>'

// Hotspot at the arrow tip — ≈(40,32) in viewBox units → ≈(2,2) at 21×23.
// Falls back to the OS default if the data URI can't load.
const FIGMA_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(CURSOR_SVG)}") 2 2, default`

// Adopt the draw-cursor rule into the shadow root (idempotent). Excalidraw sets
// the canvas cursor inline per tool, so `!important` is needed to win. The
// toolbar keeps its own cursors (own `cursor` declarations aren't inherited).
export function injectDrawCursor(root: ShadowRoot): void {
  if (root.getElementById(DRAW_CURSOR_STYLE_ID)) return
  const style = root.ownerDocument.createElement('style')
  style.id = DRAW_CURSOR_STYLE_ID
  style.textContent =
    `.${DRAW_CURSOR_CLASS} .excalidraw,` +
    `.${DRAW_CURSOR_CLASS} .excalidraw__canvas{cursor:${FIGMA_CURSOR} !important}`
  root.appendChild(style)
}

// Fetch the SDK's bundled CSS and adopt it into the shadow root.
export async function injectShadowStyles(shadow: ShadowRoot, cssUrl: string): Promise<void> {
  const res = await fetch(cssUrl)
  if (!res.ok) throw new Error(`zidl: failed to load styles (${res.status})`)
  const raw = await res.text()
  const { documentRules, rest } = splitDocumentRules(scopeRootSelectorsToHost(raw))
  injectDocumentRules(shadow.ownerDocument, documentRules)
  const css = rest
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet]
  } catch {
    const style = shadow.ownerDocument.createElement('style')
    style.textContent = css
    shadow.appendChild(style)
  }
}
