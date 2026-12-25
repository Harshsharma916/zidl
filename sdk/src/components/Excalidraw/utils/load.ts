import type { ExcalidrawScene } from "@common/session";
import { siblingScriptUrl } from "@/utils/scriptUrl";

export type DrawToolType =
  | "freedraw"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "text"
  | "selection"
  | "eraser"
  | null;

export interface DrawHandle {
  setActiveTool(tool: DrawToolType): void;
  loadScene(scene: ExcalidrawScene | null): void;
  setScroll(scrollX: number, scrollY: number): void;
  resetToolbar(): void;
  // Push overlay state to the injected toolbar view-controls so their icons stay
  // in sync when the mode/visibility is changed from outside (e.g. Esc).
  setInteracting(interacting: boolean): void;
  setPinBugMode(pinBug: boolean): void;
  // Clears/restores the active tool in Excalidraw's own toolbar (no tool stays
  // highlighted while the canvas is click-through in interact mode).
  setToolSelectable(selectable: boolean): void;
  setHidden(hidden: boolean): void;
  setPinBugLocked(locked: boolean, hint: string): void;
  /** Pin tool as a map pin ('marker') or an element selector ('select'). */
  setPinStyle?(style: 'marker' | 'select'): void;
  destroy(): void;
}

export interface MountOpts {
  shadowRoot: ShadowRoot;
  initialScene?: ExcalidrawScene;
  onChange: (scene: ExcalidrawScene) => void;
  // Invoked when the injected "Pin bug" toolbar tool is clicked.
  onPinBug?: () => void;
  // Invoked when the injected "Comment" tool is clicked. Shares Pin bug's lock.
  onComment?: () => void;
  // Invoked when the injected "Screenshot" tool is clicked. Shares Pin bug's lock.
  onScreenshot?: () => void;
  // Invoked by the injected toolbar view-controls (mode toggle / eye) as intent;
  // the overlay owns the state and pushes it back via setInteracting/setHidden.
  onToggleInteract?: () => void;
  onToggleVisible?: () => void;
  // When locked, the injected Pin bug tool renders disabled with `pinBugHint`.
  pinBugLocked?: boolean;
  pinBugHint?: string;
}

export interface DrawGlobal {
  mount(container: HTMLElement, opts: MountOpts): DrawHandle;
}

declare global {
  interface Window {
    ZidlExcalidraw?: DrawGlobal;
  }
}

let loading: Promise<DrawGlobal> | null = null;

export function loadExcalidraw(doc: Document = document): Promise<DrawGlobal> {
  if (doc.defaultView?.ZidlExcalidraw) {
    return Promise.resolve(doc.defaultView.ZidlExcalidraw);
  }
  if (loading) return loading;
  const url = siblingScriptUrl(doc, "excalidraw.js");
  if (!url)
    return Promise.reject(
      new Error("zidl: cannot derive excalidraw.js url"),
    );
  loading = new Promise<DrawGlobal>((resolve, reject) => {
    const script = doc.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => {
      const g = doc.defaultView?.ZidlExcalidraw;
      if (g) resolve(g);
      else {
        loading = null;
        reject(new Error("zidl: excalidraw global missing after load"));
      }
    };
    script.onerror = () => {
      loading = null;
      reject(new Error("zidl: failed to load excalidraw.js"));
    };
    doc.head.appendChild(script);
  });
  return loading;
}
