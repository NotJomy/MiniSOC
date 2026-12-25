import { z } from "zod";
import { severities } from "@/lib/severity";

export const MAX_LIVE_ALERTS = 50;

export const ruleNames = {
  brute_force: "Brute-force login",
  port_scan: "Port scan",
  login_after_brute_force: "Login after brute force",
  ingest_quota_reached: "Agent quota reached",
} as const;

export const alertRowSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  rule_id: z.enum(["brute_force", "port_scan", "login_after_brute_force", "ingest_quota_reached"]),
  severity: z.enum(["info", "low", "medium", "high", "critical"]),
  subject: z.string().max(64),
  event_count: z.number().int().positive(),
  first_seen: z.string(),
  last_seen: z.string(),
  user_name: z.string().max(128).nullable(),
  acknowledged_at: z.string().nullable(),
});

export type AlertRow = z.infer<typeof alertRowSchema>;

export const alertStatusSchema = z.enum(["open", "acknowledged"]);

export function alertStatus(alert: Pick<AlertRow, "acknowledged_at">) {
  return alert.acknowledged_at === null ? "open" : "acknowledged";
}

/** Newest first. The alerts of one batch share their time: the most severe goes above the others. */
export function newestFirst(alerts: readonly AlertRow[]): AlertRow[] {
  return [...alerts].sort(
    (a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      // The text decides below the millisecond.
      (a.created_at === b.created_at ? 0 : a.created_at < b.created_at ? 1 : -1) ||
      severities.indexOf(a.severity) - severities.indexOf(b.severity),
  );
}

/** Keeps the valid rows: one malformed row must not hide all the others. */
export function parseAlertRows(rows: readonly unknown[]): AlertRow[] {
  return rows.flatMap((row) => {
    const parsed = alertRowSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}
