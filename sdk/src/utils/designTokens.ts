// Central design tokens for Zidl's rounded UI — the single place to control
// corner radii. Change these two numbers to re-skin every surface at once:
//
//   • antd reads the numbers        → components/DevScribePanel/theme.ts
//   • CSS reads the CSS variables    → --ds-radius / --ds-radius-lg
//
// The embed sets the variables on the shadow host (mount.tsx), and because both
// bundles (embed + the lazy Excalidraw bundle) render into that same shadow
// root, custom-property inheritance means the panel's CSS modules AND the
// injected Excalidraw toolbar CSS all resolve the same radii.

export const RADIUS = 6 // controls: buttons, inputs, tags, tool buttons
export const RADIUS_LG = 8 // surfaces: panel, modal, the Zidl button

// Mirror the tokens as custom properties, keyed for setting on the host element.
export const RADIUS_VARS: Record<string, string> = {
  '--ds-radius': `${RADIUS}px`,
  '--ds-radius-lg': `${RADIUS_LG}px`,
}
