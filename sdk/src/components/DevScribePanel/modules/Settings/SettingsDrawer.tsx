import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, Form, Input, Select, Typography } from "antd";
import {
  MapPin,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  SquareDashedMousePointer,
  Sun,
  X,
} from "lucide-react";
import IconSwitch from "../../shared/IconSwitch";
import { type TeamMember, type TeamSummary } from "@/utils/api";
import { readRootOverride, writeRootOverride } from "@/utils/localSourceRoot";
import type { PinStyle } from "@/utils/uiState";
import SideDrawer from "../../shared/SideDrawer";
import styles from "./SettingsDrawer.module.css";

export interface SettingsDrawerProps {
  onClose: () => void;
  /** Distance from the right edge: the width of the panel or rail it sits beside. */
  right: number;
  mode: "light" | "dark";
  onModeChange: (m: "light" | "dark") => void;
  pinStyle?: PinStyle;
  onPinStyleChange?: (s: PinStyle) => void;
  teams: TeamSummary[];
  teamId: string | null;
  onTeamChange: (id: string) => void;
  members: TeamMember[];
  meId: string | null;
  onMeChange: (id: string) => void;
  /** False when there is no key, no api base, or the fetch failed. */
  teamsAvailable: boolean;
  apiBase?: string;
  zidlKey?: string;
  aiSection?: ReactNode;
  /** Badges the AI model label once the saved model can actually answer. */
  aiConnected?: boolean;
  /** Section the drawer was opened for, scrolled to and focused on arrival. */
  focusSection?: "model" | "identity" | null;
}

/**
 * A member's display name.
 *
 * The server resolves this — including masking an address for a member who
 * never set a name — so no raw email reaches the client. Kept as a function rather than inlined so
 * there is still one place to change if the shape moves again.
 */
export function memberLabel(m: TeamMember): string {
  return m.name;
}

/**
 * Everything about how the panel is set up rather than what it holds: theme,
 * which team, and who you are. Docked to the left of the panel.
 */
