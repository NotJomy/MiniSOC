import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToInserts, type InsertHandlers } from "@/data/realtime";
import { eventRowSchema, MAX_LIVE_EVENTS, type EventRow, parseEventRows, type NewEvent } from "@/lib/events";

const COLUMNS = "id, ts, source, severity, action, outcome, src_ip, user_name, host, message";

export async function fetchRecentEvents(client: SupabaseClient): Promise<EventRow[]> {
  const { data, error } = await client
    .from("events")
    .select(COLUMNS)
    .order("ts", { ascending: false })
    .limit(MAX_LIVE_EVENTS);
  if (error) throw new Error("Could not load events");
  return parseEventRows(data);
}

export function subscribeToEvents(
  client: SupabaseClient,
  userId: string,
  handlers: InsertHandlers<EventRow>,
): Promise<() => void> {
  return subscribeToInserts(client, userId, "events", eventRowSchema, handlers);
}

/** Returns the database error code (SQLSTATE) on failure, or null on success. */
export async function insertDemoEvents(
  client: SupabaseClient,
  events: NewEvent[],
): Promise<string | null> {
  const { error } = await client.rpc("insert_demo_events", { p_events: events });
  return error ? error.code || "unknown" : null;
}
