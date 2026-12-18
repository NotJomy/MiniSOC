import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Live Events · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Live Events" description="Events arriving in real time." />
      <p className="text-sm text-muted-foreground">Real-time feed arrives in M1.3.</p>
    </>
  );
}
