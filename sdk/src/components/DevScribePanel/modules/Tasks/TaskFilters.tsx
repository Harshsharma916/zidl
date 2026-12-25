import { Badge, Button, Checkbox, Dropdown, Segmented, Tooltip } from "antd";
import { SlidersHorizontal } from "lucide-react";
import type { Label } from "@common/labels";
import type { TaskFilter } from "./types";
import {
  activeFilterCount,
  EMPTY_FILTERS,
  filterableLabels,
  type TaskFilterState,
  type TaskSort,
} from "./utils/taskFilter";
import styles from "./TaskFilters.module.css";

// The task list's filter icon: sort, status, assignee and label all live in a
// dropdown anchored to it, so the list never shifts when filters open. Another
// filter is another group stacked in the dropdown.
//
// Stateless by design. The list owns the filter state, so this component can be
// rendered against any state (including in a test) without setup.
export default function TaskFilters({
  value,
  onChange,
  labels = [],
  open,
  onOpenChange,
  meId,
}: {
  value: TaskFilterState;
  onChange: (next: TaskFilterState) => void;
  /** The active team's custom labels. Empty when no team is reachable. */
  labels?: Label[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Who "you" are, from Settings. Null until someone is chosen. */
  meId?: string | null;
}) {
  const count = activeFilterCount(value);
  const options = filterableLabels(labels);

  return (
    <>
      {/* The badge counts what the closed dropdown is hiding, so the row can
            still say "something is filtered" while showing none of it. It wraps
            the dropdown rather than the other way round, so the trigger antd
            binds to is the button itself and not the badge's wrapper. */}
      <Badge count={count} size="small" offset={[-2, 2]}>
        <Dropdown
          open={open}
          onOpenChange={onOpenChange}
          trigger={["click"]}
          placement="bottomRight"
          popupRender={() => (
            <div className={styles.dropdown} data-testid="zidl-task-filters">
              <div className={styles.head}>
                <span className={styles.title}>Filters</span>
                {count > 0 || value.status !== EMPTY_FILTERS.status ? (
                  <Button
                    type="link"
                    size="small"
                    className={styles.clear}
                    onClick={() =>
                      onChange({ ...EMPTY_FILTERS, showAll: value.showAll, sort: value.sort })
                    }
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
              <div className={styles.row}>
                <span className={styles.groupLabel}>Sort</span>
                <Segmented<TaskSort>
                  block
                  size="small"
                  aria-label="Sort"
                  value={value.sort}
                  onChange={(sort) => onChange({ ...value, sort })}
                  options={[
                    { label: "Newest", value: "newest" },
                    { label: "Oldest", value: "oldest" },
                    { label: "Severity", value: "severity" },
                  ]}
                  className={styles.status}
                />
              </div>
              <div className={styles.row}>
                <span className={styles.groupLabel}>Status</span>
                <Segmented<TaskFilter>
                  block
                  size="small"
                  aria-label="Status"
                  value={value.status}
                  onChange={(status) => onChange({ ...value, status })}
                  options={[
                    { label: "Open", value: "open" },
                    { label: "Fixed", value: "fixed" },
                    { label: "All", value: "all" },
                  ]}
                  className={styles.status}
                />
              </div>
              {/* Hidden with no "You" chosen: the filter is inert then. */}
              {meId && (
                <div className={styles.row}>
                  <span className={styles.groupLabel}>People</span>
                  <Checkbox
                    className={styles.option}
                    checked={value.showAll}
                    onChange={(e) =>
                      onChange({ ...value, showAll: e.target.checked })
                    }
                  >
                    Show all tasks
                  </Checkbox>
                </div>
              )}
              <div className={`${styles.row} ${styles.rowTop}`}>
                <span className={styles.groupLabel}>Label</span>
                {/* Checkboxes styled as chips, so each keeps its checkbox role. */}
                <Checkbox.Group
                  value={value.labels}
                  onChange={(labelIds) =>
                    onChange({ ...value, labels: labelIds as string[] })
                  }
                  className={styles.chips}
                >
                  {options.map((l) => (
                    <Checkbox key={l.id} value={l.id} className={styles.chip}>
                      <span
                        className={styles.dot}
                        style={{ background: l.color }}
                      />
                      {l.name}
                    </Checkbox>
                  ))}
                </Checkbox.Group>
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
    </>
  );
}
