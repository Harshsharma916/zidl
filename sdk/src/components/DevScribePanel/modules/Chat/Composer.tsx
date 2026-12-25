import { useEffect, useRef, useState } from "react";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { Button, Input, Tooltip } from "antd";
import { ArrowUp, Camera, MapPin, Network, Square, SquareDashedMousePointer, SquareTerminal, X } from "lucide-react";
import { SCREENSHOT_ONLY_TEXT } from "./history";
import styles from "./Chat.module.css";

/**
 * One box: the context chip, the input, and a footer carrying pin, the model
 * and send. Enter sends; Stop cancels a running turn.
 */
export default function Composer({
  chipLabel,
  onClearChip,
  disabled,
  running,
  creatingProject,
  value,
  onChange,
  onSend,
  onStop,
  tip,
  modelLabel,
  onConnect,
  onPin,
  shareConsole = false,
  onToggleShareConsole,
  image = null,
  onClearImage,
  onScreenshot,
  screenshotBlocked = null,
  network = null,
  onToggleNetwork,
  onClearNetwork,
  focusSignal = 0,
}: {
  chipLabel: string | null;
  onClearChip: () => void;
  disabled: boolean;
  running: boolean;
  /** A project is being minted before this message can be saved. */
  creatingProject?: boolean;
  /** Owned by the panel: collapsing unmounts this box, and the draft stays. */
  value: string;
  onChange: (text: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  /** A quiet line docked on top of the box. */
  tip?: React.ReactNode;
  modelLabel?: string | null;
  /** Set while no model is usable; the footer offers it in place of the model. */
  onConnect?: () => void;
  onPin?: () => void;
  /** Whether console errors go to the model; off until the reader turns it on. */
  shareConsole?: boolean;
  onToggleShareConsole?: () => void;
  /** A screenshot waiting to go with the next message. */
  image?: { dataUrl: string } | null;
  onClearImage?: () => void;
  /** Arms a screenshot; absent where capture is unavailable. */
  onScreenshot?: () => void;
  /** Why the model cannot take a screenshot right now, if it cannot. */
  screenshotBlocked?: string | null;
  /** The network recording: on or off, and how many calls wait to be sent. */
  network?: { recording: boolean; count: number } | null;
  onToggleNetwork?: () => void;
  onClearNetwork?: () => void;
  /** Bumped to pull focus into the input, e.g. after "Ask AI". */
  focusSignal?: number;
}) {
  const inputRef = useRef<TextAreaRef>(null);
  useEffect(() => {
    if (focusSignal) inputRef.current?.focus();
  }, [focusSignal]);

  // A screenshot the model cannot take would be dropped without a word.
  const imageStuck = Boolean(image && screenshotBlocked);
  const send = () => {
    const trimmed = value.trim();
    if ((!trimmed && !image) || disabled || running || imageStuck) return;
    onChange("");
    onSend(trimmed || SCREENSHOT_ONLY_TEXT);
  };

  return (
    <div className={styles.composer}>
      <div className={`${styles.box}${tip ? ` ${styles.boxTipped}` : ""}`}>
        {tip && <div className={styles.tip}>{tip}</div>}
        {chipLabel && (
          <span className={styles.chip} data-testid="zidl-chat-chip">
            <MapPin size={11} />
            <span className={styles.chipLabel}>{chipLabel}</span>
            <button
              type="button"
              aria-label="Clear context"
              className={styles.chipClear}
              onClick={onClearChip}
            >
              <X size={11} />
            </button>
          </span>
        )}
        {image && (
          <span
            className={`${styles.imageChip}${imageStuck ? ` ${styles.imageChipStuck}` : ""}`}
            data-testid="zidl-chat-image"
            title={imageStuck ? screenshotBlocked ?? undefined : undefined}
          >
            <img src={image.dataUrl} alt="Screenshot to send" className={styles.imageThumb} />
            {onClearImage && (
              <button
                type="button"
                aria-label="Remove screenshot"
                className={styles.chipClear}
                onClick={onClearImage}
              >
                <X size={11} />
              </button>
            )}
          </span>
        )}
        {network && (network.recording || network.count > 0) && (
          <span className={styles.chip} data-testid="zidl-chat-network">
            {network.recording ? <span className={styles.recDot} /> : <Network size={11} />}
            <span className={styles.chipLabel}>
              {network.recording ? "Recording network · " : ""}
              {network.count} call{network.count === 1 ? "" : "s"}
            </span>
            {!network.recording && network.count > 0 && onClearNetwork && (
              <button
                type="button"
                aria-label="Discard network calls"
                className={styles.chipClear}
                onClick={onClearNetwork}
              >
                <X size={11} />
              </button>
            )}
          </span>
        )}
        <Input.TextArea
          ref={inputRef}
          variant="borderless"
          className={styles.input}
          placeholder={creatingProject ? "Creating project…" : "Ask Zidl to fix this…"}
          value={value}
          disabled={disabled}
          autoSize={{ minRows: 2, maxRows: 8 }}
          onChange={(e) => onChange(e.target.value)}
          onPressEnter={(e) => {
            if (e.shiftKey) return;
            e.preventDefault();
            send();
          }}
        />
        <div className={styles.footer}>
          <div className={styles.footerLeft}>
            {/* Always a selector: the pick outlines the element and becomes the
                chat's context. The Settings pin style is the toolbar's only. */}
            {onPin && (
              <Tooltip title="Select an element">
                <button
                  type="button"
                  aria-label="Select an element"
                  className={styles.footerBtn}
                  onClick={onPin}
                >
                  <SquareDashedMousePointer size={14} />
                </button>
              </Tooltip>
            )}
            {onScreenshot && (
              <Tooltip title={screenshotBlocked ?? "Screenshot an area"}>
                <button
                  type="button"
                  aria-label="Screenshot an area"
                  className={styles.footerBtn}
                  onClick={onScreenshot}
                  disabled={Boolean(screenshotBlocked)}
                >
                  <Camera size={14} />
                </button>
              </Tooltip>
            )}
            {onToggleNetwork && (
              <Tooltip title={network?.recording ? "Stop recording network calls" : "Record network calls"}>
                <button
                  type="button"
                  aria-label={network?.recording ? "Stop recording network calls" : "Record network calls"}
                  aria-pressed={Boolean(network?.recording)}
                  className={`${styles.footerBtn}${network?.recording ? ` ${styles.footerBtnRec}` : ""}`}
                  onClick={onToggleNetwork}
                  data-testid="zidl-record-network"
                >
                  <Network size={14} />
                </button>
              </Tooltip>
            )}
            {onToggleShareConsole && (
              <Tooltip title={shareConsole ? "Console errors are shared with the model" : "Share console errors with the model"}>
                <button
                  type="button"
                  aria-label="Share console errors"
                  aria-pressed={shareConsole}
                  className={`${styles.footerBtn}${shareConsole ? ` ${styles.footerBtnOn}` : ""}`}
                  onClick={onToggleShareConsole}
                  data-testid="zidl-share-console"
                >
                  <SquareTerminal size={14} />
                </button>
              </Tooltip>
            )}
            {onConnect ? (
              <Button
                variant="text"
                size="small"
                style={{ fontSize: 12, border: "none" }}
                onClick={onConnect}
              >
                Connect a model
              </Button>
            ) : (
              modelLabel && <span className={styles.model}>{modelLabel}</span>
            )}
          </div>
          {running ? (
            <Tooltip title="Stop">
              <Button
                size="small"
                shape="circle"
                className={styles.send}
                aria-label="Stop"
                icon={<Square size={10} fill="currentColor" />}
                onClick={onStop}
              />
            </Tooltip>
          ) : (
            <Button
              size="small"
              shape="circle"
              className={styles.send}
              aria-label="Send"
              icon={<ArrowUp size={15} />}
              disabled={disabled || imageStuck}
              onClick={send}
            />
          )}
        </div>
      </div>
    </div>
  );
}
