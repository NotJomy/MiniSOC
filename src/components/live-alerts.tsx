"use client";

import { AlertsTable } from "@/components/alerts-table";
import { emptyText } from "@/components/connection-status";
import { LiveToolbar } from "@/components/live-toolbar";
import { fetchRecentAlerts, subscribeToAlerts } from "@/data/alerts";
import { useLiveRows, type LiveSource } from "@/hooks/use-live-rows";
import { MAX_LIVE_ALERTS, newestFirst, type AlertRow } from "@/lib/alerts";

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
      <LiveToolbar status={status} summary={`${rows.length} alerts`} />
      <AlertsTable alerts={newestFirst(rows)} onChange={replaceRow} empty={emptyText(status, "alerts")} />
    </section>
  );
}
