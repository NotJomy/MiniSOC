import { insertDemoEvents } from "@/data/events";
import { createRequestClient } from "@/data/supabase/server";
import type { SimulateRequest } from "@/lib/simulate";
import { buildScenario } from "./scenarios";

export type SimulateResult = "ok" | "unauthenticated" | "forbidden" | "rate_limited" | "failed";

// SQLSTATE codes raised by insert_demo_events.
const ERRORS: Record<string, SimulateResult> = {
  "28000": "unauthenticated",
  "42501": "forbidden",
  "54000": "rate_limited",
};

export async function simulateForCurrentUser(input: SimulateRequest): Promise<SimulateResult> {
  const client = await createRequestClient();
  const { data } = await client.auth.getClaims(); // verifies the JWT, not just the cookie
  if (!data?.claims) return "unauthenticated";

  const code = await insertDemoEvents(client, buildScenario(input.scenario, input.count));
  if (!code) return "ok";
  return ERRORS[code] ?? "failed";
}
