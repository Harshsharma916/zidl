import type { CSSProperties, ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import styles from "./Alert.module.css";

export type AlertTone = "info" | "warning" | "error" | "success";

const ICONS: Record<AlertTone, LucideIcon> = {
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
  success: CircleCheck,
};

export interface AlertProps {
  tone?: AlertTone;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons, laid out on their own row under the text so the text keeps the full width. */
  actions?: ReactNode;
  /** Shows a close button when given. */
  onClose?: () => void;
  className?: string;
  style?: CSSProperties;
  "data-testid"?: string;
}

/**
 * The panel's own alert: a tinted card with an icon, a title, an optional
 * description and a row of actions beneath. Tinted from the tone's colour over
 * the panel surface, so it reads in both themes. Warnings and errors announce
 * themselves (role=alert); info and success do not interrupt (role=status).
 */
export default function Alert({
  tone = "info",
  title,
  description,
  actions,
  onClose,
  className,
  style,
  "data-testid": testId,
}: AlertProps) {
  const Icon = ICONS[tone];
  return (
    <div
      role={tone === "warning" || tone === "error" ? "alert" : "status"}
      className={`${styles.alert} ${styles[tone]}${className ? ` ${className}` : ""}`}
      style={style}
      data-testid={testId}
    >
      <Icon className={styles.icon} size={15} aria-hidden />
      <div className={styles.body}>
        <div className={styles.title}>{title}</div>
        {description && <div className={styles.description}>{description}</div>}
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      {onClose && (
        <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      )}
    </div>
  );
}
