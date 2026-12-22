import { fetchAgents } from "@/data/agents";
import { createRequestClient } from "@/data/supabase/server";
import { toAgentView, type AgentView } from "@/lib/agents";

export type ListAgentsResult =
  | { kind: "ok"; agents: AgentView[] }
  | { kind: "unauthorized" }
  | { kind: "failed" };

export async function listAgentsForCurrentUser(): Promise<ListAgentsResult> {
  const client = await createRequestClient();
  try {
    const { data } = await client.auth.getClaims(); // verifies the JWT, not just the cookie
    if (!data?.claims) return { kind: "unauthorized" };
    const rows = await fetchAgents(client);
    const nowMs = Date.now();
    return { kind: "ok", agents: rows.map((row) => toAgentView(row, nowMs)) };
  } catch (error) {
    console.error("list agents failed:", error instanceof Error ? error.message : "unknown error");
    return { kind: "failed" };
  }
}
