import { useState } from "react";
import { Button, Empty, Flex, Input, Popconfirm, Segmented } from "antd";
import { Trash2 } from "lucide-react";
import type { Note } from "@common/session";
import { timeAgo } from "../../utils/timeAgo";
import styles from "./NoteList.module.css";

interface Props {
  notes: Note[];
  currentRoute: string;
  onAdd?: (scope: "route" | "session", text: string, route?: string) => void;
  onDelete?: (id: string) => void;
}

export default function NoteList({
  notes,
  currentRoute,
  onAdd,
  onDelete,
}: Props) {
  const [text, setText] = useState("");
  const [scope, setScope] = useState<"route" | "session">("route");

  const add = () => {
    const t = text.trim();
    if (!t) return;
    onAdd?.(scope, t, scope === "route" ? currentRoute : undefined);
    setText("");
  };

  return (
    <Flex vertical gap="middle">
      <Flex vertical gap={8}>
        <Input.TextArea
          rows={3}
          placeholder="Add a note…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
        />
        <Flex align="center" justify="space-between">
          <Segmented<"route" | "session">
            value={scope}
            onChange={setScope}
            options={[
              { label: "This route", value: "route" },
              { label: "Session", value: "session" },
            ]}
          />
          <Button onClick={add}>Add note</Button>
        </Flex>
      </Flex>

      {notes.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No notes yet" />
      ) : (
        <div className={styles.list}>
          {notes.map((n) => (
            <div key={n.id} className={styles.card}>
              <Popconfirm
                title="Delete this note?"
                okText="Delete"
                cancelText="Cancel"
                okButtonProps={{ danger: true }}
                onConfirm={() => onDelete?.(n.id)}
              >
                <button type="button" className={styles.del} aria-label="Delete note">
                  <Trash2 size={14} />
                </button>
              </Popconfirm>
              <div className={styles.text}>{n.text}</div>
              <div className={styles.footer}>
                <span># {n.scope === "route" ? n.route : "session"}</span>
                <span>·</span>
                <span>{timeAgo(n.createdAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Flex>
  );
}
