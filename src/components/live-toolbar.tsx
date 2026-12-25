"use client";

import { useState } from "react";
import { ConnectionStatusLine } from "@/components/connection-status";
import { SimulateMenu, type Scenario } from "@/components/simulate-menu";
import type { LiveStatus } from "@/hooks/use-live-rows";
import { useSessionInfo } from "@/hooks/use-session-info";
import { useSimulation } from "@/hooks/use-simulation";

/** State of the live connection and, in the demo, the attacks to run. */
export function LiveToolbar({ status, summary }: { status: LiveStatus; summary: string }) {
  const session = useSessionInfo();
  const { run, pending, error } = useSimulation();
  const [sent, setSent] = useState<Scenario>();

  async function simulate(scenario: Scenario) {
    setSent(undefined);
    if (await run(scenario.id)) setSent(scenario);
  }

  // The database rejects demo writes from private accounts; do not offer them.
  const demo = session?.mode === "demo";
  return (
    <>
      <div className="mb-4 flex min-h-10 items-center justify-between gap-4">
        <ConnectionStatusLine status={status} summary={summary} />
        {demo ? <SimulateMenu label="Run an attack" pending={pending} onRun={simulate} /> : null}
      </div>
      {error && demo ? (
        <p role="alert" className="mb-4 text-destructive">
          {error}
        </p>
      ) : null}
      {/* Always in the page: screen readers only announce changes inside an existing region. */}
      <p role="status" className="mb-4 max-w-[80ch] text-muted-foreground empty:sr-only">
        {sent && demo ? `${sent.label} sent. ${sent.description}${sent.repeat ?? ""}` : null}
      </p>
    </>
  );
}
