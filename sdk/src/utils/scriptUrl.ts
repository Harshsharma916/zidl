// Derive a sibling asset URL from the running embed <script>. Used to locate
// both embed.css (styles.ts) and the lazily-loaded excalidraw.js
// (excalidraw/load.ts) relative to wherever embed.js was served from.

// The embed script's own src, captured once at boot() while document.currentScript
// is still valid. Lazy consumers (e.g. loadExcalidraw) run when currentScript is null.
let embedScriptSrc: string | null = null
export function setEmbedScriptSrc(src: string | null): void {
  embedScriptSrc = src
}

/** The embed script's src as captured at boot, or null. */
export function embedSrc(): string | null {
  return embedScriptSrc
}

export function siblingScriptUrl(doc: Document, file: string): string | null {
  const src = embedScriptSrc ?? (doc.currentScript as HTMLScriptElement | null)?.src ?? null
  if (!src) return null
  return src.replace(/[^/]+\.js(\?.*)?$/, file)
}
