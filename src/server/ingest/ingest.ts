import { findActiveAgentByTokenHash } from "@/data/agents";
import { AgentRejectedError, consumeRateLimit, ingestEvents, InvalidBatchError } from "@/data/ingest";
import { hashToken, parseBearer } from "@/lib/agent-token";
import { isTimestampFresh, parseIngestBody, toDbEvent } from "@/lib/ingest";

export const RATE_LIMIT_PER_MINUTE = 60;
const RATE_WINDOW_SECONDS = 60;

export type IngestOutcome =
  | { kind: "ok"; accepted: number; duplicates: number }
  | { kind: "unauthorized" }
  | { kind: "rate_limited" }
  | { kind: "invalid" }
  | { kind: "failed" };

export type IngestInput = {
  authorization: string | null;
  timestampHeader: string | null;
  body: string;
};

/**
 * Order matters: cheap checks first, token before anything per-agent, rate limit before parsing
 * the body, so unauthenticated callers can neither burn an agent's quota nor reach the parser.
 */
export async function handleIngest(
  input: IngestInput,
  options: { rateLimit?: number; nowMs?: number } = {},
): Promise<IngestOutcome> {
  const token = parseBearer(input.authorization);
  if (!token) return { kind: "unauthorized" };

  try {
    const agent = await findActiveAgentByTokenHash(hashToken(token));
    if (!agent) return { kind: "unauthorized" };
    if (!isTimestampFresh(input.timestampHeader, options.nowMs)) return { kind: "unauthorized" };

    const allowed = await consumeRateLimit(
      `ingest:${agent.id}`,
      options.rateLimit ?? RATE_LIMIT_PER_MINUTE,
      RATE_WINDOW_SECONDS,
    );
    if (!allowed) return { kind: "rate_limited" };

    let json: unknown;
    try {
      json = JSON.parse(input.body);
    } catch {
      return { kind: "invalid" };
    }
    const events = parseIngestBody(json, options.nowMs);
    if (!events) return { kind: "invalid" };

    const inserted = await ingestEvents(agent.id, events.map(toDbEvent));
    return { kind: "ok", accepted: inserted, duplicates: events.length - inserted };
  } catch (error) {
    if (error instanceof AgentRejectedError) return { kind: "unauthorized" };
    if (error instanceof InvalidBatchError) return { kind: "invalid" };
    console.error("ingest failed:", error instanceof Error ? error.message : "unknown error");
    return { kind: "failed" };
  }
}
