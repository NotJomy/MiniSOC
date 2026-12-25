import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToInserts, type InsertHandlers } from "@/data/realtime";
import {
  ATTACK_GAP_MS,
  MAX_ATTACK_EVENTS,
  parseAttackEvents,
  type Attack,
  type AttackEvent,
} from "@/lib/attack";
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

/**
 * Failed logins and denied connections of an attack, up to one silence of the rules after its last
 * alert. RLS limits them to the caller's own events. With too many, the oldest are left out.
 */
export async function fetchAttackEvents(
  client: SupabaseClient,
  attack: Pick<Attack, "subject" | "from" | "to">,
  signal?: AbortSignal,
): Promise<{ events: AttackEvent[]; truncated: boolean }> {
  const query = client
    .from("events")
    .select("id, ts, category, outcome, user_name, port:metadata->>dst_port")
    .eq("src_ip", attack.subject)
    .gte("ts", attack.from)
    .lte("ts", new Date(Date.parse(attack.to) + ATTACK_GAP_MS).toISOString())
    .or("and(category.eq.login,outcome.eq.failure),and(category.eq.network,outcome.eq.deny)")
    .order("ts", { ascending: false })
    .limit(MAX_ATTACK_EVENTS + 1);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error("Could not load the events of the attack");
  return {
    events: parseAttackEvents(data.slice(0, MAX_ATTACK_EVENTS)),
    truncated: data.length > MAX_ATTACK_EVENTS,
  };
}

/** Whether the caller has any event, of any age. */
export async function hasEvents(client: SupabaseClient, signal: AbortSignal): Promise<boolean> {
  const { data, error } = await client.from("events").select("id").limit(1).abortSignal(signal);
  if (error) throw new Error("Could not load events");
  return data.length > 0;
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
