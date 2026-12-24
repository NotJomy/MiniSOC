"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ensureSession } from "@/data/supabase/browser";
import { useSessionInfo } from "@/hooks/use-session-info";
import type { ScenarioId } from "@/lib/simulate";

// After an alert, a rule stays silent for its source for one window (docs/DATABASE.md).
const scenarios: { id: ScenarioId; label: string; result: string }[] = [
  { id: "normal", label: "Normal traffic", result: "Everyday activity: no alerts expected." },
  {
    id: "brute_force",
    label: "Brute-force login",
    result: "Expect 2 alerts. Repeated within 5 minutes, it adds events but no new alerts.",
  },
  {
    id: "port_scan",
    label: "Port scan",
    result: "Expect 1 alert. Repeated within a minute, it adds events but no new alert.",
  },
  {
    id: "full_attack",
    label: "Full attack",
    result:
      "Port scan, brute force, then access: expect 3 alerts. Repeated within 5 minutes, it adds events but few or no new alerts.",
  },
  {
    id: "distributed",
    label: "Distributed attack",
    result:
      "The attacker got in, but no alert is expected: each attempt came from a different IP, and the rules count per source.",
  },
];

export function SimulateControls({ onSimulated }: { onSimulated?: () => void }) {
  const session = useSessionInfo();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string>();

  async function simulate({ id, result }: (typeof scenarios)[number]) {
    setPending(true);
    setError(undefined);
    setResult(undefined);
    try {
      await ensureSession();
      const response = await fetch("/api/demo/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: id }),
      });
      if (response.status === 429) setError("Too many simulations. Wait a minute and try again.");
      else if (!response.ok) setError("The simulation could not be run.");
      else {
        setResult(result);
        onSimulated?.();
      }
    } catch {
      setError("The simulation could not be run.");
    } finally {
      setPending(false);
    }
  }

  // The database rejects demo writes from private accounts; do not offer them.
  if (session?.mode === "private") return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm text-muted-foreground">Simulate:</span>
      {scenarios.map((scenario) => (
        <Button
          key={scenario.id}
          variant="outline"
          disabled={pending}
          onClick={() => simulate(scenario)}
        >
          {scenario.label}
        </Button>
      ))}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {/* Always in the page: screen readers only announce changes inside an existing region. */}
      <p role="status" className="w-full text-sm text-muted-foreground empty:sr-only">
        {result}
      </p>
    </div>
  );
}
