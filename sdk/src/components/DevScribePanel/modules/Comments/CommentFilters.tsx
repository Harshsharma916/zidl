import { Badge, Button, Dropdown, Segmented, Tooltip } from "antd";
import { SlidersHorizontal } from "lucide-react";
import type { CommentFilter, CommentSort } from "./CommentList";
import styles from "../Tasks/TaskFilters.module.css";

/** The comment list's filter icon, matching the task list's. Stateless. */
export default function CommentFilters({
  value,
  onChange,
  open,
  onOpenChange,
  meId,
  sort,
  onSortChange,
}: {
  value: CommentFilter;
  onChange: (next: CommentFilter) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meId?: string | null;
  sort: CommentSort;
  onSortChange: (next: CommentSort) => void;
}) {
  const count = value === "open" ? 0 : 1;
  return (
    <Badge count={count} size="small" offset={[-2, 2]}>
      <Dropdown
        open={open}
        onOpenChange={onOpenChange}
        trigger={["click"]}
        placement="bottomRight"
        popupRender={() => (
          <div className={styles.dropdown} data-testid="zidl-comment-filters">
            <div className={styles.head}>
              <span className={styles.title}>Filters</span>
              {count > 0 && (
                <Button type="link" size="small" className={styles.clear} onClick={() => onChange("open")}>
                  Clear
                </Button>
              )}
            </div>
            <div className={styles.row}>
              <span className={styles.groupLabel}>Sort</span>
              <Segmented<CommentSort>
                block
                size="small"
                aria-label="Sort"
                value={sort}
                onChange={onSortChange}
                options={[
                  { label: "Activity", value: "activity" },
                  { label: "Newest", value: "newest" },
                  { label: "Oldest", value: "oldest" },
                ]}
                className={styles.status}
              />
            </div>
            <div className={styles.row}>
              <span className={styles.groupLabel}>Show</span>
              <Segmented<CommentFilter>
                block
                size="small"
                aria-label="Show"
                value={value}
                onChange={onChange}
                options={[
                  { label: "Open", value: "open" },
                  { label: "Resolved", value: "resolved" },
                  { label: "Mentions me", value: "mentions", disabled: !meId },
                ]}
                className={styles.status}
              />
            </div>
          </div>
        )}
      >
        <Tooltip title={open ? "" : "Filters"}>
          <Button
            type="text"
            size="small"
            aria-label="Filters"
            aria-expanded={open}
            icon={<SlidersHorizontal size={15} />}
            className={open || count ? styles.filterOn : styles.filter}
          />
        </Tooltip>
      </Dropdown>
    </Badge>
  );
}
