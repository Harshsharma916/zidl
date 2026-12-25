import { useState } from "react";
import { Popover } from "antd";
import type { PinComment } from "@common/session";
import type { TeamMember } from "@/utils/api";
import { anchorRect, onCurrentSurface, useAnchorTick } from "../PinCapture";
import CommentThread from "./CommentThread";
import { colorFor, initialOf } from "./utils/mentions";
import styles from "./Comments.module.css";

export interface CommentMarkersProps {
  comments: PinComment[];
  route: string;
  viewContext: string;
  members: TeamMember[];
  /** Opened from the list; its card shows until closed. */
  selectedId?: string | null;
  onClearSelection?: () => void;
  onReply: (c: PinComment, text: string, mentionIds: string[]) => void;
  onToggleResolved: (c: PinComment) => void;
  onDelete: (c: PinComment) => void;
  onAskAi?: (c: PinComment) => void;
}

/**
 * Author-initial bubbles for unresolved comments on this surface. Unlike the
 * task pin layer, the bubbles take the pointer: hovering one opens its thread.
 */
export default function CommentMarkers({
  comments,
  route,
  viewContext,
  members,
  selectedId = null,
  onClearSelection,
  onReply,
  onToggleResolved,
  onDelete,
  onAskAi,
}: CommentMarkersProps) {
  useAnchorTick();
  const [hoverId, setHoverId] = useState<string | null>(null);
  // Typing a reply keeps the card open after the pointer leaves it.
  const [focusId, setFocusId] = useState<string | null>(null);

  const placed = comments
    .filter((c) => !c.resolvedAt && onCurrentSurface(c, route, viewContext))
    .map((c) => ({ c, rect: anchorRect(c.pin) }))
    .filter((p): p is { c: PinComment; rect: DOMRect } => p.rect !== null);
  if (!placed.length) return null;

  return (
    <div className={styles.layer} data-testid="zidl-comment-layer" data-zidl-chrome>
      {placed.map(({ c, rect }) => {
        const open = hoverId === c.id || focusId === c.id || selectedId === c.id;
        return (
          <Popover
            key={c.id}
            open={open}
            placement="rightTop"
            mouseEnterDelay={0.05}
            mouseLeaveDelay={0.3}
            trigger="hover"
            onOpenChange={(next) => {
              setHoverId(next ? c.id : null);
              if (!next && selectedId === c.id) onClearSelection?.();
            }}
            arrow={false}
            content={
              <div
                className={styles.popover}
                onFocus={() => setFocusId(c.id)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusId(null);
                }}
              >
                <CommentThread
                  comment={c}
                  members={members}
                  onReply={(text, ids) => onReply(c, text, ids)}
                  onToggleResolved={() => {
                    setFocusId(null);
                    onToggleResolved(c);
                  }}
                  onDelete={() => {
                    setFocusId(null);
                    onDelete(c);
                  }}
                  onAskAi={
                    onAskAi
                      ? () => {
                          setFocusId(null);
                          setHoverId(null);
                          onAskAi(c);
                        }
                      : undefined
                  }
                />
              </div>
            }
          >
            <span
              className={`${styles.bubble}${open ? ` ${styles.bubbleOpen}` : ""}`}
              data-testid="zidl-comment-marker"
              style={{
                left: `${rect.left + (c.pin.offsetXNorm ?? 0) * rect.width}px`,
                top: `${rect.top + (c.pin.offsetYNorm ?? 0) * rect.height}px`,
                background: colorFor(c.authorId),
              }}
            >
              {initialOf(c.authorName)}
              {(c.replies?.length ?? 0) > 0 && <span className={styles.bubbleCount}>{c.replies!.length + 1}</span>}
            </span>
          </Popover>
        );
      })}
    </div>
  );
}
