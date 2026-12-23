import type { Severity } from "@/lib/events";

/**
 * One color per severity everywhere: badges, legends and charts. Checked for color-blind and
 * normal vision with neighbors touching (stacked bars); high and critical need the dark red.
 */
export const severityColor: Record<Severity, string> = {
  info: "bg-slate-400",
  low: "bg-sky-500",
  medium: "bg-amber-500",
  high: "bg-orange-600",
  critical: "bg-red-800",
};

/** The same colors for SVG. Tailwind defines these variables because the classes above exist. */
export const severityFill: Record<Severity, string> = {
  info: "var(--color-slate-400)",
  low: "var(--color-sky-500)",
  medium: "var(--color-amber-500)",
  high: "var(--color-orange-600)",
  critical: "var(--color-red-800)",
};

/** Most severe first. */
export const severities: readonly Severity[] = ["critical", "high", "medium", "low", "info"];
