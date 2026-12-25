import type { PinComment, Task } from "@common/session";

/**
 * A comment in the shape ChatPanel already takes. The id is the comment's, so
 * the chat thread is keyed on it; the pin carries the file into the prompt.
 */
export function commentAsChatSubject(c: PinComment): Task {
  const description = (c.replies ?? [])
    .map((r) => `${r.authorName ?? "Someone"}: ${r.text}`)
    .join("\n");
  return {
    id: c.id,
    route: c.route,
    pin: c.pin,
    title: c.text,
    description,
    severity: "med",
    status: c.resolvedAt ? "fixed" : "open",
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}
