import { Suspense } from "react";
import { OverviewPanel } from "@/components/overview-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Overview · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Overview" description="Security posture at a glance." />
      <Suspense>
        <OverviewPanel />
      </Suspense>
    </>
  );
}
