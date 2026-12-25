"use client";

import { AlertsTable } from "@/components/alerts-table";
import { ConnectionStatusLine } from "@/components/connection-status";
import { SimulateControls } from "@/components/simulate-controls";
import { fetchRecentAlerts, subscribeToAlerts } from "@/data/alerts";
import { useLiveRows, type LiveSource } from "@/hooks/use-live-rows";
import { MAX_LIVE_ALERTS, type AlertRow } from "@/lib/alerts";

const source: LiveSource<AlertRow> = {
  fetch: fetchRecentAlerts,
  subscribe: subscribeToAlerts,
  time: (alert) => alert.created_at,
  limit: MAX_LIVE_ALERTS,
};

export function LiveAlerts() {
  const { rows, status, replaceRow } = useLiveRows(source);

  return (
    <section>
      <SimulateControls />
      <ConnectionStatusLine status={status} summary={`${rows.length} alerts`} />
      <AlertsTable alerts={rows} onChange={replaceRow} />
    </section>
  );
}
