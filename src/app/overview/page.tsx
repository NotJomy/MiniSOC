import { Suspense } from "react";
import { OverviewPanel } from "@/components/overview-panel";

export const metadata = { title: "Overview · MiniSOC" };

export default function Page() {
  return (
    <Suspense>
      <OverviewPanel />
    </Suspense>
  );
}
