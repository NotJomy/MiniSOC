import { findActiveAgentByTokenHash, type AgentIdentity } from "@/data/agents";
import { consumeRateLimit } from "@/data/ingest";
import { hashToken, parseBearer } from "@/lib/agent-token";
import { isTimestampFresh } from "@/lib/ingest";

const RATE_WINDOW_SECONDS = 60;

export type AgentCredentials = {
  authorization: string | null;
  timestampHeader: string | null;
};

export type AgentAuthResult =
  | { kind: "ok"; agent: AgentIdentity }
  | { kind: "unauthorized" }
  | { kind: "rate_limited" };

/**
 * Shared by every agent endpoint. Order matters: token before anything per-agent, so
 * unauthenticated callers cannot burn an agent's quota. Each scope has its own quota.
 */
export async function authenticateAgent(
  input: AgentCredentials,
  limit: { scope: "ingest" | "heartbeat"; perMinute: number },
  nowMs?: number,
): Promise<AgentAuthResult> {
  const token = parseBearer(input.authorization);
  if (!token) return { kind: "unauthorized" };

  const agent = await findActiveAgentByTokenHash(hashToken(token));
  if (!agent) return { kind: "unauthorized" };
  if (!isTimestampFresh(input.timestampHeader, nowMs)) return { kind: "unauthorized" };

  const allowed = await consumeRateLimit(
    `${limit.scope}:${agent.id}`,
    limit.perMinute,
    RATE_WINDOW_SECONDS,
  );
  return allowed ? { kind: "ok", agent } : { kind: "rate_limited" };
}
