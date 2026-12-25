import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Flex, Popconfirm, Tooltip, Typography } from "antd";
import { Copy, Trash2 } from "lucide-react";
import type { Step } from "@common/session";
import { toPlaywright } from "./utils/playwright";
import { groupByTab } from "./utils/steps";

/**
 * The confirmed steps on a bug: numbered sentences, deletable one at a time, and
 * exportable as a Playwright spec.
 *
 * Steps can be deleted, never reordered — a recording is a chronology, and
 * rewriting it invites fiction. There are deliberately no drag handles or move
 * buttons here.
 */
export default function StepList({
  steps,
  onDelete,
}: {
  steps: Step[];
  onDelete?: (stepId: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  // Holds the pending "revert the Copied label" timer so it can be cleared —
  // both on unmount (the panel can close within the 1.5s window, most often
  // right after a copy) and before starting a new one on a repeat click.
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
  const groups = useMemo(() => groupByTab(steps), [steps]);
  const multiTab = useMemo(() => new Set(steps.map((s) => s.tabId)).size > 1, [steps]);

  // The row number shown to the user (and baked into zidl-step-N / "Delete step N")
  // must stay continuous across tab groups and stable across re-renders. It is
  // derived from each step's *position* in the flattened, already-grouped list —
  // not from step.id — so that two steps sharing an id (which should not happen,
  // but numbering must not depend on it) still get distinct, contiguous numbers.
  const numberedGroups = useMemo(() => {
    let position = 0;
    return groups.map((group) => ({
      tab: group.tab,
      steps: group.steps.map((step) => {
        position += 1;
        return { step, number: position };
      }),
    }));
  }, [groups]);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  if (steps.length === 0) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(toPlaywright(steps));
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked (no permission / insecure origin) — nothing to do */
    }
  };

  return (
    <Flex vertical gap={4} data-testid="zidl-step-list">
      <Flex align="center" justify="space-between">
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
          Steps to reproduce ({steps.length})
        </Typography.Text>
        <Button
          size="small"
          type="link"
          aria-label="Copy as Playwright test"
          icon={<Copy size={12} />}
          style={{ fontSize: 11, padding: 0, height: "auto" }}
          onClick={handleCopy}
        >
          {copied ? "Copied" : "Playwright"}
        </Button>
      </Flex>

      {numberedGroups.map((group, gi) => (
        <Flex vertical gap={2} key={`${group.tab}-${gi}`}>
          {multiTab && (
            <Typography.Text type="secondary" style={{ fontSize: 10 }}>
              Tab {group.tab}
            </Typography.Text>
          )}
          {group.steps.map(({ step, number }) => (
            <Flex
              // Position, not step.id, disambiguates the key: a duplicate id
              // must not make React treat two distinct rows as the same node.
              key={`${step.id}-${number}`}
              align="center"
              gap={6}
              data-testid={`zidl-step-${number}`}
            >
              <Typography.Text type="secondary" style={{ fontSize: 11, minWidth: 16 }}>
                {number}
              </Typography.Text>
              <Typography.Text style={{ fontSize: 12, flex: 1 }} ellipsis={{ tooltip: step.label }}>
                {step.label}
              </Typography.Text>
              {onDelete && (
                <Tooltip title="Remove this step">
                  <Popconfirm
                    title="Delete this step?"
                    okText="Delete"
                    cancelText="Cancel"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => onDelete(step.id)}
                  >
                    <Button
                      size="small"
                      type="text"
                      aria-label={`Delete step ${number}`}
                      icon={<Trash2 size={12} />}
                    />
                  </Popconfirm>
                </Tooltip>
              )}
            </Flex>
          ))}
        </Flex>
      ))}
    </Flex>
  );
}
