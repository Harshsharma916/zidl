import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Space } from "antd";
import type { CapturedImage } from "@/capture/global";
import { captureErrorMessage } from "@/capture/errors";
import type { Pin, Task } from "@common/session";
import type { AgentGlobal } from "@/agent/global";
import {
  claudeCodeAvailable,
  observeRepo,
  readAiSettings,
  readApiKey,
  readShareConsole,
  resetAiSettings,
  writeShareConsole,
  type AiSettings,
} from "@/utils/aiSettings";
import { fetchBridgeHealth, readBridgeToken, writeBridgeToken } from "@/utils/bridge";
import type { ChatStore } from "@/utils/chatStore";
import {
  clearNetworkLog,
  isRecordingNetwork,
  networkEntryCount,
  startNetworkRecording,
  stopNetworkRecording,
  subscribeNetwork,
  takeNetworkLog,
} from "@/utils/networkRecorder";
import { cachedImage, rememberImage, type ChatImagePart, type ImageBytes } from "./chatImage";
import { isModelConnected } from "@/utils/modelConnected";
import { loadAgent } from "@/utils/loadAgent";
import { readUiState, writeUiState } from "@/utils/uiState";
import { machineId } from "@/utils/workspaceStore";
import BridgeChangedFilesCard from "./BridgeChangedFilesCard";
import ChangedFilesCard from "./ChangedFilesCard";
import Composer from "./Composer";
import ConfirmFolder from "./ConfirmFolder";
import EmptyState from "./EmptyState";
import ThreadView from "./ThreadView";
import { useAgentRun } from "./hooks/useAgentRun";
import { useBridgeRun } from "./hooks/useBridgeRun";
import { useChatThread } from "./hooks/useChatThread";
import { useProjectChanges } from "./hooks/useProjectChanges";
import type { useWorkspace } from "./hooks/useWorkspace";
import styles from "./Chat.module.css";

export interface ChatPanelProps {
  /** Zidl's server, left out of network recordings. */
  apiBase?: string;
  /** Where this chat is kept; null until there is a project to keep it in. */
  store: ChatStore | null;
  task: Task | null;
  /** The project's current task-less chat, used when no task frames the conversation. */
  chatThreadId: string;
  /** Told when a reply starts and stops streaming. */
  onRunningChange?: (running: boolean) => void;
  /** An element picked in the chat, sent as context while no task holds it. */
  pickedPin?: Pin | null;
  chipLabel: string | null;
  onClearChip: () => void;
  quickPicks: Task[];
  onPickTask: (task: Task) => void;
  /** Resolves the task this message belongs to, creating it from a pin if needed. */
  ensureTask: (firstMessage: string) => Promise<Task | null>;
  authorId?: string;
  authorName?: string;
  /** Opens the Settings drawer — for the "Key rejected" / "pick another model" run
   * errors, and for "Connect a model", which asks for the AI model section. */
  onOpenSettings: (focus?: "model") => void;
  /** Arms element selection on the page for the chat; absent when the plan has no pin. */
  onPin?: () => void;
  /** Opens a changed file's diff in the drawer beside the panel. */
  onViewDiff: (file: { path: string; diff: string }) => void;
  /** Bumped by the overlay whenever a model is saved elsewhere (e.g. Settings), so this
   * panel's own idea of the settings does not go stale until the reader happens to save here too. */
  configVersion?: number;
  /** Bumped to focus the composer (Ask AI from a task or comment). */
  focusSignal?: number;
  /** The repo folder grant, shared with Settings so a grant there reaches the agent. */
  workspace: ReturnType<typeof useWorkspace>;
  /** A project is being minted for this message; the first send pays for it. */
  creatingProject?: boolean;
  /** Names a task or comment by id, for changed files made under another one. */
  taskLabel?: (taskId: string) => string | undefined;
  /** Drag-captures a region of the page; null when the reader cancels. */
  onScreenshot?: () => Promise<CapturedImage | null>;
}

