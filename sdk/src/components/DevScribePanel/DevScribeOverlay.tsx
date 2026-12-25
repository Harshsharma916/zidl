import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Space, Tooltip, Typography } from "antd";
import {
  ListTodo,
  MessageCircle,
  PanelRightClose,
  Plus,
  PenTool,
  Settings as SettingsIcon,
  SquarePen,
  StickyNote,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  createPinComment,
  createTask,
  type PinComment,
  type Task,
} from "@common/session";
import { newId } from "@common/id";
import type { ScreenMark } from "@/utils/mark";
import { resumeNetworkRecording, stopNetworkRecording } from "@/utils/networkRecorder";
import { LOCAL_PROJECT_ID, remoteChatStore } from "@/utils/chatStore";
import { localChatStore } from "@/utils/localChatStore";
import type { ProjectSummary } from "@/utils/api";
import type { ZidlConfig } from "@/utils/config";
import { readActiveProject, writeActiveProject } from "@/utils/activeProject";
import { clampPanelWidth, readUiState, writeUiState, type PinStyle } from "@/utils/uiState";
import { PanelResizeHandle } from "./PanelResizeHandle";
import { PROJECT_THREAD_ID, newChatThreadId } from "@common/chat";
import PastChats from "./modules/Chat/PastChats";
import { ensureProject } from "@/utils/ensureProject";
import { rememberFocusedPin } from "@/utils/pinFocus";
import { occluderRects } from "./modules/PinCapture/utils/occluders";
import { usePanelPeek } from "./modules/PinCapture/hooks/usePanelPeek";
import { injectDrawCursor, DRAW_CURSOR_CLASS } from "@/utils/shadowStyles";
import { useHostRoute } from "@/hooks/useHostRoute";
import { useViewContext } from "@/hooks/useViewContext";
import { useEntitlements } from "@/hooks/useEntitlements";
import { useDrawLayer } from "../Excalidraw";
import { DevScribeButton } from "../ui/DevScribeButton";
import { Wordmark } from "../ui/Wordmark";
import AntdProvider from "./AntdProvider";
import { PanelRail } from "./PanelRail";
import { usePanelChrome } from "./hooks/usePanelChrome";
import { useLauncherReveal, TUCK_HINT_MS } from "./hooks/useLauncherReveal";
import { useThemeMode } from "./hooks/useThemeMode";
import { useBoardStore } from "./hooks/useBoardStore";
import {
  EMPTY_FILTERS,
  TaskFilters,
  TaskList,
  TaskDrawer,
  pinFromMark,
  type TaskDraft,
  type TaskFilterState,
} from "./modules/Tasks";
import { NoteList } from "./modules/Notes";
import {
  ChatPanel,
  ConnectModelCard,
  DiffDrawer,
  useWorkspace as useChatWorkspace,
} from "./modules/Chat";
import chatStyles from "./modules/Chat/Chat.module.css";
import { hasAnyApiKey } from "@/utils/aiSettings";
import { isModelConnected } from "@/utils/modelConnected";
import { useProjects } from "./hooks/useProjects";
import { loadAgent } from "@/utils/loadAgent";
import { ProjectPicker } from "./modules/Projects";
import {
  CheckingKey,
  DemoSyncNotice,
  WrongKeyNotice,
} from "./modules/Demo";
import { SettingsDrawer, memberLabel } from "./modules/Settings";
import {
  PinMarkers,
  ContextOutline,
  ElementOutline,
  captureMark,
  hostElementAt,
  onCurrentSurface,
  resolveMarkSource,
  resolveAnchor,
} from "./modules/PinCapture";
import {
  CommentComposer,
  CommentFilters,
  CommentList,
  type CommentFilter,
  type CommentSort,
  CommentMarkers,
  commentAsChatSubject,
} from "./modules/Comments";
import { RecorderStrip, useStepRecorder } from "./modules/Recorder";
import { useScreenshot } from "./modules/Screenshot";
import { captureErrorMessage } from "@/capture/errors";
import { resolveJumpTarget } from "./modules/Tasks/utils/jumpToPin";
import { useTeams } from "./hooks/useTeams";
import type { Tab } from "./types";
import styles from "./DevScribeOverlay.module.css";

// The drawer's views, toggled from the row under the header.
const VIEWS: { key: Tab; label: string; Icon: LucideIcon }[] = [
  { key: "tasks", label: "Tasks", Icon: ListTodo },
  { key: "comments", label: "Comments", Icon: MessageCircle },
  { key: "notes", label: "Notes", Icon: StickyNote },
];

/**
 * The panel itself: chrome, tabs, and the wiring between the modules under
 * `modules/`.
 *
 * Everything with a lifecycle of its own — session data, the step recorder,
 * theme, persisted chrome — lives in a hook alongside the rules that
 * govern it. What is left here is the composition, plus the handful of rules
 * that only exist because two of those pieces meet (marking a task ends a
 * recording; closing the panel discards one; arming the recorder hands the page
 * back to the tester).
 */
