import { BUILTIN_LABELS, DEFAULT_LABEL_ID, type Label } from "@common/labels";
import type { Severity, Task } from "@common/session";
import type { TaskFilter } from "../types";

// What the task list is currently showing, and the one place that decides it.
//
// Kept as data plus a pure function rather than as conditions inside the list,
// because filters are expected to keep arriving: a new one is a field here, a
// clause in `applyTaskFilters`, and a group in the panel — three edits in three
// files that each do one thing.

/** List order. Not a filter: it hides nothing, so it never counts on the badge. */
export type TaskSort = "newest" | "oldest" | "severity";

export interface TaskFilterState {
  /** Lifecycle. `all` means no constraint. */
  status: TaskFilter;
  /**
   * Label ids to keep. EMPTY MEANS NO CONSTRAINT — an empty list reads as "I
   * have not filtered by label", not as "show me nothing", which is what
   * unticking the last box has to mean.
   */
  labels: string[];
  /**
   * Show tasks assigned to other people too.
   *
   * False by default, so the panel opens on the work you are actually holding.
   * Not counted on the filter badge: choosing "You" in Settings is setup, not
   * a filter the reader applied.
   */
  showAll: boolean;
  sort: TaskSort;
}

/** The state the list starts in. Not the same as "no constraints" — see NO_CONSTRAINTS. */
export const EMPTY_FILTERS: TaskFilterState = {
  status: "open",
  labels: [],
  showAll: false,
  sort: "newest",
};

/**
 * Every constraint dropped, which is what "Clear filters" has to mean.
 *
 * Distinct from EMPTY_FILTERS on purpose: resetting to mine-only would leave a
 * list that the assignee filter emptied just as empty, and the button that
 * offered to fix it would read as broken.
 */
export const NO_CONSTRAINTS: TaskFilterState = {
  status: "all",
  labels: [],
  showAll: true,
  sort: "newest",
};

/**
 * Apply every active filter. Groups are ANDed with each other and ORed within
 * themselves: a task must match the status AND carry one of the chosen labels.
 */
export function applyTaskFilters(
  tasks: Task[],
  filters: TaskFilterState,
  meId?: string | null,
): Task[] {
  return tasks.filter((task) => {
    if (filters.status !== "all" && task.status !== filters.status)
      return false;
    // Hides other people's work, never your own and never nobody's. An
    // unassigned task is usually one you just filed with no team reachable —
    // dropping it here would read as the task vanishing on being written.
    // With no meId there is nothing to compare against, so the rule is inert
    // rather than guessing.
    if (!filters.showAll && meId && task.assigneeId && task.assigneeId !== meId)
      return false;
    // An unlabelled task reads as the default label everywhere else it is
    // rendered, so it has to filter as one too.
    if (
      filters.labels.length &&
      !filters.labels.includes(task.label ?? DEFAULT_LABEL_ID)
    )
      return false;
    return true;
  });
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 3, high: 2, med: 1, low: 0 };

/** A sorted copy; newest first breaks every tie. */
export function sortTasks(tasks: Task[], sort: TaskSort): Task[] {
  const newest = (a: Task, b: Task) => b.createdAt - a.createdAt;
  const by: Record<TaskSort, (a: Task, b: Task) => number> = {
    severity: (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || newest(a, b),
    newest,
    oldest: (a, b) => a.createdAt - b.createdAt,
  };
  return [...tasks].sort(by[sort]);
}

/**
 * How many filters the reader has applied behind the filter button: each
 * chosen label, and status once moved off its default. The mine-only default
 * that choosing "You" switches on is not counted.
 */
export function activeFilterCount(filters: TaskFilterState): number {
  const status = filters.status !== EMPTY_FILTERS.status ? 1 : 0;
  return filters.labels.length + status;
}

/** Every label a task could carry: the shared built-ins, then the team's own. */
export function filterableLabels(custom: readonly Label[] = []): Label[] {
  return [...BUILTIN_LABELS, ...custom];
}