export default function ChatPanel(props: ChatPanelProps) {
  // No task means the conversation belongs to the project, not to a bug.
  const threadId = props.task?.id ?? props.chatThreadId;
  const [settings, setSettings] = useState<AiSettings>(() => readAiSettings());
  // Read per render rather than held in state: a save in the Settings dialog
  // reaches storage before it reaches this component, and the composer's gate
  // must not lag a render behind it.
  const connected = isModelConnected();
  const [mine, setMine] = useState<string | null>(null);
  const [supportsImages, setSupportsImages] = useState(false);
  // From the bridge's /health; null until it has answered.
  const [bridgeImages, setBridgeImages] = useState<boolean | null>(null);
  const [pendingImage, setPendingImage] = useState<CapturedImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  // A screenshot taken for one conversation does not ride into the next.
  useEffect(() => {
    setPendingImage(null);
    setImageError(null);
  }, [threadId]);
  const isClaudeCode = settings.provider === "claude-code";
  const [shareConsole, setShareConsole] = useState(readShareConsole);
  const toggleShareConsole = () => {
    writeShareConsole(!shareConsole);
    setShareConsole(!shareConsole);
  };

  const workspace = props.workspace;
  const thread = useChatThread({
    store: props.store,
    threadId,
  });

  useEffect(() => {
    void machineId().then(setMine);
  }, []);

  // Which repo this origin is serving is not something the browser can know on
  // its own — localStorage is shared by every repo that has ever run on this
  // port. The bridge's /health is the authority, so ask it once on mount and
  // drop a model that was chosen in some other repo.
  useEffect(() => {
    const token = readBridgeToken();
    // Same rule as the connect card: no token, no probe. And no bridge at all
    // off localhost, where Claude Code is not offered.
    if (!token || !claudeCodeAvailable()) return;
    void fetchBridgeHealth(token).then(
      (health) => {
        setBridgeImages(Boolean(health.images));
        if (health.repo && observeRepo(health.repo)) setSettings(readAiSettings());
      },
      () => {
        // Saved as Claude Code but nothing is listening: that setup belongs to a
        // repo this port no longer serves, so clear it rather than open in a
        // mode that cannot run. Any other provider needs no bridge — leave it.
        if (readAiSettings().provider !== "claude-code") return;
        writeBridgeToken(null);
        resetAiSettings();
        setSettings(readAiSettings());
      },
    );
  }, []);

  // A save elsewhere (the Settings dialog's own connect card) does not touch this
  // component's state, so it re-reads whenever the overlay says something changed.
  useEffect(() => {
    setSettings(readAiSettings());
  }, [props.configVersion]);

  const load = useCallback((): Promise<AgentGlobal> => loadAgent(document), []);

  // A thread's screenshots are stored apart from it; fetched once, then kept.
  const { store } = props;
  const loadImage = useCallback(
    async (part: ChatImagePart, taskId: string): Promise<ImageBytes> => {
      const known = cachedImage(part.imageId);
      if (known) return known;
      if (!store) throw new Error("no project to read the screenshot from");
      const bytes = await store.readImage(taskId, part.imageId);
      rememberImage(part.imageId, bytes);
      return bytes;
    },
    [store],
  );

  // Whether the connected model takes images, looked up once per model so the
  // composer only offers what will actually work.
  useEffect(() => {
    let cancelled = false;
    const key = connected ? readApiKey(settings.provider) : null;
    if (!key || !settings.model) {
      setSupportsImages(false);
      return;
    }
    void (async () => {
      try {
        const agent = await load();
        const list = await agent.createProvider(settings.provider, key).listModels();
        if (cancelled) return;
        // Unknown counts as yes: a list that does not say is no answer, and a
        // model that refuses has its images stripped and the turn retried.
        setSupportsImages(list.find((m) => m.id === settings.model)?.images !== false);
      } catch {
        if (!cancelled) setSupportsImages(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, settings.provider, settings.model, load]);

  // Claude Code owns its own agent loop, so it never drives runAgent/streamTurn
  // — useAgentRun and useBridgeRun are two parallel implementations of the
  // same surface, and only one of them actually runs a turn below.
  const agentRun = useAgentRun({
    thread,
    task: props.task,
    threadId: props.chatThreadId,
    pin: props.pickedPin,
    provider: settings.provider,
    model: settings.model,
    apiKey: readApiKey(settings.provider),
    source: workspace.source,
    supportsImages,
    shareConsole,
    authorId: props.authorId,
    authorName: props.authorName,
    loadAgent: load,
    ensureImage: async (part, taskId) => void (await loadImage(part, taskId)),
  });
  const bridgeRun = useBridgeRun({
    thread,
    task: props.task,
    threadId: props.chatThreadId,
    pin: props.pickedPin,
    authorId: props.authorId,
    authorName: props.authorName,
    shareConsole,
  });
  const run = isClaudeCode ? bridgeRun : agentRun;

  const { onRunningChange } = props;
  useEffect(() => {
    onRunningChange?.(run.running);
  }, [run.running, onRunningChange]);

  // Changed files are listed for the whole project, not just the selected task.
  // The selected task's own rows come from its thread, which is the live copy.
  const projectChanges = useProjectChanges({
    store: props.store,
    enabled: !isClaudeCode,
  });
  const allChanges = useMemo(() => {
    const byId = new Map(projectChanges.changes.map((c) => [c.id, c]));
    for (const c of thread.changes) byId.set(c.id, c);
    return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [projectChanges.changes, thread.changes]);
  // Re-read after a run ends and on a task switch, when rows may have moved on.
  const { refresh: refreshChanges } = projectChanges;
  const wasRunning = useRef(run.running);
  useEffect(() => {
    if (wasRunning.current && !run.running) refreshChanges();
    wasRunning.current = run.running;
  }, [run.running, refreshChanges]);
  useEffect(() => {
    refreshChanges();
  }, [props.task?.id, refreshChanges]);

  // A key is required just to mount the composer at all (see ConnectModelCard
  // below); a model is required to actually run one, but not to have the
  // composer in the DOM: canRunModel disables it rather than hiding it. Claude Code
  // has no model to pick — a saved bridge token is the whole requirement.
  const canRunModel = connected;
  const needsSetup = !connected;
  const empty = !props.task && !thread.messages.length;

  // Seeded from storage, because collapsing the panel unmounts this component
  // and a half-written question should not go with it.
  const [draft, setDraft] = useState(() => {
    const saved = readUiState().chatDraft;
    return saved && saved.threadId === threadId ? saved.text : "";
  });

  // Debounced so a reload mid-sentence keeps it, and flushed on unmount so a
  // collapse inside the debounce window does not lose the last keystrokes.
  useEffect(() => {
    const timer = setTimeout(() => {
      writeUiState({ chatDraft: draft.trim() ? { threadId, text: draft } : null });
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, threadId]);
  const latestDraft = useRef({ draft, threadId });
  latestDraft.current = { draft, threadId };
  useEffect(
    () => () => {
      const { draft: text, threadId: id } = latestDraft.current;
      writeUiState({ chatDraft: text.trim() ? { threadId: id, text } : null });
    },
    [],
  );

  const screenshotBlocked = isClaudeCode
    ? bridgeImages === false
      ? "Update the Zidl bridge to send screenshots"
      : null
    : !supportsImages
      ? "This model can't see images"
      : null;

  const takeScreenshot = async () => {
    if (!props.onScreenshot) return;
    setImageError(null);
    try {
      const shot = await props.onScreenshot();
      if (shot) setPendingImage(shot);
    } catch (e) {
      setImageError(captureErrorMessage(e));
    }
  };

  // The recorder is a module singleton, so a collapse keeps the take; this mirrors it.
  const [network, setNetwork] = useState(() => ({ recording: isRecordingNetwork(), count: networkEntryCount() }));
  useEffect(
    () => subscribeNetwork(() => setNetwork({ recording: isRecordingNetwork(), count: networkEntryCount() })),
    [],
  );
  const toggleNetwork = () => {
    if (isRecordingNetwork()) stopNetworkRecording();
    else startNetworkRecording(window, { ignore: [props.apiBase] });
  };

  const send = async (text: string) => {
    setDraft("");
    const image = pendingImage;
    setPendingImage(null);
    const networkLog = takeNetworkLog();
    await run.send(text, props.task ?? null, image, networkLog || undefined);
  };

  return (
    <div className={styles.chat} data-testid="zidl-chat">
      {!empty ? (
        <ThreadView
          messages={thread.messages}
          streamingText={run.streamingText}
          steps={run.steps}
          status={thread.status}
          running={run.running}
          loadImage={loadImage}
        />
      ) : (
        <EmptyState tasks={props.quickPicks} onPick={props.onPickTask} />
      )}

      {isClaudeCode && (
        <BridgeChangedFilesCard taskId={props.task?.id ?? null} running={run.running} onViewDiff={props.onViewDiff} />
      )}

      {!isClaudeCode && (
        <ChangedFilesCard
          changes={allChanges}
          currentTaskId={props.task?.id ?? null}
          taskLabel={props.taskLabel}
          machineId={mine}
          source={workspace.source}
          folderName={workspace.folderName}
          loadAgent={load}
          onChangeUpdated={(change) =>
            change.taskId === threadId ? thread.upsertChange(change) : projectChanges.update(change)
          }
          onViewDiff={props.onViewDiff}
        />
      )}

      {props.task && thread.status === "error" && (
        <div style={{ padding: "0 14px" }}>
          <Alert
            type="error"
            showIcon
            message="Couldn't load this conversation."
            action={
              <Button size="small" onClick={() => thread.reload()}>
                Retry
              </Button>
            }
          />
        </div>
      )}


      {run.error && (
        <div style={{ padding: "0 14px" }}>
          <Alert
            type="warning"
            showIcon
            closable={{ "aria-label": "Close" }}
            onClose={() => run.clearError()}
            message={run.error.message}
            action={
              <Space size={4}>
                {run.error.action === "continue" && (
                  <Button size="small" onClick={() => void send("Continue.")}>
                    Continue
                  </Button>
                )}
                {run.error.action === "retry" && (
                  <Button size="small" onClick={() => run.clearError()}>
                    Dismiss
                  </Button>
                )}
                {(run.error.action === "settings" || run.error.action === "pick_model") && (
                  <Button size="small" onClick={() => props.onOpenSettings()}>
                    Open settings
                  </Button>
                )}
              </Space>
            }
          />
        </div>
      )}

      {imageError && (
        <div style={{ padding: "0 14px" }}>
          <Alert
            type="error"
            showIcon
            closable={{ "aria-label": "Close" }}
            onClose={() => setImageError(null)}
            message={imageError}
          />
        </div>
      )}

      {thread.unsaved.length > 0 && (
        <div style={{ padding: "0 14px" }}>
          <Alert type="info" showIcon message={store?.kind === "local" ? "Not saved in this browser yet. Retrying." : "Not saved to Zidl yet. Retrying."} />
        </div>
      )}

      {!isClaudeCode && connected && workspace.status === "needs_confirmation" && (
        <div style={{ padding: "0 14px 10px" }} data-testid="zidl-confirm-folder">
          <ConfirmFolder workspace={workspace} />
        </div>
      )}

      <Composer
        chipLabel={props.chipLabel}
        onClearChip={props.onClearChip}
        disabled={!canRunModel || thread.status === "loading" || thread.status === "error"}
        running={run.running}
        creatingProject={props.creatingProject}
        value={draft}
        onChange={setDraft}
        onSend={(text) => void send(text)}
        onStop={run.stop}
        tip={
          empty &&
          !props.chipLabel && (
            <>
              <b>Tip:</b> pin an element on the page, then describe the fix.
            </>
          )
        }
        modelLabel={isClaudeCode ? "Claude Code" : settings.model || null}
        onConnect={needsSetup || !canRunModel ? () => props.onOpenSettings("model") : undefined}
        onPin={props.onPin}
        shareConsole={shareConsole}
        onToggleShareConsole={toggleShareConsole}
        image={pendingImage}
        onClearImage={() => setPendingImage(null)}
        onScreenshot={props.onScreenshot ? () => void takeScreenshot() : undefined}
        screenshotBlocked={screenshotBlocked}
        network={network}
        onToggleNetwork={toggleNetwork}
        onClearNetwork={clearNetworkLog}
        focusSignal={props.focusSignal}
      />
    </div>
  );
}
