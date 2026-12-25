import { useEffect, useRef, useState } from "react";
import { Button, Input } from "antd";
import { Send } from "lucide-react";
import type { Comment } from "@common/session";
import styles from "./TaskComments.module.css";

/** Time of day for something from today, date and time for anything older. */
function stamp(at: number, now: number = Date.now()): string {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  return new Date(at).toLocaleString(
    [],
    sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
}

interface TaskCommentsProps {
  comments: Comment[];
  /** Posts one comment. Resolves once it is stored. */
  onSend: (text: string) => Promise<void>;
}

export default function TaskComments({ comments, onSend }: TaskCommentsProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);

  // Follow the thread, the way any chat does — by scrolling the thread box
  // itself. scrollIntoView walks up and scrolls every scrollable ancestor, so
  // it also dragged the modal body down: Edit opened with the pin button and
  // the source line already scrolled off the top.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [comments.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await onSend(body);
      setText("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.wrap}>
      <div
        ref={threadRef}
        className={styles.thread}
        data-testid="zidl-comments"
      >
        {comments.length === 0 && (
          <p className={styles.empty}>No comments yet.</p>
        )}
        {comments.map((c) => (
          <div key={c.id} className={styles.item}>
            <div className={styles.meta}>
              <span className={styles.author}>{c.authorName ?? "Someone"}</span>
              <span className={styles.time}>{stamp(c.createdAt)}</span>
            </div>
            <p className={styles.text}>{c.text}</p>
          </div>
        ))}
      </div>

      <div className={styles.composer}>
        <Input.TextArea
          aria-label="Add a comment"
          placeholder="Add a comment…"
          value={text}
          autoSize={{ minRows: 2, maxRows: 5 }}
          onChange={(e) => setText(e.target.value)}
          // Enter sends; Shift+Enter is how you get a second line.
          onPressEnter={(e) => {
            if (e.shiftKey) return;
            e.preventDefault();
            void send();
          }}
        />
        <div className={styles.composerActions}>
          <Button
            type="primary"
            size="small"
            icon={<Send size={14} />}
            loading={busy}
            disabled={!text.trim()}
            onClick={() => void send()}
          >
            Comment
          </Button>
        </div>
      </div>
    </div>
  );
}
