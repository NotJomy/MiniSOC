import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminClient } from "@/data/supabase/admin";
import { agentRowSchema, MAX_AGENTS, type AgentRow } from "@/lib/agents";

export type AgentIdentity = { id: string; owner_id: string };

/** Looks up an active (not revoked) agent by token hash. Looked up on every request: no cache. */
export async function findActiveAgentByTokenHash(hash: string): Promise<AgentIdentity | null> {
  const { data, error } = await getAdminClient()
    .from("agents")
    .select("id, owner_id")
    .eq("token_hash", hash)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not look up agent");
  return data;
}

/** Records that an active agent is alive. False if it does not exist or is revoked. */
export async function touchAgent(id: string): Promise<boolean> {
  const { data, error } = await getAdminClient()
    .from("agents")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("Could not record heartbeat");
  return data !== null;
}

/** Agents the given user may see: RLS filters by owner, and `token_hash` is not readable. */
export async function fetchAgents(client: SupabaseClient): Promise<AgentRow[]> {
  const { data, error } = await client
    .from("agents")
    .select("id, name, token_prefix, created_at, last_seen_at, revoked_at")
    .order("created_at", { ascending: false })
    .limit(MAX_AGENTS);
  if (error) throw new Error("Could not load agents");
  return agentRowSchema.array().parse(data);
}
