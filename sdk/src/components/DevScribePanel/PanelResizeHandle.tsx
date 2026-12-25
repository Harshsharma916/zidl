import { useState } from "react";
import { MIN_PANEL_WIDTH } from "@/utils/uiState";
import styles from "./DevScribeOverlay.module.css";

const STEP = 24;

/**
 * The open panel's left edge: drag it left to widen the panel. `onResize`
 * clamps and returns the width it settled on; `commit` asks it to be kept.
 */
export function PanelResizeHandle({
  width,
  onResize,
}: {
  width: number;
  onResize: (next: number, commit: boolean) => number;
}) {
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // The panel's own chrome; the host page must not also act on it.
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const grip = e.currentTarget;
    // Keeps the drag over host iframes, which would otherwise swallow the moves.
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {
      /* not every environment has pointer capture */
    }
    const win = grip.ownerDocument.defaultView ?? window;
    setDragging(true);

    // The panel is pinned to the right, so moving left makes it wider.
    const onMove = (ev: PointerEvent) => onResize(startWidth + (startX - ev.clientX), false);
    const onUp = (ev: PointerEvent) => {
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      setDragging(false);
      onResize(startWidth + (startX - ev.clientX), true);
    };
    // Capture, so a host listener that stops propagation cannot strand a drag.
    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowLeft" ? STEP : e.key === "ArrowRight" ? -STEP : 0;
    if (!step) return;
    e.preventDefault();
    onResize(width + step, true);
  };

  return (
    <div
      className={styles.panelGrip}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResize(MIN_PANEL_WIDTH, true)}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
    />
  );
}