export default function SettingsDrawer({
  onClose,
  right,
  mode,
  onModeChange,
  pinStyle = "marker",
  onPinStyleChange,
  teams,
  teamId,
  onTeamChange,
  members,
  meId,
  onMeChange,
  teamsAvailable,
  apiBase,
  zidlKey,
  aiSection,
  aiConnected,
  focusSection,
}: SettingsDrawerProps) {
  const [repoRoot, setRepoRoot] = useState(() => readRootOverride());
  const modelRef = useRef<HTMLDivElement | null>(null);
  const identityRef = useRef<HTMLDivElement | null>(null);
  // Opened by a pin or comment filed under nobody. The hint explains why the
  // drawer appeared; opening Settings by hand is not an occasion to be told off.
  const askingWhoYouAre = focusSection === "identity" && !meId;

  // Opened from "Connect a model": put the model controls in front of the
  // reader instead of the top of the drawer. Focus goes to the first control
  // so the section is announced, not just scrolled past.
  useEffect(() => {
    if (focusSection !== "model") return;
    const host = modelRef.current;
    if (!host) return;
    host.scrollIntoView?.({ block: "start" });
    (
      host.querySelector('[aria-label="Provider"]') as HTMLElement | null
    )?.focus();
  }, [focusSection, aiSection]);

  // Same landing, for the drawer opened to ask who is filing.
  useEffect(() => {
    if (focusSection !== "identity") return;
    const host = identityRef.current;
    if (!host) return;
    host.scrollIntoView?.({ block: "start" });
    (host.querySelector('[aria-label="You"]') as HTMLElement | null)?.focus();
  }, [focusSection, teamsAvailable, members.length]);

  return (
    <SideDrawer
      title="Settings"
      right={right}
      onClose={onClose}
      closeLabel="Close settings"
    >
      <Form layout="vertical" size="middle" component="div">
        <div className={styles.switchRow}>
          <span className={styles.switchLabel}>Theme</span>
          <IconSwitch<"light" | "dark">
            label="Theme"
            value={mode}
            onChange={onModeChange}
            options={[
              { value: "light", label: "Light", Icon: Sun },
              { value: "dark", label: "Dark", Icon: Moon },
            ]}
          />
        </div>

        {onPinStyleChange && (
          <div className={styles.switchRow}>
            <div>
              <span className={styles.switchLabel}>Toolbar pin</span>
              <Typography.Text type="secondary" className={styles.switchHint}>
                {pinStyle === "select"
                  ? "Select element: outline what you hover, click to file a task."
                  : "Marker: drop a pin where you click to file a task."}
              </Typography.Text>
            </div>
            <IconSwitch<PinStyle>
              label="Toolbar pin"
              value={pinStyle}
              onChange={onPinStyleChange}
              options={[
                { value: "marker", label: "Marker", Icon: MapPin },
                {
                  value: "select",
                  label: "Select element",
                  Icon: SquareDashedMousePointer,
                },
              ]}
            />
          </div>
        )}

        <Form.Item label="Team" style={{ marginBottom: 16 }}>
          {teamsAvailable ? (
            <Select
              aria-label="Team"
              value={teamId ?? undefined}
              onChange={(v) => onTeamChange(v)}
              placeholder="Select a team"
              options={teams.map((t) => ({
                value: t.id,
                label: t.name,
                title: t.name,
              }))}
            />
          ) : (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {apiBase
                ? "Teams unavailable — add your Zidl key, or check your connection."
                : "Teams need a Zidl server, and this build is not connected to one."}
            </Typography.Text>
          )}
        </Form.Item>

        {/* Hidden rather than empty when there is nobody to pick: an empty
            dropdown reads as "nobody is on your team", which is not what
            happened. Teams can be reachable and still carry no member rows, so
            the list itself is the condition — matching the task drawer's assignee. */}
        {teamsAvailable && members.length > 0 && (
          <div ref={identityRef}>
            {askingWhoYouAre && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 8 }}
                title="Pick your name so your pins and comments are filed under it."
              />
            )}
            <Form.Item
              label="You"
              style={{ marginBottom: 16 }}
              extra="Used to filter tasks/comments assigned to you or assigned by you."
            >
              <Select
                aria-label="You"
                value={meId ?? undefined}
                onChange={(v) => onMeChange(v)}
                placeholder="Who are you?"
                options={members.map((m) => ({
                  value: m.id,
                  label: memberLabel(m),
                  title: memberLabel(m),
                }))}
              />
            </Form.Item>
          </div>
        )}

        {aiSection && (
          <div ref={modelRef} data-testid="zidl-settings-model">
            <Form.Item
              label={
                <span className={styles.labelRow}>
                  AI model
                  {aiConnected && (
                    <span
                      className={styles.connectedDot}
                      role="img"
                      aria-label="Model connected"
                    />
                  )}
                </span>
              }
              style={{ marginBottom: 16 }}
            >
              {aiSection}
            </Form.Item>
          </div>
        )}

        {/* Only reached when a teammate's pin lands in a repo nothing has been
            pinned in on this machine and the app is not on a dev server that
            can resolve it. Everyone else never needs to open Settings for
            this — the root is learned from their own pins. */}
        <Form.Item
          label="Repo folder on this machine"
          style={{ marginBottom: 16 }}
          extra="Where your checkouts live, so a task pinned on a teammate's machine opens the same file here. Learned from your own pins when you have any."
        >
          <Input
            aria-label="Repo folder on this machine"
            placeholder="/Users/you/code"
            value={repoRoot}
            onChange={(e) => setRepoRoot(e.target.value)}
            onBlur={() => writeRootOverride(repoRoot)}
            onPressEnter={() => writeRootOverride(repoRoot)}
          />
        </Form.Item>
      </Form>
    </SideDrawer>
  );
}
