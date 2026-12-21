"use client";

import { ConnectionStatusLine } from "@/components/connection-status";
import { EventsTable } from "@/components/events-table";
import { SimulateControls } from "@/components/simulate-controls";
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
      <SimulateControls />
      <ConnectionStatusLine status={status} summary={`${rows.length} events`} />
      <EventsTable events={rows} />
    </section>
  );
}
