// Adds a "Pin bug" tool to Excalidraw's toolbar. The toolbar lives in a
// separate bundle from the overlay React tree, so the injected button calls
// back through the `onPinBug` callback threaded down via the mount options.
// Like the drag grip, a MutationObserver (re)injects the button because
// Excalidraw re-renders the toolbar on tool changes and can remount it on
// layout breakpoints.

import { icons } from "../../utils/lucideIcons";

const PIN_TOOL_CLASS = "zidl-pin-tool";
export const COMMENT_TOOL_CLASS = "zidl-comment-tool";
export const SCREENSHOT_TOOL_CLASS = "zidl-screenshot-tool";

interface PinControls {
  setPin(v: boolean): void;
  setLocked(locked: boolean, hint: string): void;
  /** Swap the tool's name and icon, e.g. Pin bug ↔ Select element. */
  setLook(label: string, icon: string): void;
  cleanup(): void;
}

export function enablePinBugTool(
  root: ParentNode,
  onPinBug: () => void,
  opts: { locked?: boolean; hint?: string } = {},
): PinControls {
  return enableCaptureTool(root, onPinBug, {
    ...opts,
    className: PIN_TOOL_CLASS,
    label: "Pin bug",
    icon: icons.mapPin,
  });
}

/** The Comment tool: same capture, placed right after Pin bug. */
export function enableCommentTool(
  root: ParentNode,
  onComment: () => void,
  opts: { locked?: boolean; hint?: string } = {},
): PinControls {
  return enableCaptureTool(root, onComment, {
    ...opts,
    className: COMMENT_TOOL_CLASS,
    label: "Comment",
    icon: icons.messageCircle,
    after: PIN_TOOL_CLASS,
  });
}

/** The Screenshot tool: drag a region, which opens a new task with it attached. */
export function enableScreenshotTool(
  root: ParentNode,
  onScreenshot: () => void,
  opts: { locked?: boolean; hint?: string } = {},
): PinControls {
  return enableCaptureTool(root, onScreenshot, {
    ...opts,
    className: SCREENSHOT_TOOL_CLASS,
    label: "Screenshot",
    icon: icons.camera,
    after: COMMENT_TOOL_CLASS,
  });
}

function enableCaptureTool(
  root: ParentNode,
  onPinBug: () => void,
  opts: {
    locked?: boolean;
    hint?: string;
    className: string;
    label: string;
    icon: string;
    /** Sibling class to insert after, when present. */
    after?: string;
  },
): PinControls {
  const doc =
    (root as unknown as { ownerDocument?: Document }).ownerDocument ?? document;
  let button: HTMLButtonElement | null = null;
  let locked = opts.locked ?? false;
  let hint = opts.hint ?? "";
  let label = opts.label;
  let icon = opts.icon;

  const onClick = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    if (locked) return;
    onPinBug();
  };

  const applyLock = () => {
    if (!button) return;
    button.disabled = locked;
    button.setAttribute("aria-disabled", String(locked));
    button.title = locked ? hint : label;
  };

  const attach = (host: HTMLElement) => {
    button = doc.createElement("button");
    button.setAttribute("type", "button");
    button.className = opts.className;
    button.setAttribute("aria-label", label);
    button.innerHTML = icon;
    button.addEventListener("click", onClick);
    applyLock();
    // Insert at the front of the tools grid so it stays clear of the Zidl
    // panel, which overlaps the toolbar's right edge when open.
    const prev = opts.after
      ? host.querySelector(":scope > ." + opts.after)
      : null;
    host.insertBefore(button, prev ? prev.nextSibling : host.firstChild);
  };

  const ensure = () => {
    const island = root.querySelector(".App-toolbar") as HTMLElement | null;
    if (!island || island.querySelector("." + opts.className)) return;
    // Append into the tools grid (grid-auto-flow: column) so the button lands in
    // a fresh column on the same row. Appending to the Island (a block) instead
    // stacks it onto a second row.
    const host =
      (island.querySelector(".Stack_horizontal") as HTMLElement | null) ??
      island;
    attach(host);
  };

  const observer = new MutationObserver(ensure);
  observer.observe(root as Node, { childList: true, subtree: true });
  ensure();

  return {
    setPin(v: boolean) {
      button?.setAttribute("aria-pressed", String(v));
    },
    setLocked(nextLocked: boolean, nextHint: string) {
      locked = nextLocked;
      hint = nextHint;
      applyLock();
    },
    setLook(nextLabel: string, nextIcon: string) {
      label = nextLabel;
      icon = nextIcon;
      if (!button) return;
      button.setAttribute("aria-label", label);
      button.innerHTML = icon;
      applyLock();
    },
    cleanup() {
      observer.disconnect();
      button?.removeEventListener("click", onClick);
      button?.remove();
      button = null;
    },
  };
}