export default function DevScribeOverlay({
  config,
  shadowRoot,
  container,
}: {
  config: ZidlConfig;
  shadowRoot: ShadowRoot;
  container: HTMLElement;
}) {
  const {
    open,
    setOpen,
    collapsed,
    setCollapsed,
    tab,
    setTab,
    tucked,
    setTucked,
    drawer,
    setDrawer,
    activeTaskId,
    setActiveTaskId,
  } = usePanelChrome();
  // Where the launcher sits while dismissed: sliver, fully off, or slid back in
  // by the bottom-right hot corner.
  const {
    phase: launcherPhase,
    animated: launcherAnimated,
    hotCorner,
  } = useLauncherReveal(tucked);
  // Shown by the ×, to explain the hot corner at the moment it becomes the only
  // way back. Never on touch, where the sliver stays put instead.
  const [tuckHint, setTuckHint] = useState(false);
  useEffect(() => {
    if (!tuckHint) return;
    const t = setTimeout(() => setTuckHint(false), TUCK_HINT_MS);
    return () => clearTimeout(t);
  }, [tuckHint]);
  // Nothing left to explain once the button is back on screen.
  useEffect(() => {
    if (!tucked || launcherPhase === "revealed") setTuckHint(false);
  }, [tucked, launcherPhase]);

  const [mode, setMode] = useThemeMode(shadowRoot);
  const [annotating, setAnnotating] = useState(false);
  // The toolbar Pin tool's style, from Settings: a dot, or the element outlined.
  // The chat's own button always selects.
  const [pinStyle, setPinStyleState] = useState<PinStyle>(
    () => readUiState().pinStyle,
  );
  const setPinStyle = (s: PinStyle) => {
    setPinStyleState(s);
    writeUiState({ pinStyle: s });
  };
  // Select style's hover preview: the box of the host element under the cursor.
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
  const hoverFrame = useRef(0);
  // What armed the capture layer, which decides where the pick goes: the toolbar
  // Pin tool and the task drawer's Pin element file a task ('pin'), the chat's
  // Select element puts it in the chat ('chat'), and Comment opens a comment.
  const [captureMode, setCaptureMode] = useState<"pin" | "comment" | "chat">(
    "pin",
  );
  useEffect(() => {
    if (!annotating) setCaptureMode("pin");
  }, [annotating]);
  // A comment pinned but not yet written: the composer card is open on it.
  const [commentMark, setCommentMark] = useState<ScreenMark | null>(null);
  // The comment opened from the list, whose hover card stays open.
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(
    null,
  );
  // A comment taken into the chat. Its thread is keyed on the comment id.
  const [chatCommentId, setChatCommentId] = useState<string | null>(null);
  // Bumped by Ask AI to focus the chat composer.
  const [chatFocus, setChatFocus] = useState(0);
  // A toolbar pin waiting in the task drawer to become a task.
  const [pendingMark, setPendingMark] = useState<ScreenMark | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  // A task being written from the panel rather than pinned from the page. It has
  // no mark, so it starts unpinned — the modal's Pin element button is what
  // gives it one.
  const [composing, setComposing] = useState(false);
  // A pin being captured FOR THE OPEN DRAFT, rather than for a new task. The
  // capture layer branches on this: without it, capture sets pendingMark and
  // stacks a second, empty modal on top of what the tester is writing.
  const [pinningDraft, setPinningDraft] = useState(false);
  const [draftMark, setDraftMark] = useState<ScreenMark | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(
    () => readActiveProject(),
  );
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // A changed file's diff, shown in the same slot as the other drawers.
  const [openDiff, setOpenDiff] = useState<{
    path: string;
    diff: string;
  } | null>(null);
  // Which section asked to be opened, so "Connect a model" lands on the model
  // controls rather than the top of the drawer.
  const [settingsFocus, setSettingsFocus] = useState<
    "model" | "identity" | null
  >(null);
  // One drawer at a time: they all dock in the same place beside the panel.
  const openSettings = (focus?: "model" | "identity") => {
    setSettingsOpen(true);
    setSettingsFocus(focus ?? null);
    setOpenDiff(null);
    closeTaskDrawer();
  };
  const viewDiff = (file: { path: string; diff: string }) => {
    setOpenDiff(file);
    setSettingsOpen(false);
    closeTaskDrawer();
  };
  // Selection expands a task's card to show its steps. It does not gate the
  // recorder strip, which is always on screen, nor the attach — marking a task
  // is what attaches a recording.
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  // Unsaved edits, by task id (a draft with no task yet is "new"). Held here so
  // switching tasks keeps each one's work; held in state, so a reload drops it.
  const [taskDrafts, setTaskDrafts] = useState<Record<string, TaskDraft>>({});
  const [taskFilters, setTaskFilters] =
    useState<TaskFilterState>(EMPTY_FILTERS);
  const [taskFiltersOpen, setTaskFiltersOpen] = useState(false);
  const [commentFilter, setCommentFilter] = useState<CommentFilter>("open");
  const [commentSort, setCommentSort] = useState<CommentSort>("activity");
  const [commentFiltersOpen, setCommentFiltersOpen] = useState(false);

  // The one call a key makes before it is trusted: entitlements, which also
  // says whether the server accepted it. Until it has, nothing else gets the
  // key, so a missing or wrong one never sends the board, teams, projects or
  // chat requests. No key at all (local mode) sends nothing.
  const entitlements = useEntitlements(config);
  const hasKey = Boolean(config.apiBase && config.zidlKey);
  // Dragged wider from its left edge; re-clamped when the window shrinks.
  const [storedWidth, setStoredWidth] = useState(() => readUiState().panelWidth);
  const [viewportW, setViewportW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const openWidth = clampPanelWidth(storedWidth, viewportW);
  const resizePanel = (next: number, commit: boolean) => {
    const w = clampPanelWidth(next, window.innerWidth);
    setStoredWidth(w);
    if (commit) writeUiState({ panelWidth: w });
    return w;
  };
  // A recording left on survives a reload of the tab, but only resumes with the
  // panel open: no wrapped fetch without its button on screen.
  useEffect(() => {
    if (open) resumeNetworkRecording(window, { ignore: [config.apiBase] });
  }, [open, config.apiBase]);
  const keyUsable =
    hasKey &&
    (entitlements.keyStatus === undefined ||
      entitlements.keyStatus === "valid" ||
      entitlements.keyStatus === "unreachable");
  const wrongKey = hasKey && entitlements.keyStatus === "invalid";
  const demo = !keyUsable;
  // Not local mode yet: a chat kept here now would be left behind once the key is accepted.
  const checkingKey = hasKey && entitlements.keyStatus === "checking";
  const zidlKey = keyUsable ? config.zidlKey : undefined;
  const [wrongKeyDismissed, setWrongKeyDismissed] = useState(false);
  // Remembered, so a demo visitor who closed it is not asked on every reload.
  const [demoSyncDismissed, setDemoSyncDismissed] = useState(
    () => readUiState().demoSyncDismissed,
  );

  const teams = useTeams({
    apiBase: config.apiBase,
    zidlKey,
  });

  // Which custom labels a task id resolves against. Everything downstream takes
  // this rather than reaching into `teams` for itself.
  const activeLabels = teams.labels;

  // Without a usable key the board is a local demo board: tasks, comments,
  // notes and drawings all work, saved in this browser only.
  const data = useBoardStore({
    apiBase: config.apiBase,
    zidlKey,
    project: activeProject,
    // Loading until the key is settled, or work would land on the wrong board.
    demo: demo && !checkingKey,
  });
  const recorder = useStepRecorder({
    onAttached: data.retry,
    saveTask: data.putTask,
  });

  // The task in the composer's chip. Chat runs against this task; nothing
  // else in the panel reads it.
  const activeTask = data.tasks.find((t) => t.id === activeTaskId) ?? null;
  const openTaskCount = data.tasks.filter((t) => t.status === "open").length;
  const openCommentCount = data.pinComments.filter((c) => !c.resolvedAt).length;
  const chatComment = chatCommentId
    ? (data.pinComments.find((c) => c.id === chatCommentId) ?? null)
    : null;
  // Memoized: ChatPanel's run hooks key their callbacks on this object.
  const chatSubject = useMemo(
    () => (chatComment ? commentAsChatSubject(chatComment) : null),
    [chatComment],
  );
  // A pin captured for the chat rather than the task modal. It becomes a real
  // task only once the reader sends a first message — see ensureTaskForChat.
  const [chipMark, setChipMark] = useState<ScreenMark | null>(null);
  // Bumped on every model save so ChatPanel's own copy of the settings — which
  // a Settings-dialog save does not touch directly — re-syncs with it.
  const [aiConfigVersion, setAiConfigVersion] = useState(0);
  const handleModelSaved = () => {
    const connected = hasAnyApiKey();
    setAiConfigVersion((v) => v + 1);
    // Bring the chat the reader just enabled forward.
    if (connected) setDrawer(false);
  };
  // Re-read on every model save, and whenever the drawer opens, so the badge
  // beside "AI model" reflects what is actually saved.
  const aiConnected = useMemo(
    () => isModelConnected(),
    [aiConfigVersion, settingsOpen],
  );
  // Work filed under nobody is work nobody can be asked about later, so the
  // first pin or comment of a visit sends the reader to the identity select.
  // Once a visit, and only where there is a name to pick: local mode has no
  // account behind it, and a team with no members offers nothing to choose.
  const askedWhoYouAre = useRef(false);
  const askWhoYouAre = () => {
    if (demo || teams.meId || askedWhoYouAre.current) return;
    if (!teams.available || teams.members.length === 0) return;
    askedWhoYouAre.current = true;
    openSettings("identity");
  };

  // Owned here, not in the picker: whether a capture may create a project
  // depends on this count, and that is asked with the panel closed.
  const projects = useProjects({ apiBase: config.apiBase, zidlKey, teamId: teams.teamId });
  // Raised when a capture has nowhere to go and the account has projects to
  // choose from. The write waits in queuedWrites; nothing is lost.
  const [projectPrompt, setProjectPrompt] = useState(false);
  // The first message in an empty account waits on a project being minted.
  const [creatingProject, setCreatingProject] = useState(false);
  // One grant for the whole panel: Settings grants it, the chat's agent uses it.
  // Chat with no usable key belongs to the one local project, whatever was open before.
  const chatProjectId = demo ? LOCAL_PROJECT_ID : (activeProject?.id ?? null);
  const chatWorkspace = useChatWorkspace(checkingKey ? null : chatProjectId, window, {
    confirmRemembered: demo,
  });
  // Memoized: the chat hooks reload whenever this object changes.
  const chatStore = useMemo(() => {
    if (checkingKey) return null;
    if (demo) return localChatStore();
    return config.apiBase && zidlKey && chatProjectId
      ? remoteChatStore({ apiBase: config.apiBase, zidlKey, projectId: chatProjectId })
      : null;
  }, [checkingKey, demo, config.apiBase, zidlKey, chatProjectId]);
  // The task-less chat the panel is on, per project; `_project` until New chat.
  const [chatThreads, setChatThreads] = useState(() => readUiState().chatThreads);
  const chatThreadId =
    (chatProjectId && chatThreads[chatProjectId]) || PROJECT_THREAD_ID;
  const openChatThread = (id: string) => {
    if (!chatProjectId) return;
    const next = { ...readUiState().chatThreads, [chatProjectId]: id };
    writeUiState({ chatThreads: next });
    setChatThreads(next);
    // A chat switched to is about nothing in particular until told otherwise.
    setChipMark(null);
    setActiveTaskId(null);
    setChatCommentId(null);
  };
  const startNewChat = () => openChatThread(newChatThreadId());
  const [chatRunning, setChatRunning] = useState(false);
  const loadChatAgent = useCallback(() => loadAgent(document), []);
  const chatAuthor = teams.members.find((m) => m.id === teams.meId);

  // With no project chosen, the first pin or note creates one named after the
  // host; its writes wait here until that new board has hydrated.
  const needsProject =
    !activeProject && Boolean(config.apiBase && zidlKey);
  const [createdProject, setCreatedProject] = useState<string | null>(null);
  const [createProjectFailed, setCreateProjectFailed] = useState(false);
  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;
  const latest = useRef({ data, recorder });
  latest.current = { data, recorder };
  type Write<T = unknown> = (l: typeof latest.current) => Promise<T>;
  // What actually happened to a write: 'ran' carries the write's own result
  // (which itself can still say "no-op", e.g. putTask's false — see below);
  // 'queued' means it will run once the board hydrates, so the caller cannot
  // know yet; 'failed' means project creation itself never happened.
  type AfterProjectResult<T> =
    | { status: "ran"; value: T }
    | { status: "queued" }
    | { status: "needs_project" }
    | { status: "failed" };
  const queuedWrites = useRef<Write[]>([]);
  const awaitingBoard = useRef(false);

  const afterProject = async <T,>(
    write: Write<T>,
  ): Promise<AfterProjectResult<T>> => {
    if (checkingKey) {
      awaitingBoard.current = true;
      queuedWrites.current.push(write as Write);
      return { status: "queued" };
    }
    // The demo board needs no project: it is local and already there.
    if (demo && !awaitingBoard.current)
      return { status: "ran", value: await write(latest.current) };
    if (activeProjectRef.current && !awaitingBoard.current) {
      return { status: "ran", value: await write(latest.current) };
    }
    if (!demo && !activeProjectRef.current) {
      // A listing that has not settled is not an empty account: creating on a
      // blip would leave a duplicate project behind every network hiccup.
      if (!projects.loaded) return { status: "failed" };
      // Only an account with no projects at all gets one made for it. With
      // projects to choose from, choosing is the reader's call.
      if (projects.projects.length > 0) {
        queuedWrites.current.push(write as Write);
        setProjectPrompt(true);
        if (!open) setPanelOpen(true);
        return { status: "needs_project" };
      }
      setCreatingProject(true);
      const p = await ensureProject({
        apiBase: config.apiBase!,
        zidlKey: zidlKey!,
        existing: null,
        href: window.location.href,
        teamId: teams.teamId,
      });
      setCreatingProject(false);
      if (!p) {
        setCreateProjectFailed(true);
        return { status: "failed" };
      }
      // Set before re-render so a second write in this burst can't create another.
      if (!activeProjectRef.current) {
        activeProjectRef.current = p;
        awaitingBoard.current = true;
        writeActiveProject(p);
        setActiveProject(p);
        setCreatedProject(p.name);
        setCreateProjectFailed(false);
      }
    }
    queuedWrites.current.push(write as Write);
    return { status: "queued" };
  };

  useEffect(() => {
    if (!awaitingBoard.current || data.status !== "ready") return;
    if (!demo && !activeProject) return;
    awaitingBoard.current = false;
    const writes = queuedWrites.current.splice(0);
    void (async () => {
      for (const w of writes) await w(latest.current);
    })();
  }, [data.status, activeProject, demo]);

  // Work saved while the key was being checked, on an account with no project
  // chosen: send it back through, so it makes or asks for one.
  useEffect(() => {
    if (!awaitingBoard.current || demo || activeProject || !projects.loaded)
      return;
    awaitingBoard.current = false;
    const writes = queuedWrites.current.splice(0);
    void (async () => {
      for (const w of writes) await afterProject(w);
    })();
  }, [demo, activeProject, projects.loaded]);

  // A task id can outlive its task: an optimistic write later rolled back by
  // `write()`'s own failure handling, or (surviving a reload via
  // usePanelChrome's persistence) one that was deleted or never really saved.
  // Once the board has stayed ready for a moment and it's still nowhere to be
  // found, drop the id rather than leaving the chat wedged on a task that will
  // never resolve. The delay gives a just-queued creation (see afterProject,
  // which lands within one render of the board turning ready) room to land
  // first, so it is never caught by this.
  useEffect(() => {
    if (data.status !== "ready" || !activeTaskId) return;
    if (data.tasks.some((t) => t.id === activeTaskId)) return;
    const timer = setTimeout(() => {
      setActiveTaskId((current) => (current === activeTaskId ? null : current));
    }, 3000);
    return () => clearTimeout(timer);
  }, [data.status, data.tasks, activeTaskId, setActiveTaskId]);

  const route = useHostRoute(window);
  // Marks are scoped to route + view context. A modal opening does not change
  // the URL, so without this a base-page pin or annotation would keep rendering
  // on top of whatever modal is now covering it.
  const viewContext = useViewContext(window);

  // An un-hydrated board has nowhere to put a pin or an annotation,
  // so capture is gated on it here too — the one place that decides "can capture".
  // Pins wait for a missing project (see afterProject); drawings have nowhere to queue.
  const boardReady = data.status === "ready";
  const can = {
    annotate: boardReady && entitlements.features.includes("annotate"),
    pinBug:
      (boardReady || needsProject) && entitlements.features.includes("pin-bug"),
  };
  const boardNotReadyHint =
    data.status === "loading"
      ? "Loading the board…"
      : data.status === "error"
        ? (data.error ?? "Could not load the board")
        : null;
  const pinBugHint =
    (needsProject ? null : boardNotReadyHint) ??
    "Pin bug is not included in your plan";
  const annotateHint = needsProject
    ? "Pin a task or add a note first to create a project"
    : (boardNotReadyHint ??
      "Annotation is not included in your plan");

  // Queued strokes belong to the board they were drawn on, so they flush
  // before a switch rather than get filed against the next project or team.
  // Set before the flush, so the old list is gone the moment a switch starts.
  const [switching, setSwitching] = useState(false);
  const selectProject = async (p: ProjectSummary) => {
    setSwitching(true);
    try {
      await data.flushDrawings();
    } finally {
      writeActiveProject(p);
      setActiveProject(p);
      // Answered. The writes it was holding replay once the board hydrates.
      setProjectPrompt(false);
      setSwitching(false);
    }
  };
  const selectTeam = async (id: string) => {
    setSwitching(true);
    try {
      await data.flushDrawings();
    } finally {
      // Same rule as ProjectPicker's, applied now rather than a render later.
      const held = activeProjectRef.current;
      if (held?.teamId && held.teamId !== id) {
        writeActiveProject(null);
        setActiveProject(null);
      }
      teams.setTeamId(id);
      setSwitching(false);
    }
  };
  // The lists show a spinner until this project's board is in hand.
  const boardLoading =
    switching ||
    ((demo || Boolean(activeProject)) &&
      !data.loaded &&
      data.status !== "error");

  // One screenshot at a time, shared by the toolbar, the task drawer and the chat.
  const screenshot = useScreenshot({ container });
  // A toolbar screenshot taken while the task drawer is already open lands in it.
  // Tagged with the drawer it was taken for, so switching tasks with the
  // drawer open cannot hand it to the next one.
  const [drawerImage, setDrawerImage] = useState<{
    dataUrl: string;
    id: number;
    key: string;
  } | null>(null);
  const draftKeyRef = useRef("new");
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const taskDrawerOpenRef = useRef(false);

  const {
    containerRef,
    drawing,
    interacting,
    hidden,
    toggleDrawing,
    enterInteracting,
    loadError,
  } = useDrawLayer({
    shadowRoot,
    route,
    viewContext,
    pinStyle,
    // Pressing a tool arms it, or disarms it when it is the one armed; the other
    // tool hands over. `false` is Esc.
    onPinBug: (pressed) => {
      if (!pressed) return setAnnotating(false);
      const armed = annotating && captureMode === "pin";
      // A toolbar press is a new capture, so it ends one made for a task draft.
      setPinningDraft(false);
      setAnnotating(!armed);
      setCaptureMode("pin");
    },
    onComment: () => {
      const armed = annotating && captureMode === "comment";
      setPinningDraft(false);
      setAnnotating(!armed);
      if (!armed) setCaptureMode("comment");
    },
    // Opens a new task with the screenshot attached, or adds it to the one open.
    onScreenshot: () => {
      setAnnotating(false);
      setPinningDraft(false);
      setScreenshotError(null);
      screenshot.take().then(
        (shot) => {
          if (!shot) return;
          // Handed over rather than seeded as a draft: a draft overrides the
          // drawer's defaults, the assignee among them.
          setDrawerImage({
            dataUrl: shot.dataUrl,
            id: Date.now(),
            key: taskDrawerOpenRef.current ? draftKeyRef.current : "new",
          });
          if (!taskDrawerOpenRef.current) setComposing(true);
        },
        (e) => {
          setScreenshotError(captureErrorMessage(e));
          setOpen(true);
        },
      );
    },
    annotating,
    pinBugLocked: !can.pinBug,
    pinBugHint,
    scenesReady: data.status === "ready",
    drawingIdFor: data.drawingIdFor,
    onSaveDrawing: data.saveDrawing,
    sceneFor: data.sceneFor,
  });

  // Jump to where a task was pinned. The pin's own href is used when it has one,
  // so the exact record opens rather than the screen's default — see
  // resolveJumpTarget for the fallbacks.
  //
  // The highlight has to survive the navigation, which is a full document load,
  // so the id goes through sessionStorage rather than state.
  const handleJumpToPin = (task: Task) => {
    const target = resolveJumpTarget(task);
    if (!target) return;
    rememberFocusedPin(task.id);
    window.location.assign(target.url);
  };

  const startRecording = () => {
    // Draw mode makes the canvas swallow host clicks. A recording taken under it
    // would capture nothing, so arming the recorder also hands the page back to
    // the tester — you record by using the app, not by drawing on it.
    enterInteracting();
    recorder.start();
  };

  const onCaptureClick = useCallback(
    (e: React.MouseEvent) => {
      const mark = captureMark(document, e.clientX, e.clientY, {
        commit: config.commit,
        route,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
      });
      setAnnotating(false);
      if (captureMode === "comment" && !pinningDraft) {
        setCommentMark(mark);
        resolveMarkSource(mark).then((resolved) => {
          if (resolved !== mark)
            setCommentMark((m) => (m === mark ? resolved : m));
        });
        return;
      }
      if (pinningDraft) {
        setPinningDraft(false);
        setDraftMark(mark);
        resolveMarkSource(mark).then((resolved) => {
          if (resolved !== mark)
            setDraftMark((m) => (m === mark ? resolved : m));
        });
        return;
      }
      // Picked from the chat: the element becomes the chat's context, replacing
      // whatever it was about. The task is filed with the first message
      // (ensureTaskForChat).
      if (captureMode === "chat") {
        setChipMark(mark);
        setActiveTaskId(null);
        setChatCommentId(null);
        setDrawer(false);
        resolveMarkSource(mark).then((resolved) => {
          if (resolved !== mark)
            setChipMark((m) => (m === mark ? resolved : m));
        });
        return;
      }
      // The toolbar's Pin / Select element always files a task: the drawer opens on it.
      setPendingMark(mark);
      setOpen(true);
      // Under React 19 the file is only knowable after a source-map fetch, so
      // the drawer opens on what we had synchronously and the path arrives a
      // moment later. Guarded on identity: a tester who pins again before the
      // lookup lands must not have the older answer overwrite the newer mark.
      resolveMarkSource(mark).then((resolved) => {
        if (resolved !== mark)
          setPendingMark((m) => (m === mark ? resolved : m));
      });
    },
    [
      config.commit,
      route,
      setOpen,
      setDrawer,
      setActiveTaskId,
      pinningDraft,
      captureMode,
    ],
  );

  // Escape gives the draft back rather than abandoning it. Only while pinning
  // for a draft — the toolbar tool's own cancel is unchanged.
  useEffect(() => {
    if (!pinningDraft) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPinningDraft(false);
      setAnnotating(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinningDraft]);

  const handleSaveTask = async (task: Task) => {
    // Marking a task is what ends a recording: it stops the recorder and attaches
    // the buffer to that task in one move. Scoped to a NEWLY PINNED task — editing
    // an existing task's title mid-session must not silently consume the take.
    // A pin arrives as pendingMark from the toolbar, or as draftMark from the
    // drawer's Pin element button. Only the create paths count: draftMark is also
    // how an EXISTING task is re-pinned, and that is an edit — counting it would
    // let re-pinning an old task swallow the take.
    const isNewlyPinned =
      pendingMark !== null || (draftMark !== null && editingTask === null);
    const attaching = isNewlyPinned && recorder.isArmed();
    await afterProject((l) => l.data.putTask(task));
    setPendingMark(null);
    setEditingTask(null);
    setComposing(false);
    setDraftMark(null);
    dropDraft(task.id);
    dropDraft("new");
    setTab("tasks");
    setDrawer(true);
    // Selecting the task you just pinned is exactly the moment you want to say
    // "here is how I got here".
    setSelectedTaskId(task.id);
    if (attaching) await afterProject((l) => l.recorder.attachTo(task));
    // Only a new pin: renaming a task you filed last week is not the moment.
    if (isNewlyPinned) askWhoYouAre();
  };

  // Written straight through, not held in the modal's form state: a comment is
  // posted, not drafted, so Cancel must not take it back.
  const handleAddComment = async (text: string) => {
    if (!editingTask) return;
    const me = teams.members.find((m) => m.id === teams.meId);
    const comment = {
      id: newId(),
      text,
      ...(teams.meId ? { authorId: teams.meId } : {}),
      ...(me ? { authorName: memberLabel(me) } : {}),
      createdAt: Date.now(),
    };
    const next = {
      ...editingTask,
      comments: [...(editingTask.comments ?? []), comment],
      updatedAt: Date.now(),
    };
    await data.putTask(next);
    setEditingTask(next);
    // Settings docks where the task drawer is, so this swaps the open task out
    // — bounded to once a visit, and the comment is already written.
    askWhoYouAre();
  };

  // The drawer holds its own copy of the task: without this its next Save would
  // write the deleted step back.
  const handleDeleteStep = (taskId: string, stepId: string) => {
    void data.deleteStep(taskId, stepId);
    setEditingTask((prev) =>
      prev?.id === taskId
        ? { ...prev, steps: prev.steps?.filter((s) => s.id !== stepId) }
        : prev,
    );
  };

  // Selection follows the drawer: the open task is what a recording attaches
  // to, so closing the drawer leaves nothing selected.
  const closeTaskDrawer = () => {
    setPendingMark(null);
    setEditingTask(null);
    setComposing(false);
    setDraftMark(null);
    setSelectedTaskId(null);
  };

  // Closing is the one discard: the draft goes with the drawer.
  const discardTaskDrawer = () => {
    dropDraft(draftKey);
    closeTaskDrawer();
  };

  const handleDeleteTask = async (id: string) => {
    closeTaskDrawer();
    // Otherwise the strip stays on screen advertising "Attach N steps" for a
    // task that no longer exists, and clicking it silently does nothing.
    setSelectedTaskId((prev) => (prev === id ? null : prev));
    await data.deleteTask(id);
  };

  const draftKey = editingTask?.id ?? "new";
  draftKeyRef.current = draftKey;
  const setDraft = (key: string, draft: TaskDraft) =>
    setTaskDrafts((prev) => ({ ...prev, [key]: draft }));
  const dropDraft = (key: string) =>
    setTaskDrafts((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _gone, ...rest } = prev;
      return rest;
    });

  // A card opens its task in the drawer, and selects it: the selected task is
  // what a recording attaches to, so the open one is the natural target. Opening
  // another task simply replaces the one in the drawer — each keeps its draft.
  const handleSelectTask = (id: string) => {
    if (editingTask?.id === id) {
      closeTaskDrawer();
      return;
    }
    const task = data.tasks.find((t) => t.id === id);
    if (!task) return;
    setSettingsOpen(false);
    setOpenDiff(null);
    setEditingTask(task);
    setSelectedTaskId(id);
  };

  // Picking an element (Pin / Select, from the toolbar, the chat or a task draft)
  // hides the panel, its drawers and comment bubbles so every host element can
  // be seen and clicked. Hidden, not unmounted: a running chat or a half-typed
  // draft is still there when the pick lands. The toolbar stays.
  const revealHost = annotating && captureMode !== "comment";
  // A selected pin the panel covers can be looked at by stepping the panel aside.
  const getOccluders = useCallback(() => occluderRects(container), [container]);
  const peek = usePanelPeek(container, selectedTaskId);
  // Whether the selected task's pin is covered, mirrored into its drawer.
  const [pinCovered, setPinCovered] = useState(false);
  useEffect(() => {
    container.classList.toggle("zidl-revealing", revealHost);
    return () => container.classList.remove("zidl-revealing");
  }, [container, revealHost]);

  const taskDrawerOpen =
    pendingMark !== null || editingTask !== null || composing;
  taskDrawerOpenRef.current = taskDrawerOpen;
  // Spent once the drawer it was for has closed.
  useEffect(() => {
    if (!taskDrawerOpen) setDrawerImage(null);
  }, [taskDrawerOpen]);
  // Hovering previews the element a click would pick: always for the chat's
  // Select element, and for the toolbar tool (or a draft's pin) in Select style.
  const selecting =
    annotating &&
    (captureMode === "chat" ||
      (captureMode === "pin" && pinStyle === "select"));
  useEffect(() => {
    if (!selecting) setHoverRect(null);
  }, [selecting]);
  // The element the chat is about, when it sits on this surface.
  const contextPin = chipMark
    ? (chipMark.route ?? route) === route &&
      (chipMark.viewContext ?? "") === viewContext
      ? pinFromMark(chipMark)
      : null
    : activeTask && onCurrentSurface(activeTask, route, viewContext)
      ? activeTask.pin!
      : null;
  const interactActive = drawing && interacting;
  const panelWidth = collapsed ? 48 : openWidth;
  const settingsShown = open && settingsOpen;
  const diffShown = open && openDiff !== null;
  // Room the centred toolbar leaves on the right: the expanded panel's width
  // plus an 8px gap, collapsed or not, so collapsing and expanding never move
  // the toolbar (a dragged one included, since its drag is an offset from this
  // centre). The settings drawer floats over the page and never moves it.
  const panelInset = !open ? 0 : openWidth + 8;
  // Draw mode (drawing, not browsing the page) gets the Figma-style cursor over
  // the canvas; DRAW_CURSOR_CLASS on the draw layer gates the rule below.
  const drawCursorActive = drawing && !interacting;

  useEffect(() => {
    injectDrawCursor(shadowRoot);
  }, [shadowRoot]);

  // The Zidl FAB is the master switch: opening the panel also activates the
  // drawing toolbar, closing it puts the toolbar away — keeping the two in sync.
  const setPanelOpen = (next: boolean) => {
    // Closing the panel ends the take. The strip lives with the toolbar, so a
    // recording left running here would keep capturing with no visible control
    // and no way to stop it — closing is read as abandoning it, and abandoning
    // discards, exactly like the strip's stop button.
    if (!next && recorder.state !== "idle") void recorder.stop();
    if (!next) setSettingsOpen(false);
    // Same rule for the network recording: no wrapped fetch without its button on screen.
    if (!next) stopNetworkRecording();
    // An ask the reader walked away from should not come back ringed.
    if (!next) setProjectPrompt(false);
    setOpen(next);
    // Mounts on the feature alone, not board readiness: the toolbar hosts Pin bug.
    // useDrawLayer keeps the canvas inert until scenesReady.
    const shouldDraw = next && entitlements.features.includes("annotate");
    if (shouldDraw !== drawing) toggleDrawing();
  };

  // The first message in a pin's conversation is what files the task. Reuses
  // the recorder rule that marking a task ends a take (see handleSaveTask).
  const ensureTaskForChat = async (
    firstMessage: string,
  ): Promise<Task | null> => {
    if (activeTask) return activeTask;
    const mark = chipMark;
    if (!mark) return null;
    const attaching = recorder.isArmed();
    const task = createTask({
      route: mark.route ?? route,
      title: firstMessage.slice(0, 80),
      pin: pinFromMark(mark),
    });
    const saved = await afterProject((l) => l.data.putTask(task));
    // 'failed' (no project at all) and an honest 'ran' no-op (board not ready)
    // are both reported now, not silently treated as success — the caller
    // (ChatPanel) needs to know this task never happened. 'queued' means the
    // board just hasn't hydrated yet; ChatPanel's own bounded wait covers that.
    if (
      saved.status === "failed" ||
      (saved.status === "ran" && saved.value === false)
    )
      return null;
    if (attaching) await afterProject((l) => l.recorder.attachTo(task));
    setChipMark(null);
    setActiveTaskId(task.id);
    return task;
  };

  const saveComment = async (text: string, mentionIds: string[]) => {
    const mark = commentMark;
    if (!mark) return;
    setCommentMark(null);
    const comment = createPinComment({
      route: mark.route ?? route,
      pin: pinFromMark(mark),
      text,
      authorId: teams.meId ?? undefined,
      authorName: chatAuthor ? memberLabel(chatAuthor) : undefined,
      mentionIds,
    });
    await afterProject((l) => l.data.putPinComment(comment));
    askWhoYouAre();
  };

  const replyToComment = (
    c: PinComment,
    text: string,
    mentionIds: string[],
  ) => {
    const reply = {
      id: newId(),
      text,
      ...(teams.meId ? { authorId: teams.meId } : {}),
      ...(chatAuthor ? { authorName: memberLabel(chatAuthor) } : {}),
      ...(mentionIds.length ? { mentionIds } : {}),
      createdAt: Date.now(),
    };
    void data.putPinComment({
      ...c,
      replies: [...(c.replies ?? []), reply],
      updatedAt: Date.now(),
    });
    askWhoYouAre();
  };

  const toggleCommentResolved = (c: PinComment) => {
    const { resolvedAt, ...rest } = c;
    void data.putPinComment({
      ...rest,
      ...(resolvedAt ? {} : { resolvedAt: Date.now() }),
      updatedAt: Date.now(),
    });
    if (!resolvedAt && selectedCommentId === c.id) setSelectedCommentId(null);
  };

  const deleteComment = (c: PinComment) => {
    if (chatCommentId === c.id) setChatCommentId(null);
    if (selectedCommentId === c.id) setSelectedCommentId(null);
    void data.deletePinComment(c.id);
  };

  // Selecting opens its card on the page; one pinned elsewhere is navigated to.
  const selectComment = (c: PinComment) => {
    if (c.route === route && (c.pin.viewContext ?? "") === viewContext) {
      resolveAnchor(c.pin)?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      setSelectedCommentId(c.id);
      return;
    }
    const target = resolveJumpTarget(commentAsChatSubject(c));
    if (target) window.location.assign(target.url);
  };

  const focusChat = () => {
    setDrawer(false);
    setCollapsed(false);
    setChatFocus((n) => n + 1);
  };

  const askAiAboutComment = (c: PinComment) => {
    setChipMark(null);
    setActiveTaskId(null);
    setChatCommentId(c.id);
    setSelectedCommentId(null);
    focusChat();
  };

  const askAiAboutTask = (t: Task) => {
    setChipMark(null);
    setChatCommentId(null);
    setActiveTaskId(t.id);
    closeTaskDrawer();
    focusChat();
  };

  return (
    <AntdProvider shadowRoot={shadowRoot} container={container} mode={mode}>
      {/* Test seam: mirrors gating state so overlay tests can assert it — there is no
          real Excalidraw toolbar mounted in jsdom. Kept intentionally. */}
      <div
        data-testid="zidl-gating"
        title={annotateHint}
        data-pinbug-locked={String(!can.pinBug)}
        data-annotate-locked={String(!can.annotate)}
        data-board-status={data.status}
        style={{ display: "none" }}
      />
      {open && (
        <PinMarkers
          tasks={data.tasks}
          route={route}
          viewContext={viewContext}
          labels={activeLabels}
          selectedId={selectedTaskId}
          pinStyle={pinStyle}
          occluders={getOccluders}
          peeking={peek.peeking}
          onCoveredChange={setPinCovered}
        />
      )}
      {open && contextPin && <ContextOutline pin={contextPin} />}
      {/* The strip rides with the drawing toolbar it docks under: showing it
          while there is no toolbar leaves it floating with nothing to anchor to.
          Capture is unaffected — a recording started here keeps running while
          the toolbar is away, and marking a task still attaches it. */}
      {drawing && (
        <RecorderStrip
          shadowRoot={shadowRoot}
          state={recorder.state}
          count={recorder.bufferedSteps.length}
          onStart={startRecording}
          onPause={() => recorder.togglePause(true)}
          onResume={() => recorder.togglePause(false)}
          onStop={recorder.stop}
        />
      )}
      {open && (
        <CommentMarkers
          comments={data.pinComments}
          route={route}
          viewContext={viewContext}
          members={teams.members}
          selectedId={selectedCommentId}
          onClearSelection={() => setSelectedCommentId(null)}
          onReply={replyToComment}
          onToggleResolved={toggleCommentResolved}
          onDelete={deleteComment}
          onAskAi={askAiAboutComment}
        />
      )}
      {commentMark && (
        <CommentComposer
          x={commentMark.x}
          y={commentMark.y}
          members={teams.members}
          authorId={teams.meId ?? undefined}
          authorName={chatAuthor ? memberLabel(chatAuthor) : undefined}
          onSave={(text, ids) => void saveComment(text, ids)}
          onCancel={() => setCommentMark(null)}
        />
      )}
      {annotating && (
        <div
          className={`${styles.captureLayer}${captureMode === "comment" && !pinningDraft ? ` ${styles.captureLayerComment}` : selecting ? ` ${styles.captureLayerSelect}` : ""}`}
          data-testid="zidl-capture"
          data-capture-mode={
            captureMode === "comment" && !pinningDraft
              ? "comment"
              : selecting
                ? "select"
                : "pin"
          }
          onClick={onCaptureClick}
          onMouseMove={
            selecting
              ? (e) => {
                  const { clientX: x, clientY: y } = e;
                  cancelAnimationFrame(hoverFrame.current);
                  hoverFrame.current = requestAnimationFrame(() => {
                    const el = hostElementAt(document, x, y);
                    setHoverRect(el ? el.getBoundingClientRect() : null);
                  });
                }
              : undefined
          }
          onMouseLeave={() => setHoverRect(null)}
        >
          {selecting && hoverRect && (
            <ElementOutline
              rect={hoverRect}
              filled
              testId="zidl-select-preview"
            />
          )}
        </div>
      )}
      <div
        ref={containerRef}
        className={`${styles.drawLayer}${interacting ? " zidl-interacting" : ""}${hidden ? " zidl-hidden" : ""}${annotating ? " zidl-pinning" : ""}${annotating && captureMode === "comment" ? " zidl-commenting" : ""}${drawCursorActive ? ` ${DRAW_CURSOR_CLASS}` : ""}`}
        style={
          {
            visibility: drawing ? "visible" : "hidden",
            pointerEvents:
              drawing && !interacting && !annotating ? "auto" : "none",
            // Level with the capture layer and after it, so the toolbar stays
            // usable while a pin or comment is armed. See .zidl-pinning.
            zIndex: annotating ? 2147480001 : undefined,
            "--zidl-panel-inset": `${panelInset}px`,
          } as React.CSSProperties
        }
        data-testid="zidl-draw-layer"
      />

      {!open && (
        <div
          className={`${styles.toggle}${launcherAnimated ? ` ${styles.animated}` : ""}${tucked ? ` ${styles.tucked} ${styles[launcherPhase]}` : ""}`}
          data-testid="zidl-launcher"
          data-launcher-phase={tucked ? launcherPhase : "open"}
        >
          <DevScribeButton
            aria-label={tucked ? "Show Zidl" : "Zidl"}
            onClick={() => {
              // Whether it was tucked or not, the click means "I want the
              // panel" — untucking to a button that then needs a second click
              // is a step nobody asked for.
              setTucked(false);
              setPanelOpen(true);
            }}
          />
          {!tucked && (
            <button
              type="button"
              className={styles.tuckBtn}
              aria-label="Hide Zidl"
              onClick={(e) => {
                e.stopPropagation();
                setTucked(true);
                setTuckHint(hotCorner);
              }}
            >
              <X size={12} strokeWidth={2.5} />
            </button>
          )}
        </div>
      )}

      {!open && tuckHint && (
        <div
          className={styles.tuckHint}
          role="status"
          data-testid="zidl-tuck-hint"
        >
          Hover the bottom-right corner for a second to bring Zidl back.
        </div>
      )}

      {open && collapsed && (
        <PanelRail
          active={drawer ? tab : "chat"}
          openTaskCount={openTaskCount}
          openCommentCount={openCommentCount}
          onExpand={() => setCollapsed(false)}
          onPick={(key) => {
            if (key === "chat") setDrawer(false);
            else {
              setTab(key);
              setDrawer(true);
              setSettingsOpen(false);
            }
            setCollapsed(false);
          }}
        />
      )}

      {open && !collapsed && (
        <aside
          className={styles.panel}
          style={{ width: openWidth }}
          data-zidl-chrome
          data-zidl-occluder
        >
          <PanelResizeHandle width={openWidth} onResize={resizePanel} />
          <div className={styles.header}>
            <Wordmark height={12} />
            <Space size={2}>
              <Tooltip title="Settings">
                <Button
                  type="text"
                  size="small"
                  aria-label="Settings"
                  aria-pressed={settingsShown}
                  icon={<SettingsIcon size={15} />}
                  onClick={() =>
                    settingsOpen ? setSettingsOpen(false) : openSettings()
                  }
                />
              </Tooltip>
              <Tooltip title="Collapse to icons">
                <Button
                  type="text"
                  size="small"
                  aria-label="Collapse panel"
                  icon={<PanelRightClose size={15} />}
                  onClick={() => setCollapsed(true)}
                />
              </Tooltip>
              <Button
                type="text"
                size="small"
                aria-label="Close panel"
                icon={<X size={15} />}
                onClick={() => setPanelOpen(false)}
              />
            </Space>
          </div>

          {projectPrompt && (
            <div className={styles.projectAsk}>Pick a project to save this to, or create one.</div>
          )}
          <div className={styles.subheader}>
            {demo && !checkingKey ? (
              <Typography.Text strong style={{ fontSize: 13, padding: "0 8px" }} data-testid="zidl-local-project">
                Local project
              </Typography.Text>
            ) : (
              <ProjectPicker
                apiBase={config.apiBase}
                zidlKey={zidlKey}
                teamId={teams.teamId}
                projects={projects.projects}
                onProjectsChanged={projects.refresh}
                asking={projectPrompt}
                active={activeProject}
                onActiveChange={(p) => void selectProject(p)}
                onActiveCleared={() => {
                  writeActiveProject(null);
                  setActiveProject(null);
                }}
                onDeleted={(p) => {
                  if (activeProject?.id !== p.id) return;
                  writeActiveProject(null);
                  setActiveProject(null);
                }}
                onRenamed={(p) => {
                  // Same project, so only the name on the held copy changes.
                  if (activeProject?.id !== p.id) return;
                  writeActiveProject(p);
                  setActiveProject(p);
                }}
                createOpen={projectModalOpen}
                onCreateOpenChange={setProjectModalOpen}
              />
            )}
            <div className={styles.viewToggles}>
              {/* In the chat, + starts a new chat. No project yet, no threads. */}
              {!drawer && chatStore ? (
                <>
                  <Tooltip title="New chat">
                    <button
                      type="button"
                      aria-label="New chat"
                      className={styles.viewToggle}
                      disabled={chatRunning}
                      onClick={startNewChat}
                    >
                      <Plus size={16} />
                    </button>
                  </Tooltip>
                  <PastChats
                    store={chatStore}
                    currentId={activeTask || chatSubject ? null : chatThreadId}
                    disabled={chatRunning}
                    className={styles.viewToggle}
                    onPick={openChatThread}
                  />
                </>
              ) : (
                <Tooltip title="New task">
                  <button
                    type="button"
                    aria-label="New task"
                    className={styles.viewToggle}
                    onClick={() => setComposing(true)}
                  >
                    <Plus size={16} />
                  </button>
                </Tooltip>
              )}
              {drawer && tab === "tasks" && (
                <TaskFilters
                  value={taskFilters}
                  onChange={setTaskFilters}
                  labels={activeLabels}
                  open={taskFiltersOpen}
                  onOpenChange={setTaskFiltersOpen}
                  meId={teams.meId}
                />
              )}
              {drawer && tab === "comments" && (
                <CommentFilters
                  value={commentFilter}
                  onChange={setCommentFilter}
                  open={commentFiltersOpen}
                  onOpenChange={setCommentFiltersOpen}
                  meId={teams.meId}
                  sort={commentSort}
                  onSortChange={setCommentSort}
                />
              )}
              <span className={styles.toggleDivider} />
              {/* The chat is its own view, not the way back from a tab. */}
              <Tooltip title="AI chat">
                <button
                  type="button"
                  aria-label="AI chat"
                  aria-pressed={!drawer}
                  className={`${styles.viewToggle} ${styles.aiToggle}${!drawer ? ` ${styles.aiToggleOn}` : ""}`}
                  onClick={() => setDrawer(false)}
                >
                  <span className={styles.spark} aria-hidden>
                    ✦
                  </span>
                </button>
              </Tooltip>
              {VIEWS.map(({ key, label, Icon }) => {
                const on = drawer && tab === key;
                const count =
                  key === "tasks"
                    ? openTaskCount
                    : key === "comments"
                      ? openCommentCount
                      : 0;
                return (
                  // <Tooltip key={key} title={label}>
                  <button
                    type="button"
                    aria-label={label}
                    aria-pressed={on}
                    className={`${styles.viewToggle}${on ? ` ${styles.viewToggleOn}` : ""}`}
                    onClick={() => {
                      setTab(key);
                      setDrawer(true);
                      setSettingsOpen(false);
                    }}
                  >
                    <Icon size={15} />
                    {count > 0 && !on && (
                      <span className={styles.viewCount}>{count}</span>
                    )}
                  </button>
                  // </Tooltip>
                );
              })}
            </div>
          </div>

          {/* <div className={styles.actions}>
            <Button
              type={annotating ? 'primary' : 'default'}
              icon={<ListTodo size={15} />}
              onClick={() => setAnnotating((a) => !a)}
            >
              {annotating ? 'Cancel pin' : 'Pin task'}
            </Button>
            <Button
              type={interactActive ? 'primary' : 'default'}
              icon={drawing ? <SquarePen size={15} /> : <PenTool size={15} />}
              onClick={toggleDrawing}
            >
              {drawing ? 'Hide toolbar' : 'Show toolbar'}
            </Button>
            {loadError && (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                Drawing unavailable
              </Typography.Text>
            )}
          </div> */}

          {wrongKey && !wrongKeyDismissed && (
            <div style={{ padding: "10px 14px 0" }}>
              <WrongKeyNotice
                onClose={() => setWrongKeyDismissed(true)} />
            </div>
          )}
          {!demo && data.status === "error" && (
            <div style={{ padding: "10px 14px 0" }}>
              <Alert
                type="warning"
                showIcon
                title={data.error ?? "Could not load the board"}
                action={
                  <Button size="small" onClick={() => void data.retry()}>
                    Retry
                  </Button>
                }
              />
            </div>
          )}
          {data.status === "ready" && data.error && (
            <div style={{ padding: "10px 14px 0" }}>
              <Alert type="error" showIcon title={data.error} />
            </div>
          )}

          {createdProject && (
            <div style={{ padding: "10px 14px 0" }}>
              <Alert
                type="info"
                showIcon
                closable
                title={`Created project ${createdProject}`}
                onClose={() => setCreatedProject(null)}
              />
            </div>
          )}
          {screenshotError && (
            <div style={{ padding: "10px 14px 0" }}>
              <Alert
                type="error"
                showIcon
                closable
                title={screenshotError}
                onClose={() => setScreenshotError(null)}
              />
            </div>
          )}
          {createProjectFailed && (
            <div style={{ padding: "10px 14px 0" }}>
              <Alert
                type="error"
                showIcon
                closable
                title="Could not create a project"
                onClose={() => setCreateProjectFailed(false)}
              />
            </div>
          )}

          <div className={chatStyles.body}>
            {/* Kept mounted while the drawer covers it (the drawer overlays
                rather than replaces it — see .drawer in Chat.module.css), so
                a running agent and a half-typed draft both survive opening
                the task list. quickPicks is emptied instead: ChatPanel's own
                EmptyState would otherwise put every open task's title in the
                DOM a second time, next to the drawer's TaskList. */}
            {checkingKey ? (
              <CheckingKey />
            ) : (
              <ChatPanel
                onScreenshot={screenshot.take}
                creatingProject={creatingProject}
                apiBase={config.apiBase}
                store={chatStore}
                task={activeTask ?? chatSubject}
                chatThreadId={chatThreadId}
                onRunningChange={setChatRunning}
                pickedPin={
                  !activeTask && !chatSubject && chipMark
                    ? pinFromMark(chipMark)
                    : null
                }
                chipLabel={
                  activeTask
                    ? activeTask.title || "Untitled task"
                    : chatComment
                      ? `Comment: ${chatComment.text}`
                      : chipMark
                        ? "New pin"
                        : null
                }
                onClearChip={() => {
                  setChipMark(null);
                  setActiveTaskId(null);
                  setChatCommentId(null);
                }}
                quickPicks={
                  drawer ? [] : data.tasks.filter((t) => t.status === "open")
                }
                onPickTask={(task) => {
                  setChipMark(null);
                  setChatCommentId(null);
                  setActiveTaskId(task.id);
                  setDrawer(false);
                }}
                ensureTask={ensureTaskForChat}
                authorId={teams.meId ?? undefined}
                authorName={chatAuthor ? memberLabel(chatAuthor) : undefined}
                onOpenSettings={openSettings}
                onPin={
                  can.pinBug
                    ? () => {
                        setPinningDraft(false);
                        setCaptureMode("chat");
                        setAnnotating(true);
                      }
                    : undefined
                }
                onViewDiff={viewDiff}
                configVersion={aiConfigVersion}
                focusSignal={chatFocus}
                workspace={chatWorkspace}
                taskLabel={(id) =>
                  data.tasks.find((t) => t.id === id)?.title ||
                  data.pinComments.find((c) => c.id === id)?.text
                }
              />
            )}

            {drawer && (
              <div className={chatStyles.drawer}>
                <div className={styles.content}>
                  {demo && !demoSyncDismissed && (
                    <DemoSyncNotice
                      signup={Boolean(config.apiBase)}
                      onClose={() => {
                        setDemoSyncDismissed(true);
                        writeUiState({ demoSyncDismissed: true });
                      }}
                    />
                  )}
                  {tab === "tasks" && (
                    <TaskList
                      tasks={switching ? [] : data.tasks}
                      loading={boardLoading}
                      selectedId={selectedTaskId}
                      onSelect={handleSelectTask}
                      onDeleteStep={data.deleteStep}
                      onJumpToPin={handleJumpToPin}
                      onToggleStatus={data.setTaskStatus}
                      onDelete={handleDeleteTask}
                      onAskAi={askAiAboutTask}
                      labels={activeLabels}
                      members={teams.members}
                      meId={teams.meId}
                      filters={taskFilters}
                      onFiltersChange={setTaskFilters}
                    />
                  )}
                  {tab === "comments" && (
                    <CommentList
                      comments={switching ? [] : data.pinComments}
                      loading={boardLoading}
                      members={teams.members}
                      meId={teams.meId}
                      filter={commentFilter}
                      onFilterChange={setCommentFilter}
                      sort={commentSort}
                      selectedId={selectedCommentId}
                      onSelect={selectComment}
                      onJump={selectComment}
                      onToggleResolved={toggleCommentResolved}
                      onDelete={deleteComment}
                      onAskAi={askAiAboutComment}
                    />
                  )}
                  {tab === "notes" && (
                    <NoteList
                      notes={data.notes}
                      currentRoute={route}
                      onAdd={(scope, text, r) =>
                        void afterProject((l) => l.data.addNote(scope, text, r))
                      }
                      onDelete={data.deleteNote}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {taskDrawerOpen && (
        <TaskDrawer
          // Remounted per task, so the fields show the task you just opened
          // rather than the one before it.
          key={draftKey}
          draft={taskDrafts[draftKey]}
          onDraftChange={(d) => setDraft(draftKey, d)}
          open={!pinningDraft}
          screenMark={draftMark ?? pendingMark ?? undefined}
          initialTask={editingTask ?? undefined}
          pinCovered={
            pinCovered && editingTask !== null && editingTask.id === selectedTaskId
          }
          onShowPin={peek.toggle}
          route={
            draftMark?.route ??
            editingTask?.route ??
            pendingMark?.route ??
            route
          }
          right={panelWidth}
          labels={activeLabels}
          members={teams.members}
          defaultAssigneeId={teams.defaultAssigneeId}
          meId={teams.meId}
          onCreateLabel={teams.team ? teams.addLabel : undefined}
          pinned={Boolean(draftMark ?? pendingMark ?? editingTask?.pin)}
          onPinElement={
            can.pinBug
              ? () => {
                  setPinningDraft(true);
                  setAnnotating(true);
                }
              : undefined
          }
          onSave={handleSaveTask}
          onAddComment={editingTask ? handleAddComment : undefined}
          onDelete={editingTask ? handleDeleteTask : undefined}
          onDeleteStep={handleDeleteStep}
          onJumpToPin={handleJumpToPin}
          onAskAi={editingTask ? askAiAboutTask : undefined}
          onScreenshot={screenshot.take}
          incomingImage={
            drawerImage?.key === draftKey ? drawerImage : undefined
          }
          onCancel={discardTaskDrawer}
        />
      )}

      {diffShown && openDiff && (
        <DiffDrawer
          path={openDiff.path}
          diff={openDiff.diff}
          right={panelWidth}
          onClose={() => setOpenDiff(null)}
        />
      )}

      {settingsShown && (
        <SettingsDrawer
          onClose={() => {
            setSettingsOpen(false);
            setSettingsFocus(null);
          }}
          focusSection={settingsFocus}
          right={panelWidth}
          mode={mode}
          onModeChange={(m) => setMode(m)}
          pinStyle={pinStyle}
          onPinStyleChange={setPinStyle}
          teams={teams.teams}
          teamId={teams.teamId}
          onTeamChange={(id) => void selectTeam(id)}
          members={teams.members}
          meId={teams.meId}
          onMeChange={teams.setMeId}
          teamsAvailable={teams.available}
          apiBase={config.apiBase}
          zidlKey={zidlKey}
          aiSection={
            <ConnectModelCard
              workspace={chatWorkspace}
              loadAgent={loadChatAgent}
              onSaved={handleModelSaved}
            />
          }
          aiConnected={aiConnected}
        />
      )}
      {/* Last and a direct child of the container: the one thing still shown
          while a screenshot is being framed. */}
      {screenshot.layer}
    </AntdProvider>
  );
}
