import { useState } from "react";
import { Button, Space, Typography } from "antd";
import type { ChatChange } from "@common/chat";
import type { AgentGlobal } from "@/agent/global";
import OpenInEditor from "../Tasks/OpenInEditor";
import ChangedFilesShell from "./ChangedFilesShell";
import { absoluteChangedPath } from "./changedFilePath";
import type { WorkspaceSource } from "./hooks/useWorkspace";
import styles from "./Chat.module.css";

/**
 * Whether a row still describes an outstanding change. A reverted file is back
 * to its original, and one with no diff and +0 -0 already matches it (the agent
 * wrote back what was there, or it was reverted by hand) — neither has anything
 * left to review or revert.
 */
function isOutstanding(change: ChatChange): boolean {
  if (change.status === "reverted") return false;
  return change.added !== 0 || change.removed !== 0 || Boolean(change.diff);
}

/** What the agent changed: diff, revert, and a way into the editor. */
export default function ChangedFilesCard({
  changes,
  currentTaskId,
  taskLabel,
  machineId,
  source,
  folderName,
  loadAgent,
  onChangeUpdated,
  onViewDiff,
}: {
  changes: ChatChange[];
  /** The selected task; rows from any other task are labelled with theirs. */
  currentTaskId?: string | null;
  taskLabel?: (taskId: string) => string | undefined;
  machineId: string | null;
  source: WorkspaceSource | null;
  folderName: string | null;
  loadAgent: () => Promise<AgentGlobal>;
  onChangeUpdated: (change: ChatChange) => void;
  /** Opens this file's diff in the drawer beside the panel. */
  onViewDiff: (file: { path: string; diff: string }) => void;
}) {
  const [conflict, setConflict] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const visible = changes.filter(isOutstanding);
  if (!visible.length) return null;

  const revert = async (change: ChatChange, force: boolean) => {
    if (!source) return;
    setBusy(change.id);
    setFailed(null);
    try {
      const agent = await loadAgent();
      const workspace = agent.createWorkspace(
        source.kind === "memory" ? agent.memoryBackend(source.files) : agent.directoryBackend(source.handle),
      );
      // A conflict means the reader has their own edit sitting in this file;
      // `force` is only ever sent from the explicit "Revert anyway" click below.
      // Originals are kept per task, so revert against the row's own task.
      const result = await agent.revertFile(workspace, change.taskId, change.path, force ? { force: true } : {});
      if (result.status === "conflict") {
        setConflict(change.id);
        return;
      }
      setConflict(null);
      if (result.status === "reverted") {
        onChangeUpdated({ ...change, status: "reverted", updatedAt: Date.now() });
      }
    } catch {
      // Own copy, not err.message — a revoked directory permission rethrows
      // out of the backend, and its message is not one to surface here.
      setFailed(change.id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <ChangedFilesShell count={visible.length} testId="zidl-changed-files">
      {visible.map((change) => {
        const mine = change.machineId === machineId;
        const from = change.taskId !== currentTaskId ? taskLabel?.(change.taskId) : undefined;
        return (
          <div key={change.id} className={styles.changeRow}>
            <Space size={8} wrap>
              <Typography.Text style={{ fontSize: 12 }}>{change.path}</Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                +{change.added} -{change.removed}
              </Typography.Text>
              {from && (
                <Typography.Text type="secondary" ellipsis style={{ fontSize: 11, maxWidth: 160 }} title={from}>
                  · {from}
                </Typography.Text>
              )}
            </Space>

            <Space size={4} wrap>
              <Button
                size="small"
                type="text"
                aria-label={`View diff ${change.path}`}
                onClick={() =>
                  onViewDiff({
                    path: change.path,
                    diff: change.diff ?? "Diff too large to store.",
                  })
                }
              >
                View diff
              </Button>
              <Button
                size="small"
                type="text"
                aria-label={`Revert ${change.path}`}
                loading={busy === change.id}
                disabled={!mine || !source}
                onClick={() => void revert(change, false)}
              >
                Revert
              </Button>
              <OpenInEditor file={absoluteChangedPath(folderName, change.path)} />
            </Space>

            {!mine && (
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                Made on another machine
              </Typography.Text>
            )}

            {failed === change.id && (
              <Typography.Text type="danger" style={{ fontSize: 11 }}>
                Couldn't revert {change.path}. Check the folder is still connected.
              </Typography.Text>
            )}

            {conflict === change.id && (
              <Space size={8} wrap>
                <Typography.Text type="warning" style={{ fontSize: 11 }}>
                  {change.path} changed since Zidl edited it.
                </Typography.Text>
                <Button size="small" danger onClick={() => void revert(change, true)}>
                  Revert anyway
                </Button>
                <Button size="small" type="text" onClick={() => setConflict(null)}>
                  Keep
                </Button>
              </Space>
            )}
          </div>
        );
      })}
    </ChangedFilesShell>
  );
}
