import { forwardRef, useImperativeHandle, useRef } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import { fattenScene } from "./utils/fattenScene";
import type { ExcalidrawScene } from "@common/session";
import type { DrawToolType } from "./utils/load";

export interface MountRef {
  setActiveTool(tool: DrawToolType): void;
  setToolSelectable(selectable: boolean): void;
  loadScene(scene: ExcalidrawScene | null): void;
  setScroll(scrollX: number, scrollY: number): void;
}

// Excalidraw has no "no tool" state, but a custom tool is one it doesn't own,
// so every native toolbar button renders unselected while it's active.
export const NO_TOOL = {
  type: "custom",
  customType: "zidl-browse",
} as const;

interface Props {
  initialScene?: ExcalidrawScene;
  onChange: (scene: ExcalidrawScene) => void;
  // Active-tool changes, including ones the injected dropdowns didn't make.
  onActiveTool?: (tool: string) => void;
}

const ExcalidrawMount = forwardRef<MountRef, Props>(function ExcalidrawMount(
  { initialScene, onChange, onActiveTool },
  ref,
) {
  const apiRef = useRef<any>(null);
  const activeToolRef = useRef<string | null>(null);
  const pendingToolRef = useRef<DrawToolType | null>(null);
  const pendingScrollRef = useRef<{ x: number; y: number } | null>(null);

  const applyScroll = (api: any, x: number, y: number) =>
    api.updateScene({
      appState: { scrollX: x, scrollY: y, zoom: { value: 1 } },
    });

  useImperativeHandle(ref, () => ({
    setActiveTool(tool) {
      if (apiRef.current) apiRef.current.setActiveTool({ type: tool });
      else pendingToolRef.current = tool;
    },
    // Interact (browse) / pin-bug mode: nothing on the canvas is drawable, so
    // clear the active tool. The previous tool is intentionally NOT remembered —
    // returning to draw leaves nothing selected rather than reviving it.
    setToolSelectable(selectable) {
      const api = apiRef.current;
      if (!api || selectable) return;
      api.setActiveTool(NO_TOOL);
    },
    loadScene(scene) {
      const elements = scene?.elements ? fattenScene(scene).elements : [];
      apiRef.current?.updateScene({ elements: elements as any });
    },
    // Drive the scene's viewport offset from outside (mirrors the host scroll)
    // and hold zoom at 1 so scene coordinates stay equal to document
    // coordinates — the drawings then track host content as the page scrolls.
    // Buffer the pin if the API isn't ready yet (mount race), like the tool.
    setScroll(scrollX, scrollY) {
      if (apiRef.current) applyScroll(apiRef.current, scrollX, scrollY);
      else pendingScrollRef.current = { x: scrollX, y: scrollY };
    },
  }));

  return (
    <Excalidraw
      excalidrawAPI={(api) => {
        apiRef.current = api;
        if (pendingToolRef.current) {
          api.setActiveTool({ type: pendingToolRef.current });
          pendingToolRef.current = null;
        }
        if (pendingScrollRef.current) {
          applyScroll(
            api,
            pendingScrollRef.current.x,
            pendingScrollRef.current.y,
          );
          pendingScrollRef.current = null;
        }
      }}
      initialData={{
        elements: (initialScene?.elements ?? []) as any,
        // Offset is driven from the host scroll via setScroll — no one-time
        // centering, which would otherwise fight that sync. (Defaults are
        // scrollX/Y 0 and zoom 1, which setScroll then pins on entry.)
        appState: { viewBackgroundColor: "transparent" },
      }}
      UIOptions={{
        canvasActions: {
          changeViewBackgroundColor: false,
          clearCanvas: false,
          export: false,
          loadScene: false,
          saveToActiveFile: false,
          saveAsImage: false,
          toggleTheme: false,
        },
      }}
      onChange={(elements, appState, files) => {
        const tool = (appState as { activeTool?: { type?: string } }).activeTool
          ?.type;
        if (tool && tool !== activeToolRef.current) {
          activeToolRef.current = tool;
          onActiveTool?.(tool);
        }
        onChange({
          elements: elements as unknown[],
          appState: appState as unknown as Record<string, unknown>,
          files: files as unknown as Record<string, unknown>,
        });
      }}
    />
  );
});

export default ExcalidrawMount;
