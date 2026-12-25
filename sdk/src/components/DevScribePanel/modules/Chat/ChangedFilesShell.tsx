import { useCallback, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  clampChangedFilesHeight,
  MIN_CHANGED_FILES_HEIGHT,
  readUiState,
  writeUiState,
} from "@/utils/uiState";
import styles from "./Chat.module.css";

/** Room the thread and composer keep above the list, however far it is dragged. */
const ROOM_ABOVE = 160;
/** Keyboard resize step, for the handle's Arrow keys. */
const STEP = 24;

/**
 * The frame both changed-files cards share: a header that folds the list away,
 * a top edge that drags it taller or shorter, and a body that scrolls once the
 * list outgrows that height.
 *
 * The list sits between the thread and the composer, so an agent that touched
 * twenty files used to push the conversation off screen. Giving it a height of
 * its own is what stops that; collapse and drag are how the reader chooses it.
 */
export default function ChangedFilesShell({
  count,
  testId,
  children,
}: {
  /** Shown in the header, so a folded list still says how much it hides. */
  count: number;
  testId: string;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => readUiState().changedFilesCollapsed);
  const [height, setHeight] = useState(() => readUiState().changedFilesHeight);
  const [dragging, setDragging] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    setCollapsed((was) => {
      writeUiState({ changedFilesCollapsed: !was });
      return !was;
    });
  };

  /** Clamped to the panel, so the list can never swallow the thread above it. */
  const ceiling = useCallback(() => {
    const panel = rootRef.current?.parentElement?.clientHeight;
    if (!panel) return Number.POSITIVE_INFINITY;
    return Math.max(MIN_CHANGED_FILES_HEIGHT, panel - ROOM_ABOVE);
  }, []);

  const applyHeight = useCallback(
    (next: number) => {
      const clamped = Math.min(clampChangedFilesHeight(next), ceiling());
      setHeight(clamped);
      return clamped;
    },
    [ceiling],
  );

  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // The handle is the panel's own chrome; the host page must not also act on it.
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = height;
    // The overlay can live in a host document that is not this one.
    const win = rootRef.current?.ownerDocument.defaultView ?? window;
    setDragging(true);

    // Dragging the top edge upward makes the list taller, so the delta inverts.
    const onMove = (ev: PointerEvent) => applyHeight(startHeight + (startY - ev.clientY));
    const onUp = (ev: PointerEvent) => {
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      setDragging(false);
      writeUiState({ changedFilesHeight: applyHeight(startHeight + (startY - ev.clientY)) });
    };

    // Capture, so a host page listener that stops propagation cannot strand a drag.
    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
  };

  const onHandleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowUp" ? STEP : e.key === "ArrowDown" ? -STEP : 0;
    if (!step) return;
    e.preventDefault();
    writeUiState({ changedFilesHeight: applyHeight(height + step) });
  };

  return (
    <div className={styles.changes} data-testid={testId}>
      {/* The card's own top edge is what the reader drags, so it comes first. */}
      {!collapsed && (
        <div
          className={styles.changesGrip}
          data-dragging={dragging}
          onPointerDown={onHandleDown}
          onKeyDown={onHandleKey}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize changed files"
          aria-valuenow={Math.round(height)}
          tabIndex={0}
        />
      )}

      <button
        type="button"
        className={styles.changesHeader}
        onClick={toggle}
        aria-expanded={!collapsed}
      >
        <ChevronDown
          size={13}
          className={styles.changesChevron}
          data-collapsed={collapsed}
          aria-hidden="true"
        />
        <span>Changed files ({count})</span>
      </button>

      {!collapsed && (
        <div className={styles.changesBody} style={{ height }}>
          {children}
        </div>
      )}
    </div>
  );
}
