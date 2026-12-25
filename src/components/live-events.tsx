"use client";

import { EventsTable } from "@/components/events-table";
import { emptyText } from "@/components/connection-status";
import { LiveToolbar } from "@/components/live-toolbar";
import { fetchRecentEvents, subscribeToEvents } from "@/data/events";
import { useLiveRows, type LiveSource } from "@/hooks/use-live-rows";
import { MAX_LIVE_EVENTS, type EventRow } from "@/lib/events";

const source: LiveSource<EventRow> = {
  fetch: fetchRecentEvents,
  subscribe: subscribeToEvents,
  time: (event) => event.ts,
  limit: MAX_LIVE_EVENTS,
};

export function LiveEvents() {
  const { rows, status } = useLiveRows(source);

  return (
    <section>
      <LiveToolbar status={status} summary={`${rows.length} events`} />
      <EventsTable events={rows} empty={emptyText(status, "events")} />
    </section>
  );
}
