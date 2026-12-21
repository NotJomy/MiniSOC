import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToInserts, type InsertHandlers } from "@/data/realtime";
import { alertRowSchema, MAX_LIVE_ALERTS, parseAlertRows, type AlertRow } from "@/lib/alerts";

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

export function subscribeToAlerts(
  client: SupabaseClient,
  userId: string,
  handlers: InsertHandlers<AlertRow>,
): Promise<() => void> {
  return subscribeToInserts(client, userId, "alerts", alertRowSchema, handlers);
}
