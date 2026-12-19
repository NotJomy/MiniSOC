import { LiveEvents } from "@/components/live-events";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Live Events · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Live Events" description="Events arriving in real time." />
      <LiveEvents />
    </>
  );
}
