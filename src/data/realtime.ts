import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZodType } from "zod";

export type ConnectionStatus = "connecting" | "live" | "reconnecting";

export type InsertHandlers<T> = {
  onInsert: (row: T) => void;
  onReady: () => void;
  onStatus: (status: ConnectionStatus) => void;
};

/**
 * Subscribes to new rows of `table` over the Realtime WebSocket. `onReady` fires every time the
 * stream (re)starts, so the caller can backfill whatever was missed while disconnected.
 * RLS decides which rows arrive; the owner filter only reduces traffic.
 */
export async function subscribeToInserts<T>(
  client: SupabaseClient,
  userId: string,
  table: "events" | "alerts",
  schema: ZodType<T>,
  handlers: InsertHandlers<T>,
): Promise<() => void> {
  await client.realtime.setAuth(); // send the user's JWT, not just the public key

  const channel = client
    .channel(`${table}:${userId}:${crypto.randomUUID()}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table, filter: `owner_id=eq.${userId}` },
      (payload) => {
        const parsed = schema.safeParse(payload.new);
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
