import type { SupabaseClient } from "@supabase/supabase-js";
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

export type ConnectionStatus = "connecting" | "live" | "reconnecting";

/**
 * Subscribes to new events over the Realtime WebSocket. `onReady` fires every time the
 * stream (re)starts, so the caller can backfill whatever was missed while disconnected.
 * RLS decides which rows arrive; the owner filter only reduces traffic.
 */
export async function subscribeToEvents(
  client: SupabaseClient,
  userId: string,
  handlers: {
    onInsert: (event: EventRow) => void;
    onReady: () => void;
    onStatus: (status: ConnectionStatus) => void;
  },
): Promise<() => void> {
  await client.realtime.setAuth(); // send the user's JWT, not just the public key

  const channel = client
    .channel(`events:${userId}:${crypto.randomUUID()}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "events", filter: `owner_id=eq.${userId}` },
      (payload) => {
        const parsed = eventRowSchema.safeParse(payload.new);
        if (parsed.success) handlers.onInsert(parsed.data);
      },
    )
    // The server confirms the database stream separately from the channel join.
    .on("system", {}, (message: { extension?: string; status?: string }) => {
      if (message.extension !== "postgres_changes") return;
      if (message.status !== "ok") return handlers.onStatus("reconnecting");
      handlers.onStatus("live");
      handlers.onReady();
    })
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") handlers.onStatus("reconnecting");
    });

  return () => {
    void client.removeChannel(channel);
  };
}

/** Returns the database error code (SQLSTATE) on failure, or null on success. */
export async function insertDemoEvents(
  client: SupabaseClient,
  events: NewEvent[],
): Promise<string | null> {
  const { error } = await client.rpc("insert_demo_events", { p_events: events });
  return error ? error.code || "unknown" : null;
}
