import { touchAgent } from "@/data/agents";
import { authenticateAgent, type AgentCredentials } from "@/server/agents/authenticate";

/** Agents beat every 30 s; the margin covers restarts and retries. */
export const HEARTBEATS_PER_MINUTE = 10;

export type HeartbeatOutcome =
  | { kind: "ok" }
  | { kind: "unauthorized" }
  | { kind: "rate_limited" }
  | { kind: "failed" };

export async function handleHeartbeat(
  input: AgentCredentials,
  options: { rateLimit?: number } = {},
): Promise<HeartbeatOutcome> {
  try {
    const auth = await authenticateAgent(input, {
      scope: "heartbeat",
      perMinute: options.rateLimit ?? HEARTBEATS_PER_MINUTE,
    });
    if (auth.kind !== "ok") return auth;
    // False when the agent was revoked after the token lookup.
    return (await touchAgent(auth.agent.id)) ? { kind: "ok" } : { kind: "unauthorized" };
  } catch (error) {
    console.error("heartbeat failed:", error instanceof Error ? error.message : "unknown error");
    return { kind: "failed" };
  }
}
