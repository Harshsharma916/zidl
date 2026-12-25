// The drawing layer, as the embed bundle sees it.
//
// `useDrawLayer` is the only entry point the panel needs: it lazy-loads the
// SEPARATE Excalidraw bundle (`entry.tsx`, built by vite.excalidraw.config.ts)
// on first use, and keeps the scene scoped to route + view context.
//
// That split is the point, and this barrel must not undo it: `ExcalidrawMount`
// and `entry.tsx` import `@excalidraw/excalidraw` directly, so re-exporting them
// here would drag the whole editor into embed.js and leave nothing to
// lazy-load. Import those two from their own files, from inside the Excalidraw
// bundle only.
//
// Everything under `modules/` is a DOM enhancement applied to Excalidraw's own
// chrome after it mounts — it has no React surface of its own.
export { useDrawLayer } from './hooks/useDrawLayer'
export {
  loadExcalidraw,
  type DrawGlobal,
  type DrawHandle,
  type DrawToolType,
  type MountOpts,
} from './utils/load'
