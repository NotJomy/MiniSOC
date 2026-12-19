"use client";

import { useEffect, useState } from "react";
import { EventsTable } from "@/components/events-table";
import { SimulateControls } from "@/components/simulate-controls";
import { fetchRecentEvents, subscribeToEvents, type ConnectionStatus } from "@/data/events";
import { ensureSession, getBrowserClient } from "@/data/supabase/browser";
import { mergeEvents, type EventRow } from "@/lib/events";
import { cn } from "@/lib/utils";

const FLUSH_MS = 250;

const statusLabel: Record<ConnectionStatus | "error", string> = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
  error: "Unavailable",
};

export function LiveEvents() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [status, setStatus] = useState<ConnectionStatus | "error">("connecting");

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    let buffer: EventRow[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Batch bursts into one render.
    const push = (incoming: EventRow[]) => {
      buffer.push(...incoming);
      timer ??= setTimeout(() => {
        const batch = buffer;
        buffer = [];
        timer = undefined;
        setEvents((current) => mergeEvents(current, batch));
      }, FLUSH_MS);
    };

    async function start() {
      const userId = await ensureSession();
      const client = getBrowserClient();
      const backfill = () =>
        fetchRecentEvents(client).then(
          (rows) => !cancelled && push(rows),
          () => !cancelled && setStatus("error"),
        );

      await backfill();
      if (cancelled) return;
      const stop = await subscribeToEvents(client, userId, {
        onInsert: (event) => push([event]),
        onReady: () => void backfill(),
        onStatus: setStatus,
      });
      if (cancelled) stop();
      else unsubscribe = stop;
    }

    start().catch(() => !cancelled && setStatus("error"));

    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, []);

  return (
    <section>
      <SimulateControls />
      <p className="mb-3 flex items-center gap-2 text-sm" role="status">
        <span className={cn("size-2", status === "live" ? "bg-emerald-500" : "bg-amber-500")} />
        {statusLabel[status]}
        <span className="text-muted-foreground">· {events.length} events</span>
      </p>

      <EventsTable events={events} />
    </section>
  );
}
