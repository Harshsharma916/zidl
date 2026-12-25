import type { Severity } from "@common/session";

export const SEVERITIES: { value: Severity; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "med", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];

/**
 * Largest screenshot that can be attached to a task.
 *
 * Sized backwards from the server's 2 MB request limit, not picked for feel.
 * A screenshot is stored and published as a base64 data URI, and base64 inflates
 * by 4/3 — so the old 2 MB cap produced a ~2.7 MB payload that could never be
 * published at all, failing with an opaque "payload too large" only at publish
 * time, long after the upload appeared to succeed.
 *
 * 1 MB encodes to ~1.33 MB, leaving room for the rest of a publish alongside it.
 */
export const MAX_IMAGE_BYTES = 1_000_000;

/** base64 carries 3 bytes per 4 characters. */
export const BASE64_OVERHEAD = 4 / 3;

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${bytes} bytes`;
}

/**
 * Why the file was rejected, in the user's terms: what they picked, what fits.
 * Derived from MAX_IMAGE_BYTES so the number can never drift from the check.
 */
export function imageTooLargeMessage(size: number): string {
  return `That image is ${formatBytes(size)} — the limit is ${formatBytes(
    MAX_IMAGE_BYTES,
  )}. Attach a smaller one, or crop the screenshot.`;
}
