import { useRef, useState } from "react";
import { Button, Flex, Mentions } from "antd";
import type { TeamMember } from "@/utils/api";
import { memberLabel } from "../Settings";
import { mentionIdsIn } from "./utils/mentions";

export interface CommentInputProps {
  members: TeamMember[];
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  onSubmit: (text: string, mentionIds: string[]) => void;
  onCancel?: () => void;
}

/**
 * A comment box with @-mentions of team members. Enter posts, Shift+Enter is a
 * newline; Enter while the mention list is open picks a member instead.
 */
export default function CommentInput({
  members,
  placeholder = "Add a comment…",
  submitLabel = "Save",
  autoFocus,
  onSubmit,
  onCancel,
}: CommentInputProps) {
  const [text, setText] = useState("");
  // True while an @-query has matches, so Enter picks rather than posts.
  const picking = useRef(false);
  // Set by onSelect; covers rc-mentions calling it before our keydown.
  const justPicked = useRef(false);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onSubmit(t, mentionIdsIn(t, members));
    setText("");
  };

  return (
    <Flex vertical gap={6}>
      <Mentions
        autoFocus={autoFocus}
        autoSize={{ minRows: 2, maxRows: 6 }}
        placeholder={placeholder}
        value={text}
        onChange={setText}
        options={members.map((m) => ({ value: memberLabel(m), label: memberLabel(m), key: m.id }))}
        onSearch={(q) => {
          const needle = q.toLowerCase();
          picking.current = members.some((m) => memberLabel(m).toLowerCase().includes(needle));
        }}
        onSelect={() => {
          picking.current = false;
          justPicked.current = true;
          queueMicrotask(() => (justPicked.current = false));
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (picking.current) picking.current = false;
            else onCancel?.();
            return;
          }
          if (e.key !== "Enter" || e.shiftKey) return;
          if (picking.current || justPicked.current) return;
          e.preventDefault();
          submit();
        }}
      />
      <Flex justify="flex-end" gap={6}>
        {onCancel && (
          <Button size="small" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button size="small" type="primary" disabled={!text.trim()} onClick={submit}>
          {submitLabel}
        </Button>
      </Flex>
    </Flex>
  );
}
