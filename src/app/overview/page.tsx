import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Overview · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Overview" description="Security posture at a glance." />
      <p className="text-sm text-muted-foreground">Coming in M5.</p>
    </>
  );
}
