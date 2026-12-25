import { Button, Empty, Flex, Popconfirm, Spin, Tooltip, Typography } from "antd";
import { Check, LocateFixed, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import type { PinComment } from "@common/session";
import type { TeamMember } from "@/utils/api";
import { timeAgo } from "../../utils/timeAgo";
import { routeLabel } from "../Tasks/utils/routeLabel";
import { Avatar } from "./CommentThread";
import { MentionText, mentionsMe } from "./utils/mentions";
import styles from "./Comments.module.css";

export type CommentFilter = "open" | "resolved" | "mentions";
export type CommentSort = "activity" | "newest" | "oldest";

export function filterComments(
  comments: PinComment[],
  filter: CommentFilter,
  meId: string | null | undefined,
  sort: CommentSort = "activity",
): PinComment[] {
  const rows = comments.filter((c) =>
    filter === "open" ? !c.resolvedAt : filter === "resolved" ? Boolean(c.resolvedAt) : mentionsMe(c, meId),
  );
  if (sort === "newest") return rows.sort((a, b) => b.createdAt - a.createdAt);
  if (sort === "oldest") return rows.sort((a, b) => a.createdAt - b.createdAt);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface CommentListProps {
  comments: PinComment[];
  /** The board being shown is still arriving: a spinner, not the empty state. */
  loading?: boolean;
  members: TeamMember[];
  meId?: string | null;
  /** Owned by the panel, whose header carries the filter icon. */
  filter?: CommentFilter;
  onFilterChange?: (next: CommentFilter) => void;
  sort?: CommentSort;
  selectedId?: string | null;
  onSelect?: (c: PinComment) => void;
  onJump?: (c: PinComment) => void;
  onToggleResolved?: (c: PinComment) => void;
  onDelete?: (c: PinComment) => void;
  onAskAi?: (c: PinComment) => void;
}

export default function CommentList({
  comments,
  loading = false,
  members,
  meId,
  filter = "open",
  onFilterChange,
  sort = "activity",
  selectedId,
  onSelect,
  onJump,
  onToggleResolved,
  onDelete,
  onAskAi,
}: CommentListProps) {
  const rows = filterComments(comments, filter, meId, sort);

  if (loading) {
    return (
      <Flex justify="center" style={{ padding: "32px 0" }} role="status" aria-label="Loading comments">
        <Spin />
      </Flex>
    );
  }

  return (
    <Flex vertical gap="middle">
      {rows.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            filter === "open" ? "No comments yet — use the Comment tool in the toolbar" : "No comments match this filter"
          }
        >
          {filter !== "open" && onFilterChange && (
            <Button size="small" onClick={() => onFilterChange("open")}>
              Clear filter
            </Button>
          )}
        </Empty>
      ) : (
        <div className={styles.list}>
          {rows.map((c) => {
            const resolved = Boolean(c.resolvedAt);
            const replies = c.replies?.length ?? 0;
            return (
              <div
                key={c.id}
                data-testid={`zidl-comment-${c.id}`}
                className={`${styles.row}${selectedId === c.id ? ` ${styles.rowSelected}` : ""}`}
                style={{ opacity: resolved ? 0.6 : 1 }}
                onClick={() => onSelect?.(c)}
              >
                <Avatar name={c.authorName} id={c.authorId} size={24} />
                <div className={styles.rowBody}>
                  <div className={styles.messageHead}>
                    <span className={styles.author}>{c.authorName ?? "Someone"}</span>
                    <span className={styles.time}>{timeAgo(c.createdAt)}</span>
                  </div>
                  <Typography.Paragraph className={styles.rowText} ellipsis={{ rows: 3 }}>
                    <MentionText text={c.text} members={members} className={styles.mention} />
                  </Typography.Paragraph>
                  <div className={styles.rowMeta}>
                    <span>{routeLabel(c.route)}</span>
                    {replies > 0 && (
                      <span>
                        · {replies} {replies === 1 ? "reply" : "replies"}
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.rowActions} onClick={(e) => e.stopPropagation()}>
                  {onAskAi && (
                    <Tooltip title="Ask AI">
                      <Button size="small" type="text" aria-label="Ask AI" icon={<Sparkles size={14} />} onClick={() => onAskAi(c)} />
                    </Tooltip>
                  )}
                  {onJump && (
                    <Tooltip title="Go to pin">
                      <Button size="small" type="text" aria-label="Go to pin" icon={<LocateFixed size={14} />} onClick={() => onJump(c)} />
                    </Tooltip>
                  )}
                  {onToggleResolved && (
                    <Tooltip title={resolved ? "Reopen" : "Resolve"}>
                      <Button
                        size="small"
                        type="text"
                        aria-label={resolved ? "Reopen" : "Resolve"}
                        icon={resolved ? <RotateCcw size={14} /> : <Check size={14} />}
                        onClick={() => onToggleResolved(c)}
                      />
                    </Tooltip>
                  )}
                  {onDelete && (
                    <Popconfirm
                      title="Delete this comment?"
                      okText="Delete"
                      cancelText="Cancel"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => onDelete(c)}
                    >
                      <Button size="small" type="text" danger aria-label="Delete comment" icon={<Trash2 size={14} />} />
                    </Popconfirm>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Flex>
  );
}
