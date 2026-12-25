import { Button, Tooltip } from "antd";
import { ListTodo, MessageCircle, StickyNote, PanelRightOpen } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import styles from "./DevScribeOverlay.module.css";
import type { RailKey } from "./types";

export interface PanelRailProps {
  active: RailKey;
  openTaskCount: number;
  openCommentCount?: number;
  /** Expand the panel, keeping the current view. */
  onExpand: () => void;
  /** Expand the panel and switch to the picked view. */
  onPick: (key: RailKey) => void;
}

// The chat has no icon of its own: it wears the ✦ spark (see below).
const TABS: { key: RailKey; label: string; Icon?: LucideIcon }[] = [
  { key: "chat", label: "AI chat" },
  { key: "tasks", label: "Tasks", Icon: ListTodo },
  { key: "comments", label: "Comments", Icon: MessageCircle },
  { key: "notes", label: "Notes", Icon: StickyNote },
];

/**
 * Collapsed form of the panel: a slim right-edge rail with Chat beside the
 * drawer's tabs as icons. Clicking an icon expands the panel to that view; the
 * top button just expands. Purely presentational — no drawing/publish state
 * lives here.
 */
export function PanelRail({ active, openTaskCount, openCommentCount = 0, onExpand, onPick }: PanelRailProps) {
  return (
    <aside className={styles.rail} data-zidl-chrome data-zidl-occluder>
      <Tooltip title="Expand panel" placement="left">
        <Button
          type="text"
          aria-label="Expand panel"
          icon={<PanelRightOpen size={16} />}
          onClick={onExpand}
        />
      </Tooltip>
      <div className={styles.railTabs}>
        {TABS.map(({ key, label, Icon }) => (
          <Tooltip key={key} title={label} placement="left">
            <button
              type="button"
              aria-label={label}
              className={
                key === "chat"
                  ? `${styles.railBtn} ${styles.aiToggle}${active === key ? ` ${styles.aiToggleOn}` : ""}`
                  : `${styles.railBtn}${active === key ? ` ${styles.railBtnActive}` : ""}`
              }
              onClick={() => onPick(key)}
            >
              {Icon ? (
                <Icon size={17} />
              ) : (
                <span className={styles.spark} aria-hidden>
                  ✦
                </span>
              )}
              {key === "tasks" && openTaskCount > 0 && (
                <span className={styles.railBadge}>{openTaskCount}</span>
              )}
              {key === "comments" && openCommentCount > 0 && (
                <span className={styles.railBadge}>{openCommentCount}</span>
              )}
            </button>
          </Tooltip>
        ))}
      </div>
    </aside>
  );
}
