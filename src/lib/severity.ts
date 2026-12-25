import type { Severity } from "@/lib/events";

/**
 * One color per severity everywhere: badges, legends and charts, defined in globals.css. Checked
 * for color-blind and normal vision with neighbors touching (stacked bars).
 */
export const severityColor: Record<Severity, string> = {
  info: "bg-severity-info",
  low: "bg-severity-low",
  medium: "bg-severity-medium",
  high: "bg-severity-high",
  critical: "bg-severity-critical",
};

/** The same colors for SVG. */
export const severityFill: Record<Severity, string> = {
  info: "var(--color-severity-info)",
  low: "var(--color-severity-low)",
  medium: "var(--color-severity-medium)",
  high: "var(--color-severity-high)",
  critical: "var(--color-severity-critical)",
};

/** Most severe first. */
export const severities: readonly Severity[] = ["critical", "high", "medium", "low", "info"];
