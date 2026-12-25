import type { TeamMember } from "@/utils/api";
import CommentInput from "./CommentInput";
import { colorFor, initialOf } from "./utils/mentions";
import styles from "./Comments.module.css";

const CARD_W = 280;
const CARD_H = 150;

export interface CommentComposerProps {
  /** Click point, in viewport percent (ScreenMark x/y). */
  x: number;
  y: number;
  members: TeamMember[];
  authorName?: string;
  authorId?: string;
  onSave: (text: string, mentionIds: string[]) => void;
  onCancel: () => void;
}

/** The card that opens where a comment was pinned, Figma-style. */
export default function CommentComposer({
  x,
  y,
  members,
  authorName,
  authorId,
  onSave,
  onCancel,
}: CommentComposerProps) {
  const px = (x / 100) * window.innerWidth;
  const py = (y / 100) * window.innerHeight;
  // Clamped so a pin near an edge still opens a card that fits on screen.
  const left = Math.max(8, Math.min(px + 14, window.innerWidth - CARD_W - 8));
  const top = Math.max(8, Math.min(py - 12, window.innerHeight - CARD_H - 8));
  return (
    <>
      <span
        className={styles.bubble}
        style={{ left: px, top: py, position: "fixed", zIndex: 2147480002, background: colorFor(authorId) }}
        aria-hidden
      >
        {initialOf(authorName)}
      </span>
      <div className={styles.composer} style={{ left, top, width: CARD_W }} data-testid="zidl-comment-composer">
        {!authorId && <div className={styles.hint}>Pick who you are in Settings to sign your comments.</div>}
        <CommentInput members={members} autoFocus onSubmit={onSave} onCancel={onCancel} />
      </div>
    </>
  );
}
