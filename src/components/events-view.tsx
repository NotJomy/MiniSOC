"use client";

import { useSearchParams } from "next/navigation";
import { EventHistory } from "@/components/event-history";
import { LiveEvents } from "@/components/live-events";
import { ViewTabs } from "@/components/view-tabs";

export function EventsView() {
  const params = useSearchParams();
  const history = params.get("view") === "history";
  return (
    <>
      <ViewTabs path="/events" history={history} />
      {history ? <EventHistory params={params} /> : <LiveEvents />}
    </>
  );
}
