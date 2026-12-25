import { useState } from "react";
import { Tooltip } from "antd";
import { Check, Copy, FileCode2 } from "lucide-react";
import { splitSourcePath } from "@common/sourcePath";
import styles from "./SourcePath.module.css";

/**
 * One detected source location, rendered the same way everywhere it appears —
 * today that is the task modal's "where" block.
 *
 * The path shown is the short, repo-relative form (see displaySourcePath) — the
 * absolute path is still what's stored, and it's one click away via Copy, which
 * is what you'd want it for anyway (pasting into an editor or a terminal).
 *
 * Returns null for a missing path so callers can branch on the element the way
 * they branch on `detectedFile`.
 */
export default function SourcePath({
  file,
  line,
  icon = true,
  wrap = false,
}: {
  /** The full detected path, as stored on the pin. */
  file?: string;
  line?: number;
  /** Drop the leading file icon where the surrounding block already labels it. */
  icon?: boolean;
  /** Wrap onto a second line instead of ellipsising the directory. */
  wrap?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const split = splitSourcePath(file);
  if (!split) return null;

  const copy = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(
        line != null ? `${file}:${line}` : file,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard is permission-gated; the path is still readable in the
      // tooltip, so a failure needs no error of its own.
    }
  };

  return (
    <div className={`${styles.row} ${wrap ? styles.rowWrap : ""}`}>
      {icon && <FileCode2 size={13} className={styles.icon} aria-hidden />}
      {/* <Tooltip title={file} placement="topLeft"> */}
      <span className={styles.path}>
        <span className={styles.dir}>{split.dir}</span>
        <span className={styles.name}>{split.name}</span>
        {line != null && <span className={styles.line}>:{line}</span>}
      </span>
      {/* </Tooltip> */}
      <Tooltip title={copied ? "Copied" : "Copy full path"}>
        <button
          type="button"
          className={styles.copy}
          aria-label="Copy full path"
          onClick={copy}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
        </button>
      </Tooltip>
    </div>
  );
}
