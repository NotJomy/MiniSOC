import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Agents · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Agents" description="Status of connected agents." />
      <p className="text-sm text-muted-foreground">Coming in M4.</p>
    </>
  );
}
