// Where THIS machine keeps the repos it has seen, so a pin filed on someone
// else's laptop can still be opened here.
//
// A detected source path is absolute and belongs to whoever pinned it:
// `/Users/alice/code/shop/src/pages/Cart.tsx`. Handed to an editor on another
// machine it resolves to nothing, and a protocol link that resolves to nothing
// fails silently — the reader clicks "Open in code" and the editor sits there.
//
// The portable half of that path is `shop/src/pages/Cart.tsx` (see
// splitSourceLocation); only the prefix is about a particular laptop. So we
// learn this machine's prefix from the pins captured ON it — every local
// detection reports a real local path — and rejoin a foreign pin onto it.
//
// localStorage, not the session store: it describes the machine, not the work,
// and it must be readable synchronously while rendering a task card. Every
// access is guarded — storage throws in sandboxed hosts, and the SDK degrades
// to "no root known" rather than throwing into the host page.

import { splitSourceLocation } from "@common/sourcePath";
import { isAbsoluteSourcePath } from "@/components/DevScribePanel/modules/Tasks/utils/editorLink";
import { readSlice, writeSlice } from "@/utils/store";

interface Stored {
  /** repo folder -> the prefix above it on this machine. */
  roots: Record<string, string>;
  /** A prefix typed in Settings, for a repo this machine has never pinned in. */
  override: string;
}

const EMPTY: Stored = { roots: {}, override: "" };

function read(): Stored {
  return readSlice("sourceRoots", (raw) => {
    const o = raw as Partial<Stored> | null | undefined;
    if (!o || typeof o !== "object") return EMPTY;
    const roots: Record<string, string> = {};
    // Field by field: one bad entry must not discard the rest.
    for (const [repo, prefix] of Object.entries(o.roots ?? {})) {
      if (typeof repo === "string" && typeof prefix === "string") roots[repo] = prefix;
    }
    return { roots, override: typeof o.override === "string" ? o.override : "" };
  });
}

function write(next: Stored): void {
  writeSlice("sourceRoots", next);
}

export function readLocalRoots(): Record<string, string> {
  return read().roots;
}

export function readRootOverride(): string {
  return read().override;
}

export function writeRootOverride(prefix: string): void {
  write({ ...read(), override: prefix.trim() });
}

/**
 * Learn this machine's prefix from a path detected here.
 *
 * Called on the capture path, where the path came from the running app's own
 * debug data and is therefore true of this machine by construction. A path with
 * no recognisable source root teaches nothing and is dropped rather than
 * guessed at.
 */
export function rememberLocalRoot(file?: string): void {
  if (!isAbsoluteSourcePath(file)) return;
  const loc = splitSourceLocation(file);
  if (!loc?.repo || !loc.prefix) return;
  const current = read();
  if (current.roots[loc.repo] === loc.prefix) return;
  write({ ...current, roots: { ...current.roots, [loc.repo]: loc.prefix } });
}

/** Trailing slashes off, and the repo folder off if the reader included it. */
function normaliseRoot(prefix: string, repo: string): string {
  const trimmed = prefix.trim().replace(/[\\/]+$/, "").replace(/\\/g, "/");
  return trimmed.endsWith(`/${repo}`) ? trimmed.slice(0, -(repo.length + 1)) : trimmed;
}

/**
 * The stored path as it exists on THIS machine, or undefined when this machine
 * cannot vouch for it.
 *
 * Undefined is not a failure — it is the difference between "I know where this
 * file is" and "I am guessing", and the caller uses it to decide whether to
 * open a link straight away or ask the dev server, which knows its own root.
 */
export function toLocalSourcePath(file?: string): string | undefined {
  if (!isAbsoluteSourcePath(file)) return undefined;
  const loc = splitSourceLocation(file);
  if (!loc?.repo) return undefined;
  const { roots, override } = read();
  // A learned root was observed on this machine; an override was typed. Trust
  // the observation.
  const root = roots[loc.repo] ?? (override ? normaliseRoot(override, loc.repo) : "");
  if (!root) return undefined;
  return `${root}/${loc.repo}/${loc.rel}`;
}
