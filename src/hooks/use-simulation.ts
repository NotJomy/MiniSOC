"use client";

import { useState } from "react";
import { ensureSession } from "@/data/supabase/browser";
import type { ScenarioId } from "@/lib/simulate";

/** Runs demo scenarios. `run` tells whether the server accepted the events. */
export function useSimulation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function run(scenario: ScenarioId): Promise<boolean> {
    setPending(true);
    setError(undefined);
    try {
      await ensureSession();
      const response = await fetch("/api/demo/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario }),
      });
      if (response.ok) return true;
      setError(
        response.status === 429
          ? "Too many simulations. Wait a minute and try again."
          : "The simulation could not be run.",
      );
    } catch {
      setError("The simulation could not be run.");
    } finally {
      setPending(false);
    }
    return false;
  }

  return { run, pending, error };
}
