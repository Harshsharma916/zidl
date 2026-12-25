import { createPortal } from "react-dom";
import { Button, Popconfirm, Tooltip } from "antd";
import { Pause, Play, Square } from "lucide-react";
import { useToolbarSlot } from "./hooks/useToolbarSlot";
import styles from "./RecorderStrip.module.css";

/**
 * What the recorder is doing. `idle` covers both "never started" and "stopped",
 * which are the same thing to the user: nothing is being captured and there is
 * no buffer to attach.
 */
export type RecorderState = "idle" | "recording" | "paused";


/**
 * The always-on recorder's control surface: what has been captured, and the two
 * things a tester wants to do about it. It rides at the right end of the
 * drawing toolbar, falling back to a free-standing pill when there is none.
 *
 * The strip is always on screen because it is now the only
 * way to arm the recorder: nothing is captured until Start is pressed. Stop
 * discards the take outright — the way a recording reaches a bug is by marking
 * one, which stops the recorder and attaches the buffer in the same move.
 */
export default function RecorderStrip({
  shadowRoot,
  state,
  count,
  onStart,
  onPause,
  onResume,
  onStop,
}: {
  shadowRoot: ShadowRoot;
  state: RecorderState;
  count: number;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}) {
  const slot = useToolbarSlot(shadowRoot);
  const idle = state === "idle";
  const paused = state === "paused";

  const strip = (
    <div
      data-testid="zidl-recorder-strip"
      data-state={state}
      className={`${styles.strip} ${slot ? styles.docked : styles.free}${idle || paused ? ` ${styles.paused}` : ""}`}
      style={slot ? undefined : { left: "50%" }}
    >
      <span className={styles.dot} aria-hidden />
      <span className={styles.label}>
        {idle
          ? "Record steps"
          : `${paused ? "Paused" : "Recording"} · ${count} step${count === 1 ? "" : "s"}`}
      </span>

      {idle ? (
        <Tooltip title="Start recording the steps you take">
          <Button
            size="small"
            type="primary"
            aria-label="Start recording"
            icon={<Play size={13} />}
            onClick={onStart}
          />
        </Tooltip>
      ) : (
        <>
          <Tooltip title={paused ? "Resume recording" : "Pause recording"}>
            <Button
              size="small"
              type="text"
              aria-label={paused ? "Resume recording" : "Pause recording"}
              icon={paused ? <Play size={14} /> : <Pause size={14} />}
              onClick={paused ? onResume : onPause}
            />
          </Tooltip>
          <Tooltip title="Discard this recording">
            <Popconfirm
              title="Discard this recording?"
              description="The steps captured so far are lost."
              okText="Discard"
              cancelText="Cancel"
              okButtonProps={{ danger: true }}
              onConfirm={onStop}
            >
              <Button
                size="small"
                type="text"
                danger
                aria-label="Stop and discard recording"
                icon={<Square size={13} />}
              />
            </Popconfirm>
          </Tooltip>
        </>
      )}
    </div>
  );

  return slot ? createPortal(strip, slot) : strip;
}
