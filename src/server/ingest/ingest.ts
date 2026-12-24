import {
  AgentRejectedError,
  ingestEvents,
  InvalidBatchError,
  QuotaExceededError,
} from "@/data/ingest";
import { parseIngestBody, toDbEvent } from "@/lib/ingest";
import { authenticateAgent, type AgentCredentials } from "@/server/agents/authenticate";

export const RATE_LIMIT_PER_MINUTE = 60;

export type IngestOutcome =
  | { kind: "ok"; accepted: number; duplicates: number }
  | { kind: "unauthorized" }
  | { kind: "rate_limited" }
  | { kind: "invalid" }
  | { kind: "failed" };

export type IngestInput = AgentCredentials & { body: string };

/**
 * Authentication and rate limit come before parsing the body, so unauthenticated callers never
 * reach the parser.
 */
export async function handleIngest(
  input: IngestInput,
  options: { rateLimit?: number; nowMs?: number } = {},
): Promise<IngestOutcome> {
  try {
    const auth = await authenticateAgent(
      input,
      { scope: "ingest", perMinute: options.rateLimit ?? RATE_LIMIT_PER_MINUTE },
      options.nowMs,
    );
    if (auth.kind !== "ok") return auth;

    let json: unknown;
    try {
      json = JSON.parse(input.body);
    } catch {
      return { kind: "invalid" };
    }
    const events = parseIngestBody(json, options.nowMs);
    if (!events) return { kind: "invalid" };

    const inserted = await ingestEvents(auth.agent.id, events.map(toDbEvent));
    return { kind: "ok", accepted: inserted, duplicates: events.length - inserted };
  } catch (error) {
    if (error instanceof AgentRejectedError) return { kind: "unauthorized" };
    if (error instanceof InvalidBatchError) return { kind: "invalid" };
    if (error instanceof QuotaExceededError) return { kind: "rate_limited" };
    console.error("ingest failed:", error instanceof Error ? error.message : "unknown error");
    return { kind: "failed" };
  }
}
