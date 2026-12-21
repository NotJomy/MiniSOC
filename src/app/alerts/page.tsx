import { LiveAlerts } from "@/components/live-alerts";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Alerts · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Alerts" description="Detections raised by rules." />
      <LiveAlerts />
    </>
  );
}
