import type { Severity } from "@common/session";

// The one severity palette for the panel. Everything that colours by severity
// reads it from here, so a bug looks the same severity wherever it shows up.
export const SEV_COLOR: Record<Severity, string> = {
  low: "blue",
  med: "gold",
  high: "orange",
  critical: "red",
};

// The same scale as CSS colours, for the card's severity edge: antd's preset
// names above are keywords its Tag resolves, not values a border can take.
export const SEV_EDGE: Record<Severity, string> = {
  low: "#4c8dff",
  med: "#faad14",
  high: "#fa8c16",
  critical: "#f5222d",
};
