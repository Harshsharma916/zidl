import type { LucideIcon } from "lucide-react";
import { Tooltip } from "antd";
import styles from "./IconSwitch.module.css";

export interface IconSwitchOption<T extends string> {
  value: T;
  label: string;
  Icon: LucideIcon;
}

/**
 * A two-way choice drawn as a pill with an icon per side and a thumb under the
 * current one — the Settings twin of the toolbar's draw/interact switch. Each
 * side is a radio named by its label, so the choice reads out loud and in tests.
 */
export default function IconSwitch<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [IconSwitchOption<T>, IconSwitchOption<T>];
  onChange: (value: T) => void;
}) {
  const second = value === options[1].value;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`${styles.track}${second ? ` ${styles.second}` : ""}`}
    >
      <span className={styles.thumb} aria-hidden />
      {options.map(({ value: v, label: optLabel, Icon }) => (
        <Tooltip key={v} title={optLabel}>
          <button
            type="button"
            role="radio"
            aria-checked={v === value}
            aria-label={optLabel}
            className={styles.option}
            onClick={() => v !== value && onChange(v)}
          >
            <Icon size={15} />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
