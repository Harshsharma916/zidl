// Excalidraw bundle only: this import is the whole editor.
import { restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawScene } from '@common/session'

/** Refills what `slimScene` dropped, including fields a newer Excalidraw adds. */
export function fattenScene(scene: ExcalidrawScene): ExcalidrawScene {
  return {
    ...scene,
    elements: restoreElements(scene.elements as never, null) as unknown[],
  }
}
