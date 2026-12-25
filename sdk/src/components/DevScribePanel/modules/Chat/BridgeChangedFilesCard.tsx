import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Space, Typography } from "antd";
import ChangedFilesShell from "./ChangedFilesShell";
import { fetchBridgeChanges, readBridgeToken, revertBridgeFile, type BridgeChangedFile } from "@/utils/bridge";
import styles from "./Chat.module.css";

/**
 * Changed-files card for the Claude Code bridge path. Claude edits the
 * working tree directly, so our `originals` store (ChangedFilesCard's source
 * for the other three providers) knows nothing about it — this card's list
 * and its revert both go through the bridge's own git-backed endpoints.
 */
export default function BridgeChangedFilesCard({
  taskId,
  running,
  onViewDiff,
}: {
  /** The selected task, if any. The list is the repo's, so it only triggers a refresh. */
  taskId: string | null;
  /** True while a bridge run is in flight; the list is refreshed as it ends. */
  running: boolean;
  /** Opens this file's diff in the drawer beside the panel. */
  onViewDiff: (file: { path: string; diff: string }) => void;
}) {
  const [files, setFiles] = useState<BridgeChangedFile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    const token = readBridgeToken();
    if (!token) return;
    try {
      const list = await fetchBridgeChanges(token);
      setFiles(list);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // Re-poll on every task switch — the bridge's list is not tied to a task.
  }, [load, taskId]);

  // A run ending is the one moment the working tree is known to have changed.
  // Claude edits it directly, so nothing else here would ever notice; polling
  // would run `git diff` over a whole repo to learn nothing most of the time.
  const wasRunning = useRef(running);
  useEffect(() => {
    const ended = wasRunning.current && !running;
    wasRunning.current = running;
    if (ended) void load();
  }, [running, load]);

  const revert = async (path: string) => {
    const token = readBridgeToken();
    if (!token) return;
    setBusy(path);
    setFailed(null);
    try {
      const result = await revertBridgeFile(token, path);
      if (result.ok) await load();
      else setFailed(path);
    } catch {
      setFailed(path);
    } finally {
      setBusy(null);
    }
  };

  if (!files.length && !loadFailed) return null;

  return (
    <ChangedFilesShell count={files.length} testId="zidl-bridge-changed-files">
      <Typography.Text type="secondary" style={{ fontSize: 11, display: "block" }}>
        Claude Code edits your working tree directly — revert here runs a git checkout of the file.
      </Typography.Text>

      {loadFailed && (
        <Typography.Text type="danger" style={{ fontSize: 11 }}>
          Couldn't reach the Claude Code bridge for the changed-files list.
        </Typography.Text>
      )}

      {files.map((file) => (
        <div key={file.path} className={styles.changeRow}>
          <Space size={8} wrap>
            <Typography.Text style={{ fontSize: 12 }}>{file.path}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              +{file.added} -{file.removed}
            </Typography.Text>
          </Space>

          <Space size={4} wrap>
            <Button
              size="small"
              type="text"
              aria-label={`View diff ${file.path}`}
              onClick={() =>
                onViewDiff({
                  path: file.path,
                  diff:
                    file.diff ||
                    (file.truncated ? "Diff too large to store." : "No diff available."),
                })
              }
            >
              View diff
            </Button>
            <Button
              size="small"
              type="text"
              aria-label={`Revert ${file.path}`}
              loading={busy === file.path}
              onClick={() => void revert(file.path)}
            >
              Revert
            </Button>
          </Space>

          {failed === file.path && (
            <Typography.Text type="danger" style={{ fontSize: 11 }}>
              Couldn't revert {file.path} through git.
            </Typography.Text>
          )}
        </div>
      ))}
    </ChangedFilesShell>
  );
}
