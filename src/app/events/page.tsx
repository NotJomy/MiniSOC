import { Suspense } from "react";
import { EventsView } from "@/components/events-view";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Events · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Events" description="Events arriving in real time, and their history." />
      <Suspense>
        <EventsView />
      </Suspense>
    </>
  );
}
