import { AgentsPanel } from "@/components/agents-panel";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Agents · MiniSOC" };

export default function Page() {
  return (
    <>
      <PageHeader title="Agents" description="Status of connected agents." />
      <AgentsPanel />
    </>
  );
}
