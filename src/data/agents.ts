import { getAdminClient } from "@/data/supabase/admin";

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
