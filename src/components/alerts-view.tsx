"use client";

import { useSearchParams } from "next/navigation";
import { AlertHistory } from "@/components/alert-history";
import { LiveAlerts } from "@/components/live-alerts";
import { ViewTabs } from "@/components/view-tabs";

export function AlertsView() {
  const params = useSearchParams();
  const history = params.get("view") === "history";
  return (
    <>
      <ViewTabs path="/alerts" history={history} />
      {history ? <AlertHistory params={params} /> : <LiveAlerts />}
    </>
  );
}
