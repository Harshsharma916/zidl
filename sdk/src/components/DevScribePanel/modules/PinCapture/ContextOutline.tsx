import type { Pin } from "@common/session";
import { anchorRect } from "./utils/anchors";
import { useAnchorTick } from "./hooks/useAnchors";
import ElementOutline from "./ElementOutline";
import styles from "./PinMarkers.module.css";

/** Outlines the element the chat is about, in Select style. */
export default function ContextOutline({ pin }: { pin: Pin }) {
  useAnchorTick();
  const rect = anchorRect(pin);
  if (!rect) return null;
  return (
    <div className={styles.layer} aria-hidden>
      <ElementOutline rect={rect} label="In chat" testId="zidl-context-outline" />
    </div>
  );
}
