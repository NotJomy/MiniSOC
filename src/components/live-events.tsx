"use client";

import { useEffect, useState } from "react";
import { fetchRecentEvents, subscribeToEvents, type ConnectionStatus } from "@/data/events";
import { ensureSession, getBrowserClient } from "@/data/supabase/browser";
import { mergeEvents, type EventRow, type Severity } from "@/lib/events";
import { cn } from "@/lib/utils";

const FLUSH_MS = 250;

const severityColor: Record<Severity, string> = {
  info: "bg-slate-400",
  low: "bg-sky-500",
  medium: "bg-amber-500",
  high: "bg-orange-600",
  critical: "bg-red-600",
};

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
      <p className="mb-3 flex items-center gap-2 text-sm" role="status">
        <span className={cn("size-2", status === "live" ? "bg-emerald-500" : "bg-amber-500")} />
        {statusLabel[status]}
        <span className="text-muted-foreground">· {events.length} events</span>
      </p>

      <div className="overflow-x-auto border">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted">
            <tr>
              {["Time", "Severity", "Source", "Action", "Outcome", "Source IP", "User", "Message"].map(
                (heading) => (
                  <th key={heading} className="px-3 py-2 font-medium whitespace-nowrap">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                  No events yet.
                </td>
              </tr>
            ) : (
              events.map((e) => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    {new Date(e.ts).toLocaleTimeString()}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className={cn("mr-2 inline-block size-2", severityColor[e.severity])} />
                    {e.severity}
                  </td>
                  <td className="px-3 py-2">{e.source}</td>
                  <td className="px-3 py-2">{e.action}</td>
                  <td className="px-3 py-2">{e.outcome}</td>
                  <td className="px-3 py-2 font-mono">{e.src_ip ?? "—"}</td>
                  <td className="px-3 py-2">{e.user_name ?? "—"}</td>
                  {/* Plain text only: event data is attacker-controlled. */}
                  <td className="max-w-md truncate px-3 py-2">{e.message}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
