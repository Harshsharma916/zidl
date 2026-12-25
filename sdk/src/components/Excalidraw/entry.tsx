import { createRoot } from "react-dom/client";
import { createRef } from "react";
import excalidrawCss from "@excalidraw/excalidraw/index.css?inline";
import ExcalidrawMount, { type MountRef } from "./ExcalidrawMount";
import type {
  DrawGlobal,
  DrawHandle,
  DrawToolType,
  MountOpts,
} from "./utils/load";
import { scopeRootToHost } from "./utils/scopeRootToHost";
import { HIDE_CHROME_CSS } from "./utils/chromeCss";
import { enableDraggableToolbar } from "./modules/DraggableToolbar";
import { enableDraggablePanel } from "./modules/DraggablePanel";
import {
  enablePinBugTool,
  enableCommentTool,
  enableScreenshotTool,
} from "./modules/PinBugTool";
import { enableViewControls } from "./modules/ViewControls";
import { enableToolGroups, type ToolGroups } from "./modules/ToolGroups";
import { icons } from "./utils/lucideIcons";

function adoptCss(shadowRoot: ShadowRoot): void {
  // Remap Excalidraw's standalone `:root {}` (its z-index layers) to `:host {}`
  // so those custom properties resolve inside the shadow root; without this the
  // interactive canvas stacks over the toolbar and tool clicks never land.
  const css = scopeRootToHost(excalidrawCss) + "\n" + HIDE_CHROME_CSS;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet];
  } catch {
    const style = shadowRoot.ownerDocument.createElement("style");
    style.textContent = css;
    shadowRoot.appendChild(style);
  }
}

const api: DrawGlobal = {
  mount(container: HTMLElement, opts: MountOpts): DrawHandle {
    try {
      adoptCss(opts.shadowRoot);
      const ref = createRef<MountRef>();
      const root = createRoot(container);
      // Assigned just below; the render only reads it when a tool changes.
      let groups: ToolGroups | null = null;
      root.render(
        <ExcalidrawMount
          ref={ref}
          initialScene={opts.initialScene}
          onChange={opts.onChange}
          onActiveTool={(tool) => groups?.setActiveTool(tool)}
        />,
      );
      groups = enableToolGroups(opts.shadowRoot, {
        onSelectTool: (tool) => ref.current?.setActiveTool(tool as DrawToolType),
      });
      const toolbar = enableDraggableToolbar(opts.shadowRoot);
      const panel = enableDraggablePanel(opts.shadowRoot);
      const pinTool = opts.onPinBug
        ? enablePinBugTool(opts.shadowRoot, opts.onPinBug, {
            locked: opts.pinBugLocked,
            hint: opts.pinBugHint,
          })
        : null;
      const commentTool = opts.onComment
        ? enableCommentTool(opts.shadowRoot, opts.onComment, {
            locked: opts.pinBugLocked,
            hint: opts.pinBugHint,
          })
        : null;
      const screenshotTool = opts.onScreenshot
        ? enableScreenshotTool(opts.shadowRoot, opts.onScreenshot, {
            locked: opts.pinBugLocked,
            hint: opts.pinBugHint,
          })
        : null;
      const view =
        opts.onToggleInteract && opts.onToggleVisible
          ? enableViewControls(opts.shadowRoot, {
              onToggleInteract: opts.onToggleInteract,
              onToggleVisible: opts.onToggleVisible,
            })
          : null;
      return {
        setActiveTool: (tool) => ref.current?.setActiveTool(tool),
        loadScene: (scene) => ref.current?.loadScene(scene),
        setScroll: (x, y) => ref.current?.setScroll(x, y),
        resetToolbar: () => toolbar.reset(),
        setInteracting: (v) => view?.setInteracting(v),
        setPinBugMode: (v) => pinTool?.setPin(v),
        setToolSelectable: (v) => ref.current?.setToolSelectable(v),
        setHidden: (v) => view?.setHidden(v),
        setPinStyle: (style) =>
          style === "select"
            ? pinTool?.setLook("Select element", icons.squareDashedMousePointer)
            : pinTool?.setLook("Pin bug", icons.mapPin),
        setPinBugLocked: (locked, hint) => {
          pinTool?.setLocked(locked, hint);
          commentTool?.setLocked(locked, hint);
          screenshotTool?.setLocked(locked, hint);
        },
        destroy: () => {
          groups?.cleanup();
          view?.cleanup();
          pinTool?.cleanup();
          commentTool?.cleanup();
          screenshotTool?.cleanup();
          panel.cleanup();
          toolbar.cleanup();
          root.unmount();
        },
      };
    } catch (e) {
      console.error("[zidl] excalidraw mount failed", e);
      return {
        setActiveTool() {},
        loadScene() {},
        setScroll() {},
        resetToolbar() {},
        setInteracting() {},
        setToolSelectable() {},
        setHidden() {},
        destroy() {},
        setPinBugMode() {},
        setPinBugLocked() {},
      };
    }
  },
};

window.ZidlExcalidraw = api;
