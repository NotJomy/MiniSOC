import { getAdminClient } from "@/data/supabase/admin";

/** SQLSTATE raised by `ingest_events` when the agent is unknown or was revoked meanwhile. */
const AGENT_REJECTED = "28000";

/** SQLSTATE raised by `ingest_events` for a malformed batch or out-of-range timestamps. */
const INVALID_BATCH = "22023";

/** SQLSTATE raised by `ingest_events` when the agent used up its daily storage quota. */
const QUOTA_EXCEEDED = "54000";

export class AgentRejectedError extends Error {}
export class InvalidBatchError extends Error {}
export class QuotaExceededError extends Error {}

/** Atomic fixed-window counter in Postgres. True while within the limit. */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await getAdminClient().rpc("consume_rate_limit", {
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error || typeof data !== "boolean") throw new Error("Rate limit check failed");
  return data;
}

/** Idempotent insert. Returns how many rows were new; duplicates are skipped by Postgres. */
export async function ingestEvents(agentId: string, events: readonly object[]): Promise<number> {
  const { data, error } = await getAdminClient().rpc("ingest_events", {
    p_agent_id: agentId,
    p_events: events,
  });
  if (error?.code === AGENT_REJECTED) throw new AgentRejectedError();
  if (error?.code === INVALID_BATCH) throw new InvalidBatchError();
  if (error?.code === QUOTA_EXCEEDED) throw new QuotaExceededError();
  if (error || typeof data !== "number") throw new Error("Could not store events");
  return data;
}
