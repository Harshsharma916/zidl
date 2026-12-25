import {
  Button,
  Flex,
  Image,
  Popconfirm,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { Check, Clock, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { resolveLabel } from "@common/labels";
import { memberLabel } from "../Settings";
import { SEV_EDGE } from "../../utils/severity";
import { ageTone, formatAge } from "../../utils/taskAge";
import { timeAgo } from "../../utils/timeAgo";
import { routeLabel } from "./utils/routeLabel";
import type { TaskCardProps } from "./types";
import styles from "./TaskCard.module.css";

/**
 * One task, as a row in the list: severity as the left edge, and only what can
 * be read at a glance. Everything else — steps, pin, comments, the fields
 * themselves — is in the drawer the card opens.
 */
export default function TaskCard({
  task,
  selected,
  onSelect,
  onToggleStatus,
  onDelete,
  onAskAi,
  labels,
  members,
  now,
}: TaskCardProps) {
  const fixed = task.status === "fixed";
  const title = task.title || "Untitled";
  const label = resolveLabel(task.label, labels ?? []);
  // How long it has been waiting. `now` comes from the list so every chip in it
  // agrees; a card rendered on its own falls back to reading the clock itself.
  const tone = ageTone(task.createdAt, task.status, now);
  // antd's preset colours have no "default" — passing the word through would be
  // read as a CSS colour and paint the chip with whatever that resolves to.
  const toneColor = tone === "default" ? undefined : tone;

  // Who to name, in order: the live team row (the current name, even if the
  // task stored an older one), then the name denormalized at save time. An id
  // that neither can explain is still an assignment: say so,
  // rather than render as unassigned.
  const member = task.assigneeId
    ? members?.find((m) => m.id === task.assigneeId)
    : undefined;
  const assigneeText = member ? memberLabel(member) : task.assigneeName;

  return (
    <div
      data-testid={`zidl-task-${task.id}`}
      className={`${styles.card}${selected ? ` ${styles.selected}` : ""}`}
      style={{
        borderLeftColor: SEV_EDGE[task.severity],
        opacity: fixed ? 0.6 : 1,
        cursor: onSelect ? "pointer" : undefined,
      }}
      title={`${task.severity} severity`}
      onClick={onSelect ? () => onSelect(task.id) : undefined}
    >
      <Flex vertical gap={4}>
        <Flex align="center" gap={6}>
          {task.image && (
            <Image
              src={task.image}
              alt="screenshot"
              width={20}
              height={20}
              style={{ objectFit: "cover", borderRadius: 4 }}
              preview={{ mask: null }}
            />
          )}
          <Typography.Text
            strong
            ellipsis={{ tooltip: title }}
            style={{ flex: 1, textDecoration: fixed ? "line-through" : "none" }}
          >
            {title}
          </Typography.Text>
          {onAskAi && (
            <Tooltip title="Ask AI">
              <Button
                size="small"
                type="text"
                className={styles.hoverOnly}
                aria-label={`Ask AI about ${title}`}
                icon={<Sparkles size={14} />}
                onClick={(e) => {
                  e.stopPropagation();
                  onAskAi(task);
                }}
              />
            </Tooltip>
          )}
          <Tooltip title={fixed ? "Reopen" : "Mark fixed"}>
            <Button
              size="small"
              type="text"
              aria-label={`Mark ${title} ${fixed ? "open" : "fixed"}`}
              icon={fixed ? <RotateCcw size={14} /> : <Check size={14} />}
              onClick={(e) => {
                e.stopPropagation();
                onToggleStatus?.(task.id, fixed ? "open" : "fixed");
              }}
            />
          </Tooltip>
          {/* Popconfirm clones its child and takes over the click, so the
              button's own handler cannot swallow it — the press has to be
              stopped on a wrapper, or deleting also opens the task. */}
          <span onClick={(e) => e.stopPropagation()}>
            <Popconfirm
              title="Delete this task?"
              okText="Delete"
              cancelText="Cancel"
              okButtonProps={{ danger: true }}
              onConfirm={() => onDelete?.(task.id)}
            >
              <Button
                size="small"
                type="text"
                danger
                aria-label={`Delete ${title}`}
                icon={<Trash2 size={14} />}
              />
            </Popconfirm>
          </span>
        </Flex>

        {task.description && (
          <Typography.Paragraph
            type="secondary"
            className={styles.desc}
            ellipsis={{ rows: 2 }}
          >
            {task.description}
          </Typography.Paragraph>
        )}

        <Flex align="center" gap={6} wrap>
          <Tag
            color={label.color}
            style={{
              marginInlineEnd: 0,
              borderColor: label.color,
              fontSize: 11,
            }}
          >
            {label.name}
          </Tag>
          <Typography.Text type="secondary" className={styles.meta} ellipsis>
            {routeLabel(task.route)}
          </Typography.Text>
          {!assigneeText && task.assigneeId && (
            <Tooltip title="Assigned to someone this panel can’t name — they may have left the team. The assignment is kept.">
              <Tag style={{ margin: 0, fontSize: 11 }}>Unknown member</Tag>
            </Tooltip>
          )}
          {assigneeText && (
            <Typography.Text type="secondary" className={styles.meta}>
              {assigneeText}
            </Typography.Text>
          )}
          <Tooltip title={`Reported ${timeAgo(task.createdAt, now)}`}>
            <Tag
              color={toneColor}
              data-testid="zidl-task-age"
              data-tone={tone}
              variant="outlined"
              // Inline rather than a class: antd injects `.ant-tag { display:
              // inline-block }` at runtime, which lands after our stylesheet at
              // equal specificity and wins.
              style={{
                margin: "0 0 0 auto",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                lineHeight: 1,
                paddingBlock: 3,
                // Tabular figures so the minutes column does not shift under the
                // eye as it ticks, and two cards' clocks compare by position.
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Clock size={11} aria-hidden />
              {formatAge(task.createdAt, now)}
            </Tag>
          </Tooltip>
        </Flex>
      </Flex>
    </div>
  );
}
