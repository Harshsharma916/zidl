import { useEffect, useRef, type CSSProperties } from "react";
import type { Task } from "@common/session";
import { resolveLabel, type Label } from "@common/labels";
import { anchorRect, onCurrentSurface, resolveAnchor } from "./utils/anchors";
import { useAnchorTick } from "./hooks/useAnchors";
import { useFocusedPin } from "./hooks/useFocusedPin";
import { useAnchorSettle } from "./hooks/useAnchorSettle";
import { useRevealPin } from "./hooks/useRevealPin";
import { useHeld } from "./hooks/useHeld";
import { coveringRect, pinPoint, rightInset } from "./utils/occluders";
import ElementOutline from "./ElementOutline";
import type { PinStyle } from "@/utils/uiState";
import styles from "./PinMarkers.module.css";

// Renders a radiating dot, coloured by the task's label, at each pinned task's
// location on the current route AND current view context. The layer is
// click-through so it never blocks the host.
//
// Scoping on route alone is not enough: opening a modal leaves the URL
// untouched, so base-page pins would keep rendering — and this layer sits above
// any host modal (z-index 2147479999) — leaving stale dots floating over an
// unrelated surface. Matching the view context confines each pin to the surface
// it was captured on, in both directions. Pins with no recorded context predate
// the field and belong to the base page.
//
// A pin whose element isn't on screen renders nothing at all. It is not drawn at
// a fallback position: the host page reflows, and a dot placed by remembered
// coordinates points at whatever occupies that spot now.
export default function PinMarkers({
  tasks,
  route,
  viewContext,
  labels = [],
  selectedId = null,
  pinStyle = "marker",
  occluders,
  peeking = false,
  onCoveredChange,
}: {
  tasks: Task[];
  route: string;
  viewContext: string;
  /** The active team's custom labels. Empty when no team is reachable. */
  labels?: Label[];
  /** The task selected in the panel, if any. */
  selectedId?: string | null;
  /** Marker: a dot where the pin was dropped. Select: the element outlined. */
  pinStyle?: PinStyle;
  /** Where Zidl's own chrome covers the page right now. */
  occluders?: () => DOMRect[];
  /** The panel is stepped aside so the selected pin can be seen. */
  peeking?: boolean;
  /** Told when the selected pin starts or stops being covered, for the task drawer. */
  onCoveredChange?: (covered: boolean) => void;
}) {
  useAnchorTick();
  // Set for a few seconds after a "jump to pin" lands, so the pin you asked for
  // is findable among the others on the same route.
  const focusedId = useFocusedPin();
  const placed = tasks
    .filter((t) => onCurrentSurface(t, route, viewContext))
    .map((t) => ({ task: t, rect: anchorRect(t.pin!) }))
    .filter((p): p is { task: Task; rect: DOMRect } => p.rect !== null);

  // A selection is a live, reversible statement about which pin matters; the
  // jump highlight is a one-shot that expires. When both are set the selection
  // is the one the developer is currently acting on.
  const emphasisedId = selectedId ?? focusedId;

  // Selecting a task should show its pin at once even when the host is mid-
  // animation, and should bring it on screen if it is placed out of sight.
  const selectedTask = selectedId
    ? tasks.find((t) => t.id === selectedId && onCurrentSurface(t, route, viewContext))
    : undefined;
  useAnchorSettle(
    selectedId,
    Boolean(selectedTask) && placed.some((p) => p.task.id === selectedId),
  );
  useRevealPin(selectedId, selectedTask?.pin ? resolveAnchor(selectedTask.pin) : null, {
    inset: () => rightInset(occluders?.() ?? [], window.innerWidth),
    point: () => {
      const r = selectedTask?.pin ? anchorRect(selectedTask.pin) : null;
      return r ? pinPoint(selectedTask!.pin!, r) : null;
    },
  });

  // When scrolling can't uncover it (the page doesn't scroll that way, or the
  // pin is in something fixed), the task drawer says so and offers to show it.
  const selectedPlaced = placed.find((p) => p.task.id === selectedId);
  const point = selectedPlaced ? pinPoint(selectedPlaced.task.pin!, selectedPlaced.rect) : null;
  const cover = point && occluders ? coveringRect(point, occluders()) : null;
  const coveredHeld = useHeld(Boolean(cover), selectedId, 400);
  // Peeking hides the panel but it still measures, so the pin stays "covered".
  const reportCovered = coveredHeld || (peeking && Boolean(cover));
  const onCoveredRef = useRef(onCoveredChange);
  onCoveredRef.current = onCoveredChange;
  useEffect(() => {
    onCoveredRef.current?.(reportCovered);
  }, [reportCovered]);
  useEffect(() => () => onCoveredRef.current?.(false), []);

  if (placed.length === 0) return null;

  if (pinStyle === "select") {
    return (
      <div className={styles.layer} data-testid="zidl-pin-layer" aria-hidden>
        {placed.map(({ task, rect }) => (
          <ElementOutline
            key={task.id}
            rect={rect}
            color={resolveLabel(task.label, labels).color}
            emphasised={task.id === emphasisedId}
            // Filled only for the task selected in the list; the rest are borders.
            filled={task.id === selectedId}
            testId="zidl-pin-outline"
          />
        ))}
      </div>
    );
  }

  return (
    <div className={styles.layer} data-testid="zidl-pin-layer" aria-hidden>
      {placed.map(({ task, rect }) => {
        const label = resolveLabel(task.label, labels);
        return (
          <span
            key={task.id}
            className={`${styles.marker}${task.id === emphasisedId ? ` ${styles.focused}` : ""}`}
            data-testid="zidl-pin-marker"
            data-focused={task.id === emphasisedId ? "true" : undefined}
            style={
              {
                left: `${rect.left + task.pin!.offsetXNorm! * rect.width}px`,
                top: `${rect.top + task.pin!.offsetYNorm! * rect.height}px`,
                // A custom property, so one value drives the dot and its ring.
                "--zidl-pin-color": label.color,
              } as CSSProperties
            }
            title={`${task.title || "Task"} · ${label.name}`}
          />
        );
      })}
    </div>
  );
}
