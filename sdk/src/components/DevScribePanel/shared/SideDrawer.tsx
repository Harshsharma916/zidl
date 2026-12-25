import type { ReactNode } from "react";
import { Button, Typography } from "antd";
import { X } from "lucide-react";
import styles from "./SideDrawer.module.css";

/**
 * A panel-height drawer docked against the left edge of the Zidl panel. It
 * floats over the host page, so opening one never moves the toolbar. Only the
 * body scrolls; the header stays put.
 */
export default function SideDrawer({
  title,
  right,
  onClose,
  closeLabel,
  actions,
  closeButton,
  children,
}: {
  title: string;
  /** Distance from the right edge: the width of the panel it sits beside. */
  right: number;
  onClose: () => void;
  /** Named per drawer, so two open drawers never share a button name. */
  closeLabel: string;
  /** Buttons that sit left of the close button, e.g. Save. */
  actions?: ReactNode;
  /** Replaces the close button, for a drawer that asks before closing. */
  closeButton?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className={styles.drawer} style={{ right }} aria-label={title} data-zidl-chrome data-zidl-occluder>
      <div className={styles.header}>
        <Typography.Text strong>{title}</Typography.Text>
        <div className={styles.actions}>
          {actions}
          {closeButton ?? (
            <Button
              type="text"
              size="small"
              aria-label={closeLabel}
              icon={<X size={15} />}
              onClick={onClose}
            />
          )}
        </div>
      </div>
      <div className={styles.body} data-testid="zidl-drawer-body">
        {children}
      </div>
    </aside>
  );
}
