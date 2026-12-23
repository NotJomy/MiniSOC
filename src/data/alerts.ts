import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToInserts, type InsertHandlers } from "@/data/realtime";
import { alertRowSchema, MAX_LIVE_ALERTS, parseAlertRows, type AlertRow } from "@/lib/alerts";
import {
  afterCursor,
  PAGE_SIZE,
  rangeStart,
  toPage,
  type AlertFilters,
  type Cursor,
  type Page,
} from "@/lib/history";

const COLUMNS =
  "id, created_at, rule_id, severity, subject, event_count, first_seen, last_seen, user_name";

export async function fetchRecentAlerts(client: SupabaseClient): Promise<AlertRow[]> {
  const { data, error } = await client
    .from("alerts")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(MAX_LIVE_ALERTS);
  if (error) throw new Error("Could not load alerts");
  return parseAlertRows(data);
}

/** One page of the alert history, newest first. RLS limits it to the caller's own alerts. */
export async function fetchAlertPage(
  client: SupabaseClient,
  filters: AlertFilters,
  cursor: Cursor | null,
  nowMs: number,
): Promise<Page<AlertRow>> {
  let query = client.from("alerts").select(COLUMNS);
  const start = rangeStart(filters.range, nowMs);
  if (start) query = query.gte("created_at", start);
  if (filters.severity) query = query.eq("severity", filters.severity);
  if (filters.rule) query = query.eq("rule_id", filters.rule);
  // See fetchEventPage: `lte` is what lets Postgres start reading the index at the cursor.
  if (cursor) query = query.lte("created_at", cursor.time).or(afterCursor("created_at", cursor));

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (error) throw new Error("Could not load alerts");
  return toPage(data, (row) => row.created_at, parseAlertRows);
}

export function subscribeToAlerts(
  client: SupabaseClient,
  userId: string,
  handlers: InsertHandlers<AlertRow>,
): Promise<() => void> {
  return subscribeToInserts(client, userId, "alerts", alertRowSchema, handlers);
}
