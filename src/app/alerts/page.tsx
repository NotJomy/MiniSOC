import { Suspense } from "react";
import { AlertsView } from "@/components/alerts-view";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Alerts · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Alerts" description="Detections raised by rules, live and past." />
      <Suspense>
        <AlertsView />
      </Suspense>
    </>
  );
}
