import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Image, Typography } from "antd";
import { cachedImage, imageSrc, type ChatImagePart, type ImageBytes } from "./chatImage";
import type { ChatMessage } from "@common/chat";
import type { RunStep } from "./hooks/useAgentRun";
import type { ChatThreadStatus } from "./hooks/useChatThread";
import { groupToolRuns, type ToolRun } from "./toolSummary";
import Markdown from "./markdown";
import styles from "./Chat.module.css";

/** A run of tool calls, as one line until asked for the detail. */
function ToolRunLine({ run }: { run: ToolRun }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.toolRun}>
      <button type="button" className={styles.toolRunToggle} onClick={() => setOpen((v) => !v)}>
        {open ? "▾" : "▸"} {run.label}
      </button>
      {open &&
        run.summaries.map((summary, i) => (
          <div key={i} className={styles.step}>
            {summary}
          </div>
        ))}
    </div>
  );
}

/** A screenshot in the thread, from this page's cache or fetched on first show. */
function ThreadImage({
  part,
  taskId,
  loadImage,
}: {
  part: ChatImagePart;
  taskId: string;
  loadImage?: (part: ChatImagePart, taskId: string) => Promise<ImageBytes>;
}) {
  const [bytes, setBytes] = useState<ImageBytes | null>(() => cachedImage(part.imageId) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (bytes || !loadImage) return;
    let live = true;
    loadImage(part, taskId).then(
      (b) => live && setBytes(b),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [bytes, loadImage, part, taskId]);

  return (
    <div className={styles.threadImage} data-testid="zidl-thread-image">
      {bytes ? (
        <Image src={imageSrc(bytes)} alt="Screenshot" />
      ) : (
        <span className={styles.threadImagePending}>
          {failed || !loadImage ? "Screenshot unavailable" : "Loading screenshot…"}
        </span>
      )}
    </div>
  );
}

/** The conversation: saved messages, then whatever is streaming right now. */
export default function ThreadView({
  messages,
  streamingText,
  steps,
  status = "ready",
  running = false,
  loadImage,
}: {
  messages: ChatMessage[];
  streamingText: string;
  steps: RunStep[];
  status?: ChatThreadStatus;
  /** A turn is in flight, which before the first token looks like nothing. */
  running?: boolean;
  /** Fetches a screenshot this page does not hold. */
  loadImage?: (part: ChatImagePart, taskId: string) => Promise<ImageBytes>;
}) {
  // Everything but the step still running folds away; what Claude is doing
  // right now stays legible.
  const settled = steps.slice(0, -1);
  const current = steps.length ? steps[steps.length - 1] : null;
  const settledRun =
    settled.length > 1
      ? groupToolRuns(settled.map((s) => ({ type: "tool" as const, name: s.summary.split(" ")[0], summary: s.summary })))
      : null;

  // Sticks to the bottom unless the reader has scrolled up to read back.
  const threadRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastUserId = useRef<string | undefined>(undefined);
  const latestUserId = [...messages].reverse().find((m) => m.role === "user")?.id;
  const toBottom = () => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(() => {
    // The reader's own new message always brings the thread back down.
    if (latestUserId !== lastUserId.current) {
      if (lastUserId.current !== undefined) atBottom.current = true;
      lastUserId.current = latestUserId;
    }
    if (atBottom.current) toBottom();
  }, [messages, streamingText, steps, running, status, latestUserId]);
  // Screenshots load after the render and grow the thread.
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const onLoad = () => atBottom.current && toBottom();
    el.addEventListener("load", onLoad, true);
    return () => el.removeEventListener("load", onLoad, true);
  }, []);
  const onScroll = () => {
    const el = threadRef.current;
    if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  return (
    <div className={styles.thread} data-testid="zidl-chat-thread" ref={threadRef} onScroll={onScroll}>
      {status === "loading" && (
        <div className={styles.skeleton} data-testid="zidl-thread-loading" aria-busy="true">
          <span />
          <span />
          <span />
        </div>
      )}
      {messages.map((message) => (
        <div key={message.id} className={styles.message} data-role={message.role}>
          {groupToolRuns(message.parts).map((block) =>
            block.kind === "tools" ? (
              <ToolRunLine key={`tools-${block.run.at}`} run={block.run} />
            ) : block.part.type === "text" ? (
              // Only the model's replies are markdown. A reader's own asterisks
              // are theirs, and rendering them would eat what they typed.
              message.role === "assistant" ? (
                <Markdown key={block.at} text={block.part.text} />
              ) : (
                <Typography.Paragraph key={block.at} style={{ marginBottom: 6, whiteSpace: "pre-wrap" }}>
                  {block.part.text}
                </Typography.Paragraph>
              )
            ) : block.part.type === "image" ? (
              <ThreadImage key={block.at} part={block.part} taskId={message.taskId} loadImage={loadImage} />
            ) : block.part.type === "tool" ? (
              <div key={block.at} className={styles.step} data-error={block.part.isError ? "true" : undefined}>
                {block.part.summary}
              </div>
            ) : null,
          )}
          {message.incomplete && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Reply cut short.
            </Typography.Text>
          )}
        </div>
      ))}

      {settledRun?.map((block) =>
        block.kind === "tools" ? (
          <ToolRunLine key={`live-${block.run.at}`} run={block.run} />
        ) : (
          <div key={`live-${block.at}`} className={styles.step}>
            {block.part.type === "tool" ? block.part.summary : null}
          </div>
        ),
      )}
      {settled.length === 1 && (
        <div className={styles.step} data-state={settled[0].state}>
          {settled[0].summary}
        </div>
      )}
      {current && (
        <div className={styles.step} data-state={current.state}>
          {current.summary}
        </div>
      )}
      {streamingText && (
        <div className={styles.message} data-role="assistant">
          <Markdown text={streamingText} />
        </div>
      )}
      {running && !streamingText && (
        <Typography.Text type="secondary" data-testid="zidl-thread-working" style={{ fontSize: 12 }}>
          Working…
        </Typography.Text>
      )}
    </div>
  );
}
