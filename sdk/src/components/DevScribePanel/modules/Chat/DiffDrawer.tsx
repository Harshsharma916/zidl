import { Typography } from "antd";
import SideDrawer from "../../shared/SideDrawer";
import styles from "./Chat.module.css";

type RowKind = "add" | "del" | "hunk" | "meta" | "context";

/** The header lines git prints above the first hunk; they are not edits. */
function isMeta(line: string) {
  return (
    line.startsWith("--- ") ||
    line.startsWith("+++ ") ||
    line.startsWith("diff --git") ||
    line.startsWith("index ") ||
    line.startsWith("\\ ") ||
    /^(new|deleted|old|rename|similarity|copy) /.test(line)
  );
}

function classify(line: string): RowKind {
  if (isMeta(line)) return "meta";
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  return "context";
}

/**
 * True for a header line that only repeats the path shown above the diff.
 * A rename's `---`/`+++` name two different files, so those are kept.
 */
function isRedundantHeader(line: string, path: string) {
  if (line.startsWith("diff --git") || line.startsWith("index ")) return true;
  const named = /^(---|\+\+\+) [ab]\/(.*)$/.exec(line);
  return named ? named[2] === path : false;
}

/** Splits a unified diff into typed rows, and counts the edits along the way. */
function parseDiff(diff: string, path: string) {
  const rows = diff
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => ({ kind: classify(line), line }))
    // The drawer is 320px wide; spend it on the edit, not on git's preamble.
    .filter((r) => !(r.kind === "meta" && isRedundantHeader(r.line, path)));
  const added = rows.filter((r) => r.kind === "add").length;
  const removed = rows.filter((r) => r.kind === "del").length;
  return { rows, added, removed };
}

/** What the agent changed in one file, beside the chat rather than inside it. */
export default function DiffDrawer({
  path,
  diff,
  right,
  onClose,
}: {
  path: string;
  diff: string;
  right: number;
  onClose: () => void;
}) {
  const { rows, added, removed } = parseDiff(diff, path);
  // A placeholder like "No diff available." has no edits to colour — say it plainly.
  const isDiff = rows.some((r) => r.kind !== "context");

  return (
    <SideDrawer title="Diff" right={right} onClose={onClose} closeLabel="Close diff">
      <div className={styles.diffHead}>
        <Typography.Text type="secondary" className={styles.diffPath}>
          {path}
        </Typography.Text>
        {isDiff && (
          <span className={styles.diffCounts}>
            <span className={styles.diffCountAdd}>+{added}</span>
            <span className={styles.diffCountDel}>−{removed}</span>
          </span>
        )}
      </div>

      {isDiff ? (
        <div className={styles.diffFull}>
          {rows.map((row, i) => (
            <div key={i} className={styles.diffRow} data-kind={row.kind}>
              <span className={styles.diffSign} aria-hidden="true">
                {row.kind === "add" ? "+" : row.kind === "del" ? "-" : ""}
              </span>
              <span className={styles.diffCode}>
                {row.kind === "add" || row.kind === "del" ? row.line.slice(1) : row.line}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {diff}
        </Typography.Text>
      )}
    </SideDrawer>
  );
}
