import { z } from "zod";

export const MAX_LIVE_EVENTS = 200;

export const eventRowSchema = z.object({
  id: z.uuid(),
  ts: z.string(),
  source: z.enum(["auth", "firewall", "system", "web"]),
  severity: z.enum(["info", "low", "medium", "high", "critical"]),
  action: z.string().max(64),
  outcome: z.enum(["success", "failure", "deny", "allow", "unknown"]),
  src_ip: z.string().nullable(),
  user_name: z.string().max(128).nullable(),
  host: z.string().max(255).nullable(),
  message: z.string().max(1024).nullable(),
});

export type EventRow = z.infer<typeof eventRowSchema>;
export type Severity = EventRow["severity"];

/** Merges incoming rows (deduplicated by id), newest first by `time`, capped to `limit`. */
export function mergeRows<T extends { id: string }>(
  current: readonly T[],
  incoming: readonly T[],
  time: (row: T) => string,
  limit: number,
): T[] {
  const byId = new Map(current.map((row) => [row.id, row]));
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()]
    .sort((a, b) => Date.parse(time(b)) - Date.parse(time(a)))
    .slice(0, limit);
}

export function mergeEvents(
  current: readonly EventRow[],
  incoming: readonly EventRow[],
  limit = MAX_LIVE_EVENTS,
): EventRow[] {
  return mergeRows(current, incoming, (e) => e.ts, limit);
}

/** Shape accepted by the `insert_demo_events` database function. */
export type NewEvent = Pick<EventRow, "ts" | "source" | "severity" | "action" | "outcome"> & {
  category: string;
  src_ip?: string;
  user_name?: string;
  host?: string;
  message?: string;
  metadata?: Record<string, string | number>;
};

/** Keeps the valid rows: one malformed row must not hide all the others. */
export function parseEventRows(rows: readonly unknown[]): EventRow[] {
  return rows.flatMap((row) => {
    const parsed = eventRowSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}
