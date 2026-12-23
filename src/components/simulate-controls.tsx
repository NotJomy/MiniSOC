"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ensureSession } from "@/data/supabase/browser";
import { useSessionInfo } from "@/hooks/use-session-info";
import type { ScenarioId, SimulateRequest } from "@/lib/simulate";

const scenarios: { id: ScenarioId; label: string; count: number }[] = [
  { id: "normal", label: "Normal traffic", count: 8 },
  { id: "brute_force", label: "Brute-force login", count: 12 },
  { id: "port_scan", label: "Port scan", count: 15 },
];

export function SimulateControls({ onSimulated }: { onSimulated?: () => void }) {
  const session = useSessionInfo();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function simulate({ scenario, count }: SimulateRequest) {
    setPending(true);
    setError(undefined);
    try {
      await ensureSession();
      const response = await fetch("/api/demo/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, count }),
      });
      if (response.status === 429) setError("Too many simulations. Wait a minute and try again.");
      else if (!response.ok) setError("The simulation could not be run.");
      else onSimulated?.();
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
      {scenarios.map(({ id, label, count }) => (
        <Button
          key={id}
          variant="outline"
          disabled={pending}
          onClick={() => simulate({ scenario: id, count })}
        >
          {label}
        </Button>
      ))}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
