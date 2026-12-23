import { z } from "zod";
import { alertRowSchema } from "@/lib/alerts";

export const OVERVIEW_POLL_MS = 15_000;

export const overviewRangeSchema = z.enum(["1h", "24h", "7d"]);
export type OverviewRange = z.infer<typeof overviewRangeSchema>;

export const overviewRanges: Record<OverviewRange, string> = {
  "1h": "Last hour",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
};

/** Range in the URL; anything unknown means the default, which the page shows as selected. */
export function parseOverviewRange(value: string | null): OverviewRange {
  const parsed = overviewRangeSchema.safeParse(value);
  return parsed.success ? parsed.data : "24h";
}

const count = z.number().int().nonnegative();

const bucketSchema = z.object({
  t: z.string(),
  info: count,
  low: count,
  medium: count,
  high: count,
  critical: count,
});
export type Bucket = z.infer<typeof bucketSchema>;

/** Result of the `overview_stats` database function. */
export const overviewSchema = z.object({
  from: z.string(),
  to: z.string(),
  totals: z.object({ events: count, failed: count, alerts: count, critical_alerts: count }),
  series: z.array(bucketSchema).max(100),
  alerts_by_rule: z.array(z.object({ rule_id: alertRowSchema.shape.rule_id, count })),
  top_ips: z.array(z.object({ ip: z.string().max(45), count })).max(5),
});
export type Overview = z.infer<typeof overviewSchema>;

/** Start of a bucket in local time; days matter only in the longest range. */
export function formatBucket(t: string, range: OverviewRange): string {
  const date = new Date(t);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (range !== "7d") return time;
  return `${date.toLocaleDateString([], { day: "2-digit", month: "2-digit" })} ${time}`;
}
