import type { CSSProperties } from "react";
import styles from "./PinMarkers.module.css";

/** A border over an element's box, filled when `filled`. Never takes the pointer. */
export default function ElementOutline({
  rect,
  color = "#6965db",
  emphasised = false,
  filled = false,
  label,
  testId = "zidl-element-outline",
}: {
  rect: { left: number; top: number; width: number; height: number };
  color?: string;
  emphasised?: boolean;
  /** Add the see-through fill. */
  filled?: boolean;
  /** A small tag on the outline's top edge. */
  label?: string;
  testId?: string;
}) {
  return (
    <span
      className={`${styles.outline}${filled ? ` ${styles.outlineFilled}` : ""}${emphasised ? ` ${styles.outlineFocused}` : ""}`}
      data-filled={filled ? "true" : undefined}
      data-testid={testId}
      style={
        {
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          "--zidl-pin-color": color,
        } as CSSProperties
      }
    >
      {label && <span className={styles.outlineLabel}>{label}</span>}
    </span>
  );
}
