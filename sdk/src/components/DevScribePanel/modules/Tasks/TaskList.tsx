import { useMemo } from "react";
import { Button, Empty, Flex, Spin } from "antd";
import TaskCard from "./TaskCard";
import {
  applyTaskFilters,
  EMPTY_FILTERS,
  NO_CONSTRAINTS,
  sortTasks,
} from "./utils/taskFilter";
import { useNow } from "@/hooks/useNow";
import type { TaskListProps } from "./types";


export default function TaskList({
  tasks,
  loading = false,
  onToggleStatus,
  onDelete,
  onAskAi,
  selectedId,
  onSelect,
  labels,
  members,
  meId,
  filters = EMPTY_FILTERS,
  onFiltersChange,
}: TaskListProps) {
  // One clock for the whole list: the age chips tick together, and a list left
  // open keeps telling the truth instead of the age it had when it rendered.
  const now = useNow();

  // One flat list: grouping by route split the reader's attention across route
  // cards before they had read a single task.
  const visible = useMemo(
    () => sortTasks(applyTaskFilters(tasks, filters, meId), filters.sort),
    [tasks, filters, meId],
  );

  // An empty list means two different things, and saying the wrong one reads as
  // lost work: there are no tasks, or the filters are hiding them all.
  const hiddenByFilters = visible.length === 0 && tasks.length > 0;

  if (loading) {
    return (
      <Flex justify="center" style={{ padding: "32px 0" }} role="status" aria-label="Loading tasks">
        <Spin />
      </Flex>
    );
  }

  return (
    <Flex vertical gap={6}>
      {visible.length === 0 && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            hiddenByFilters ? "No tasks match these filters" : "No tasks yet"
          }
        >
          {hiddenByFilters && onFiltersChange && (
            <Button size="small" onClick={() => onFiltersChange({ ...NO_CONSTRAINTS, sort: filters.sort })}>
              Clear filters
            </Button>
          )}
        </Empty>
      )}

      {visible.map((t) => (
        <TaskCard
          key={t.id}
          task={t}
          selected={selectedId === t.id}
          onSelect={onSelect}
          onToggleStatus={onToggleStatus}
          onDelete={onDelete}
          onAskAi={onAskAi}
          labels={labels}
          members={members}
          now={now}
        />
      ))}
    </Flex>
  );
}
