// Excalidraw defines its stacking-layer z-indexes (and safe-area vars) on a
// standalone `:root {}` rule. When its CSS is adopted into a shadow root, a
// `:root` selector matches nothing (it only ever matches the document's <html>),
// so those custom properties never resolve — the interactive canvas then paints
// over the toolbar and swallows tool clicks. Rewriting the standalone `:root {`
// to `:host {` makes those variables apply within the shadow root.
//
// Only the bare `:root {` block is rewritten; `:root[dir=ltr] …` compound
// selectors legitimately target the host document's direction and are left as-is.
export function scopeRootToHost(css: string): string {
  return css.replace(/:root(\s*)\{/g, ':host$1{')
}
