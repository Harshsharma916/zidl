import { Button, Popconfirm, Tooltip } from "antd";
import { Check, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import type { PinComment } from "@common/session";
import type { TeamMember } from "@/utils/api";
import { timeAgo } from "../../utils/timeAgo";
import CommentInput from "./CommentInput";
import { MentionText, colorFor, initialOf } from "./utils/mentions";
import styles from "./Comments.module.css";

export function Avatar({ name, id, size = 22 }: { name?: string; id?: string; size?: number }) {
  return (
    <span
      className={styles.avatar}
      style={{ width: size, height: size, fontSize: size * 0.5, background: colorFor(id) }}
      aria-hidden
    >
      {initialOf(name)}
    </span>
  );
}

export interface CommentThreadProps {
  comment: PinComment;
  members: TeamMember[];
  onReply?: (text: string, mentionIds: string[]) => void;
  onToggleResolved?: () => void;
  onDelete?: () => void;
  onAskAi?: () => void;
}

/** A comment and its replies, with the thread's actions. The hover card body. */
export default function CommentThread({
  comment,
  members,
  onReply,
  onToggleResolved,
  onDelete,
  onAskAi,
}: CommentThreadProps) {
  const resolved = Boolean(comment.resolvedAt);
  const rows = [
    { id: comment.id, text: comment.text, authorId: comment.authorId, authorName: comment.authorName, createdAt: comment.createdAt },
    ...(comment.replies ?? []),
  ];
  return (
    <div className={styles.thread} data-testid="zidl-comment-thread">
      <div className={styles.threadActions}>
        {onAskAi && (
          <Tooltip title="Ask AI">
            <Button size="small" type="text" aria-label="Ask AI" icon={<Sparkles size={14} />} onClick={onAskAi} />
          </Tooltip>
        )}
        {onToggleResolved && (
          <Tooltip title={resolved ? "Reopen" : "Resolve"}>
            <Button
              size="small"
              type="text"
              aria-label={resolved ? "Reopen" : "Resolve"}
              icon={resolved ? <RotateCcw size={14} /> : <Check size={14} />}
              onClick={onToggleResolved}
            />
          </Tooltip>
        )}
        {onDelete && (
          <Popconfirm
            title="Delete this comment?"
            okText="Delete"
            cancelText="Cancel"
            okButtonProps={{ danger: true }}
            onConfirm={onDelete}
          >
            <Button size="small" type="text" danger aria-label="Delete comment" icon={<Trash2 size={14} />} />
          </Popconfirm>
        )}
      </div>
      <div className={styles.messages}>
        {rows.map((r) => (
          <div key={r.id} className={styles.message}>
            <Avatar name={r.authorName} id={r.authorId} />
            <div className={styles.messageBody}>
              <div className={styles.messageHead}>
                <span className={styles.author}>{r.authorName ?? "Someone"}</span>
                <span className={styles.time}>{timeAgo(r.createdAt)}</span>
              </div>
              <div className={styles.text}>
                <MentionText text={r.text} members={members} className={styles.mention} />
              </div>
            </div>
          </div>
        ))}
      </div>
      {onReply && <CommentInput members={members} placeholder="Reply…" submitLabel="Reply" onSubmit={onReply} />}
    </div>
  );
}
