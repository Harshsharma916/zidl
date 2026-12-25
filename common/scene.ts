import type { ExcalidrawScene } from './session'

// Read by the board's merge, not the renderer: dropping `isDeleted` resurrects
// erased strokes for everyone. `seed` keeps roughjs shapes from re-randomising.
export const SYNC_FIELDS = ['id', 'version', 'versionNonce', 'isDeleted', 'seed'] as const

const BASE = [
  ...SYNC_FIELDS,
  'type', 'x', 'y', 'width', 'height', 'angle',
  'strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle',
  'roughness', 'opacity', 'roundness', 'groupIds', 'frameId', 'boundElements',
  'link', 'locked', 'index',
]

const BY_TYPE: Record<string, string[]> = {
  line: ['points', 'lastCommittedPoint'],
  arrow: ['points', 'lastCommittedPoint', 'startBinding', 'endBinding', 'startArrowhead', 'endArrowhead', 'elbowed'],
  freedraw: ['points', 'lastCommittedPoint', 'pressures', 'simulatePressure'],
  text: ['text', 'originalText', 'fontSize', 'fontFamily', 'textAlign', 'verticalAlign', 'containerId', 'lineHeight', 'autoResize'],
  image: ['fileId', 'scale', 'status', 'crop'],
}

// The only appState the overlay needs back. store.ts notes appState is rewritten
// on every host scroll, which makes the rest of it the noisiest part of the
// payload for no rendering benefit.
const APP_STATE_KEYS = ['scrollX', 'scrollY', 'zoom', 'viewBackgroundColor']

function pick(src: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of keys) if (k in src) out[k] = src[k]
  return out
}

export function slimScene(scene: ExcalidrawScene): ExcalidrawScene {
  const elements = (scene.elements ?? []).map((raw) => {
    const e = raw as Record<string, unknown>
    return pick(e, [...BASE, ...(BY_TYPE[String(e.type)] ?? [])])
  })
  const slim: ExcalidrawScene = { elements }
  if (scene.appState) slim.appState = pick(scene.appState, APP_STATE_KEYS)
  // Keep only files that surviving elements reference; Excalidraw retains orphans.
  if (scene.files) {
    const liveFileIds = new Set(elements.map((e) => e.fileId).filter(Boolean))
    const files: Record<string, unknown> = {}
    for (const [id, file] of Object.entries(scene.files)) {
      if (liveFileIds.has(id)) files[id] = file
    }
    slim.files = files
  }
  return slim
}
