import type { Task } from "@common/session";
import styles from "./Chat.module.css";

/** No task chosen yet: a quiet list of open tasks to pick up, if any. */
export default function EmptyState({ tasks, onPick }: { tasks: Task[]; onPick: (task: Task) => void }) {
  const picks = tasks.slice(0, 6);
  return (
    <div className={styles.empty} data-testid="zidl-chat-empty">
      {picks.length > 0 && (
        <>
          <div className={styles.emptyTitle}>Open tasks</div>
          {picks.map((task) => (
            <button key={task.id} type="button" className={styles.pick} onClick={() => onPick(task)}>
              {task.title || "Untitled task"}
            </button>
          ))}
        </>
      )}
    </div>
  );
}
