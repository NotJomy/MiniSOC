import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Alerts · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Alerts" description="Detections raised by rules." />
      <p className="text-sm text-muted-foreground">Coming in M3.</p>
    </>
  );
}
