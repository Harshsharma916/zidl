import { useState } from "react";
import { Dropdown, Tooltip } from "antd";
import { History } from "lucide-react";
import type { ChatThreadSummary } from "@common/chat";
import type { ChatStore } from "@/utils/chatStore";
import { timeAgo } from "../../utils/timeAgo";
import styles from "./Chat.module.css";

type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; threads: ChatThreadSummary[] };

/** The project's earlier task-less chats, fetched each time the list opens. */
export default function PastChats({
  store,
  currentId,
  disabled,
  className,
  onPick,
}: {
  store: ChatStore;
  /** The task-less chat on screen; null while a task or comment chat is shown. */
  currentId: string | null;
  /** A reply is streaming: switching now would strand it. */
  disabled: boolean;
  className?: string;
  onPick: (id: string) => void;
}) {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const refresh = () => {
    setLoad({ state: "loading" });
    store
      .listThreads()
      .then((threads) => setLoad({ state: "ready", threads }))
      .catch(() => setLoad({ state: "failed" }));
  };

  const note = (key: string, label: string) => [{ key, label, disabled: true }];
  const items =
    load.state === "loading"
      ? note("_loading", "Loading…")
      : load.state === "failed"
        ? note("_failed", "Couldn't load past chats")
        : load.threads.length === 0
          ? note("_empty", "No past chats yet")
          : load.threads.map((t) => ({
              key: t.id,
              disabled,
              label: (
                <span className={styles.pastChat} aria-current={t.id === currentId || undefined}>
                  <span className={styles.pastChatTitle}>{t.title}</span>
                  <span className={styles.pastChatTime}>{timeAgo(t.updatedAt)}</span>
                </span>
              ),
            }));

  return (
    <Tooltip title="Past chats">
      <Dropdown
        trigger={["click"]}
        onOpenChange={(open) => open && refresh()}
        menu={{
          selectable: true,
          selectedKeys: currentId ? [currentId] : [],
          onClick: ({ key }) => key !== currentId && onPick(key),
          items,
        }}
      >
        <button type="button" aria-label="Past chats" className={className}>
          <History size={15} />
        </button>
      </Dropdown>
    </Tooltip>
  );
}
