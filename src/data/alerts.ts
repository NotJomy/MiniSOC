import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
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
  "id, created_at, rule_id, severity, subject, event_count, first_seen, last_seen, user_name, acknowledged_at";

export async function fetchRecentAlerts(
  client: SupabaseClient,
  signal?: AbortSignal,
): Promise<AlertRow[]> {
  const query = client
    .from("alerts")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(MAX_LIVE_ALERTS);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error("Could not load alerts");
  return parseAlertRows(data);
}

/** The newest alerts, plus the open critical ones that a flood of others would leave out. */
export async function fetchOverviewAlerts(
  client: SupabaseClient,
  signal: AbortSignal,
): Promise<AlertRow[]> {
  const critical = client
    .from("alerts")
    .select(COLUMNS)
    .eq("severity", "critical")
    .is("acknowledged_at", null)
    .order("created_at", { ascending: false })
    .limit(MAX_LIVE_ALERTS)
    .abortSignal(signal);
  const [recent, { data, error }] = await Promise.all([fetchRecentAlerts(client, signal), critical]);
  if (error) throw new Error("Could not load alerts");
  const known = new Set(recent.map((alert) => alert.id));
  return [...recent, ...parseAlertRows(data).filter((alert) => !known.has(alert.id))];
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
  if (filters.status === "open") query = query.is("acknowledged_at", null);
  if (filters.status === "acknowledged") query = query.not("acknowledged_at", "is", null);
  // See fetchEventPage: `lte` is what lets Postgres start reading the index at the cursor.
  if (cursor) query = query.lte("created_at", cursor.time).or(afterCursor("created_at", cursor));

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (error) throw new Error("Could not load alerts");
  return toPage(data, (row) => row.created_at, parseAlertRows);
}

/** The alert is gone: the cleanup deletes old ones, and Realtime does not announce it. */
export class AlertNotFoundError extends Error {}

/** Acknowledges or reopens an alert of the caller. Returns when it was acknowledged, null if open. */
export async function setAlertAcknowledged(
  client: SupabaseClient,
  id: string,
  acknowledged: boolean,
): Promise<string | null> {
  const { data, error } = await client.rpc("set_alert_acknowledged", {
    p_id: id,
    p_acknowledged: acknowledged,
  });
  if (error?.code === "P0002") throw new AlertNotFoundError();
  if (error) throw new Error("Could not update the alert");
  return z.string().nullable().parse(data);
}

export function subscribeToAlerts(
  client: SupabaseClient,
  userId: string,
  handlers: InsertHandlers<AlertRow>,
): Promise<() => void> {
  return subscribeToInserts(client, userId, "alerts", alertRowSchema, handlers);
}
