import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToInserts, type InsertHandlers } from "@/data/realtime";
import { eventRowSchema, MAX_LIVE_EVENTS, type EventRow, parseEventRows, type NewEvent } from "@/lib/events";
import {
  afterCursor,
  PAGE_SIZE,
  rangeStart,
  toPage,
  type Cursor,
  type EventFilters,
  type Page,
} from "@/lib/history";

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

/** One page of the event history, newest first. RLS limits it to the caller's own events. */
export async function fetchEventPage(
  client: SupabaseClient,
  filters: EventFilters,
  cursor: Cursor | null,
  nowMs: number,
): Promise<Page<EventRow>> {
  let query = client.from("events").select(COLUMNS);
  const start = rangeStart(filters.range, nowMs);
  if (start) query = query.gte("ts", start);
  if (filters.severity) query = query.eq("severity", filters.severity);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.outcome) query = query.eq("outcome", filters.outcome);
  if (filters.ip) query = query.eq("src_ip", filters.ip);
  // `lte` is redundant, but unlike `or` it lets Postgres start reading the index at the cursor.
  if (cursor) query = query.lte("ts", cursor.time).or(afterCursor("ts", cursor));

  const { data, error } = await query
    .order("ts", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (error) throw new Error("Could not load events");
  return toPage(data, (row) => row.ts, parseEventRows);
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
