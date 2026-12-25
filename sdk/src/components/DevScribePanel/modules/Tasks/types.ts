import type { Task, TaskStatus } from "@common/session";
import type { Label } from "@common/labels";
import type { TeamMember } from "@/utils/api";
import type { TaskFilterState } from "./utils/taskFilter";

/** What a task row can do. Every action is optional. */
export interface TaskActions {
  onToggleStatus?: (id: string, status: TaskStatus) => void;
  onDelete?: (id: string) => void;
  onDeleteStep?: (taskId: string, stepId: string) => void;
  /** Navigate to where this task's pin was placed, and highlight it on arrival. */
  onJumpToPin?: (task: Task) => void;
  /** Open this task in the AI chat. */
  onAskAi?: (task: Task) => void;
  /** The active team's custom labels. Empty when no team is reachable. */
  labels?: Label[];
  /** The active team's members. Empty when no team is reachable. */
  members?: TeamMember[];
  /** Who "you" are, from Settings. Drives the default assignee filter. */
  meId?: string | null;
}

export interface TaskListProps extends TaskActions {
  tasks: Task[];
  /** The board being shown is still arriving: a spinner, not "No tasks yet". */
  loading?: boolean;
  // Selection expands a task's card to show its steps, and marks it as the task a
  // recording attaches to.
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Owned by the panel, whose header carries the filter icon. */
  filters?: TaskFilterState;
  onFiltersChange?: (next: TaskFilterState) => void;
}

export interface TaskCardProps extends TaskActions {
  task: Task;
  selected?: boolean;
  onSelect?: (id: string) => void;
  /** The list's shared clock, so every age chip in it reads the same moment. */
  now?: number;
}

export type TaskFilter = "all" | "open" | "fixed";
