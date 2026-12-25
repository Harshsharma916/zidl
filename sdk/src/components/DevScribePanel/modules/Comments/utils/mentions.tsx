import type { ReactNode } from "react";
import type { PinComment } from "@common/session";
import type { TeamMember } from "@/utils/api";
import { memberLabel } from "../../Settings";

/** The letter in an author's bubble; `?` when nobody is named. */
export function initialOf(name?: string): string {
  const c = name?.trim()[0];
  return c ? c.toUpperCase() : "?";
}

const PALETTE = ["#6965db", "#e8590c", "#0ca678", "#d6336c", "#1c7ed6", "#f08c00", "#7048e8", "#2b8a3e"];

/** A stable colour per author, so the same person reads the same everywhere. */
export function colorFor(id?: string): string {
  if (!id) return "#868e96";
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

/** Members whose `@Name` still appears in the text. */
export function mentionIdsIn(text: string, members: TeamMember[]): string[] {
  return members.filter((m) => text.includes(`@${memberLabel(m)}`)).map((m) => m.id);
}

/** Whether the root comment or any reply mentions this member. */
export function mentionsMe(c: PinComment, meId: string | null | undefined): boolean {
  if (!meId) return false;
  if (c.mentionIds?.includes(meId)) return true;
  return (c.replies ?? []).some((r) => r.mentionIds?.includes(meId));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Text with every `@Member` wrapped for highlighting. */
export function MentionText({
  text,
  members,
  className,
}: {
  text: string;
  members: TeamMember[];
  className?: string;
}) {
  const names = members.map(memberLabel).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return <>{text}</>;
  const re = new RegExp(`(@(?:${names.map(escape).join("|")}))`, "g");
  const out: ReactNode[] = text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className={className}>
        {part}
      </span>
    ) : (
      part
    ),
  );
  return <>{out}</>;
}
