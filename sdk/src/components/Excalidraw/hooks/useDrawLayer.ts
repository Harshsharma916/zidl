import { useCallback, useEffect, useRef, useState } from "react";
import type { Drawing, ExcalidrawScene } from "@common/session";
import { newId } from "@common/id";
import { loadExcalidraw, type DrawHandle } from "../utils/load";
import { readUiState, writeUiState } from "@/utils/uiState";

const DEBOUNCE_MS = 300;

// Excalidraw's scene coordinates equal document coordinates only when its
// viewport offset is the negative of the host scroll. Pinning it here keeps
// drawings attached to the host content as the page scrolls.
const pinToHostScroll = (handle: DrawHandle | null) =>
  handle?.setScroll(-window.scrollX, -window.scrollY);

export function useDrawLayer({
  shadowRoot,
  route,
  viewContext = "",
  onPinBug,
  onComment,
  onScreenshot,
  pinStyle = "marker",
  annotating = false,
  pinBugLocked = false,
  pinBugHint = "",
  scenesReady = true,
  drawingIdFor,
  onSaveDrawing,
  sceneFor,
}: {
  shadowRoot: ShadowRoot;
  route: string;
  // Which host surface is on screen — see shared/viewContext.ts. Scenes are
  // stored per route AND context so annotations drawn on the base page don't
  // stay painted over a modal opened on that same route, and vice-versa.
  viewContext?: string;
  onPinBug: (e: boolean) => void;
  // Arms the same capture as Pin bug, for a comment instead of a task.
  onComment?: () => void;
  // The toolbar's Screenshot tool.
  onScreenshot?: () => void;
  // The Pin tool's look: map pin, or element selector.
  pinStyle?: "marker" | "select";
  annotating?: boolean;
  // When locked, the injected Pin bug toolbar tool renders disabled with the hint.
  pinBugLocked?: boolean;
  pinBugHint?: string;
  // False until the board has loaded. The toolbar still mounts (it hosts Pin bug),
  // but the canvas stays click-through and edits are dropped: an empty canvas
  // saved before load would overwrite the board's scene.
  scenesReady?: boolean;
  // Resolves a surface's id from the caller's own registry (the hydrated board,
  // not this layer's queue) so a save reuses it instead of minting a duplicate.
  drawingIdFor: (route: string, viewContext?: string) => string | undefined;
  // Persists a drawing. The layer has no opinion on where a scene ends up.
  onSaveDrawing: (d: Drawing) => Promise<void>;
  // Reads a surface's current scene from the caller's own registry (the
  // hydrated board, overlaid with anything still queued for it).
  sceneFor: (route: string, viewContext?: string) => Promise<ExcalidrawScene | null>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<DrawHandle | null>(null);
  // Shared in-flight mount so concurrent toggles can never mount twice.
  const mountPromiseRef = useRef<Promise<DrawHandle | null> | null>(null);
  const routeRef = useRef(route);
  const viewContextRef = useRef(viewContext);
  // Read through a ref so a changing callback identity never remounts Excalidraw
  // and the Esc handler always calls the latest onPinBug.
  const onPinBugRef = useRef(onPinBug);
  onPinBugRef.current = onPinBug;
  const onCommentRef = useRef(onComment);
  onCommentRef.current = onComment;
  const onScreenshotRef = useRef(onScreenshot);
  onScreenshotRef.current = onScreenshot;
  const pinStyleRef = useRef(pinStyle);
  pinStyleRef.current = pinStyle;
  // Read lock state through refs so the async Excalidraw mount always sees the
  // latest values (entitlements resolve after first render), not a stale closure.
  const pinBugLockedRef = useRef(pinBugLocked);
  pinBugLockedRef.current = pinBugLocked;
  const pinBugHintRef = useRef(pinBugHint);
  pinBugHintRef.current = pinBugHint;
  const scenesReadyRef = useRef(scenesReady);
  scenesReadyRef.current = scenesReady;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The scene waiting on the debounce, tagged with the surface it was drawn on.
  const pendingSave = useRef<{
    route: string;
    viewContext: string;
    scene: ExcalidrawScene;
    captureW: number;
    captureH: number;
  } | null>(null);
  const [drawing, setDrawing] = useState(() => readUiState().drawing);
  // interacting: canvas is click-through so the host page is usable while the
  // drawings stay overlaid. hidden: drawings hidden via the eye toggle.
  const [interacting, setInteracting] = useState(() => readUiState().interacting);
  // Forced on until the board loads; the tester's own choice is what gets persisted.
  const effectiveInteracting = interacting || !scenesReady;
  const [hidden, setHidden] = useState(() => readUiState().hidden);
  // Only a session left in draw mode is restored.
  const restoreRef = useRef(readUiState().drawing);
  const [loadError, setLoadError] = useState(false);
  routeRef.current = route;
  viewContextRef.current = viewContext;
  // Read through refs so the deferred restore below pushes the *current* mode to
  // the handle, not the value captured when the effect was scheduled.
  const interactingRef = useRef(interacting);
  const hiddenRef = useRef(hidden);
  interactingRef.current = effectiveInteracting;
  hiddenRef.current = hidden;

  const flush = useCallback(() => {
    const p = pendingSave.current;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!p) return;
    pendingSave.current = null;
    if (!scenesReadyRef.current) return;
    // The queue clears its rows on flush, so identity comes from the caller's
    // own registry (drawingIdFor) — not from anything this layer tracks itself.
    const existingId = drawingIdFor(p.route, p.viewContext);
    onSaveDrawing({
      id: existingId ?? newId(),
      route: p.route,
      viewContext: p.viewContext,
      scene: p.scene,
      captureW: p.captureW,
      captureH: p.captureH,
    }).catch((e) => console.error("[zidl] drawing save failed", e));
  }, [drawingIdFor, onSaveDrawing]);

  const persist = useCallback(
    (scene: ExcalidrawScene) => {
      if (!scenesReadyRef.current) return;
      // Bind the destination at edit time, not at flush time: a modal can open
      // or close inside the debounce window, and the scene belongs to the
      // surface it was drawn on.
      const route = routeRef.current;
      const viewContext = viewContextRef.current;
      // Swapping surfaces makes Excalidraw emit its own onChange for the
      // incoming scene. Without this, that change would reset the debounce and
      // discard the outgoing surface's unsaved edits — silent data loss.
      const pending = pendingSave.current;
      if (pending && (pending.route !== route || pending.viewContext !== viewContext)) {
        flush();
      }
      pendingSave.current = {
        route,
        viewContext,
        scene,
        captureW: window.innerWidth,
        captureH: window.innerHeight,
      };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, DEBOUNCE_MS);
    },
    [flush],
  );

  // The only place a scene is read.
  const resolveScene = useCallback(
    (r: string, ctx: string): Promise<ExcalidrawScene | null> => sceneFor(r, ctx),
    [sceneFor],
  );

  // Load + mount Excalidraw exactly once; concurrent callers await the same promise.
  const ensureHandle = useCallback((): Promise<DrawHandle | null> => {
    if (handleRef.current) return Promise.resolve(handleRef.current);
    if (!mountPromiseRef.current) {
      mountPromiseRef.current = (async () => {
        const g = await loadExcalidraw(document);
        const container = containerRef.current;
        if (!container) return null;
        const initial = await resolveScene(routeRef.current, viewContextRef.current);
        const handle = g.mount(container, {
          shadowRoot,
          initialScene: initial ?? undefined,
          onChange: persist,
          // `true` means "the tool was pressed"; the owner decides whether that
          // arms or disarms. Through the ref, so it sees the owner's latest state.
          onPinBug: () => onPinBugRef.current(true),
          onComment: () => onCommentRef.current?.(),
          onScreenshot: () => onScreenshotRef.current?.(),
          onToggleInteract: () => setInteracting((v) => !v),
          onToggleVisible: () => setHidden((v) => !v),
          pinBugLocked: pinBugLockedRef.current,
          pinBugHint: pinBugHintRef.current,
        });
        handleRef.current = handle;
        // Re-apply the latest lock state: entitlements may have resolved while
        // Excalidraw was still loading, and the [pinBugLocked] effect no-ops
        // until the handle exists — so without this the tool can mount stale.
        handle.setPinBugLocked(pinBugLockedRef.current, pinBugHintRef.current);
        handle.setPinStyle?.(pinStyleRef.current);
        // Same for interact mode: it is forced on while the board is still loading.
        handle.setInteracting(interactingRef.current);
        return handle;
      })();
    }
    return mountPromiseRef.current;
  }, [persist, shadowRoot, resolveScene]);

  // Enter/exit draw mode. Excalidraw's own toolbar drives tool selection while
  // drawing; leaving draw mode hides the layer and passes input through to the host.
  const toggleDrawing = useCallback(async () => {
    if (drawing) {
      setDrawing(false);
      return;
    }
    setDrawing(true);
    setInteracting(true); // opening starts in interact mode…
    setHidden(false); // …with drawings visible
    try {
      const handle = await ensureHandle();
      if (!handle) {
        mountPromiseRef.current = null; // container wasn't ready — allow retry
        setDrawing(false);
      } else {
        pinToHostScroll(handle); // host may have scrolled while draw mode was off
      }
    } catch (e) {
      console.error("[zidl] excalidraw load failed", e);
      mountPromiseRef.current = null;
      setDrawing(false);
      setLoadError(true);
    }
  }, [drawing, ensureHandle]);

  // Swap the scene whenever the host surface changes — a route navigation or a
  // modal opening/closing on the same route (only if already mounted). A
  // context with no saved scene loads null, clearing the canvas, so the
  // previous surface's annotations never linger on top of the new one.
  //
  // Also runs once the board has loaded, replacing whatever the canvas mounted with.
  useEffect(() => {
    let cancelled = false;
    if (!handleRef.current || !scenesReady) return;
    resolveScene(route, viewContext).then((s) => {
      if (!cancelled) handleRef.current?.loadScene(s);
    });
    return () => {
      cancelled = true;
    };
  }, [route, viewContext, resolveScene, scenesReady]);

  // While drawing, the overlay owns no scroll of its own — it defers entirely to
  // the host page. We stop the wheel in the capture phase so it never reaches
  // Excalidraw's canvas (which would otherwise pan the scene), but we must NOT
  // preventDefault or re-emit via scrollBy: doing so cancels the browser's
  // compositor-thread scroll and re-drives it on the main thread, which then
  // stutters against the per-scroll scene re-pin below. Letting the native
  // scroll proceed (passive) keeps the page buttery; the `scroll` handler
  // re-pins the drawings to follow it.
  useEffect(() => {
    const node = containerRef.current;
    if (!node || !drawing) return;
    const onWheel = (e: WheelEvent) => {
      e.stopPropagation();
    };
    node.addEventListener("wheel", onWheel, { passive: true, capture: true });
    return () => node.removeEventListener("wheel", onWheel, { capture: true });
  }, [drawing]);

  // A double-click on the canvas hands the page back rather than starting a
  // text element.
  //
  // Excalidraw's own double-click-to-type is the right gesture in a drawing app
  // and the wrong one on top of somebody's product: the canvas covers the host
  // UI, so the tester who double-clicks a table row or an input to use it — the
  // reflex they brought from the app itself — got a text cursor floating over
  // their page instead. Interact mode is what they were reaching for, and it is
  // the one gesture that cannot be mistaken for drawing.
  //
  // Capture phase, on the layer: React 18 delegates Excalidraw's own handler to
  // this same node in the bubble phase, so stopping it here is what keeps the
  // text element from ever being created. The layer only receives these while
  // drawing and not interacting — interact mode sets pointer-events: none, and
  // the host gets its double-clicks back untouched.
  useEffect(() => {
    const node = containerRef.current;
    if (!node || !drawing) return;
    const onDoubleClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setInteracting(true);
    };
    node.addEventListener("dblclick", onDoubleClick, true);
    return () => node.removeEventListener("dblclick", onDoubleClick, true);
  }, [drawing]);

  // Keep the scene attached to host content: re-pin the offset on every host
  // scroll while drawing (native wheel, keyboard, and programmatic scrolls
  // alike). Browsers already coalesce scroll events to ~one per frame, so the
  // scene follows the page each frame without extra throttling.
  useEffect(() => {
    if (!drawing) return;
    const onScroll = () => pinToHostScroll(handleRef.current);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [drawing]);

  // Esc exits pin-bug mode (if active) and leaves draw mode for interact mode
  // (escape to browsing the host); the toolbar mode toggle switches back.
  // Capture phase so we see it before Excalidraw's own document-level Escape
  // handler, which stops propagation.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onPinBugRef.current(false);
        setInteracting(true);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawing]);

  // Persist the mode so a reload comes back to the same overlay state.
  useEffect(() => {
    writeUiState({ drawing, interacting, hidden });
  }, [drawing, interacting, hidden]);

  // Draw mode was on when the page was left: bring the layer back, but wait for
  // idle so the ~1MB Excalidraw chunk never competes with the host page's own
  // load. `drawing` itself was restored synchronously above — only the mount is
  // deferred, so the panel's draw toggle stays consistent from the first render.
  //
  // Mount-only, through a ref: the board settling first must not cancel it.
  const ensureHandleRef = useRef(ensureHandle);
  ensureHandleRef.current = ensureHandle;
  useEffect(() => {
    if (!restoreRef.current) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      ensureHandleRef.current()
        .then((handle) => {
          if (!handle) {
            mountPromiseRef.current = null; // container wasn't ready — allow retry
            setDrawing(false);
          } else {
            pinToHostScroll(handle);
            // The mode-sync effects below already ran (with no handle to push
            // to), so seed the freshly mounted handle here.
            handle.setInteracting(interactingRef.current);
            handle.setHidden(hiddenRef.current);
          }
        })
        .catch((e) => {
          console.error("[zidl] excalidraw load failed", e);
          mountPromiseRef.current = null;
          setDrawing(false);
          setLoadError(true);
        });
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void) => void;
    };
    if (w.requestIdleCallback) w.requestIdleCallback(run);
    else window.setTimeout(run, 0);
    return () => {
      cancelled = true;
    };
  }, []);

  // Pin bug and Comment live in the interact toolbar, so arming one moves there.
  useEffect(() => {
    if (annotating) setInteracting(true);
  }, [annotating]);

  // Keep the toolbar in sync with the real state: tools are deselectable only
  // when neither browsing nor pinning; the pin button reads pressed iff pinning;
  // the mode toggle reflects interacting. Setting each unconditionally (rather
  // than only inside an `if`) means every state — including returning to plain
  // draw mode — resets cleanly, so nothing stays stuck selected.
  useEffect(() => {
    handleRef.current?.setToolSelectable(!(annotating || effectiveInteracting));
    handleRef.current?.setPinBugMode(annotating);
    handleRef.current?.setInteracting(effectiveInteracting);
  }, [annotating, effectiveInteracting]);

  useEffect(() => {
    handleRef.current?.setHidden(hidden);
  }, [hidden]);

  // Push lock/hint changes (e.g. plan downgrade) to an already-injected button.
  useEffect(() => {
    handleRef.current?.setPinBugLocked(pinBugLocked ?? false, pinBugHint ?? "");
  }, [pinBugLocked, pinBugHint]);

  useEffect(() => {
    handleRef.current?.setPinStyle?.(pinStyle);
  }, [pinStyle]);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      handleRef.current?.destroy();
    },
    [],
  );

  return {
    containerRef,
    drawing,
    interacting: effectiveInteracting,
    hidden,
    toggleDrawing,
    /**
     * Make the canvas click-through so the host page is usable again — the same
     * escape hatch Escape provides, exposed for callers that need it on demand.
     * Step recording arms it on Start: a recorder you cannot use the app under
     * would have nothing to record.
     */
    enterInteracting: useCallback(() => setInteracting(true), []),
    loadError,
  };
}
