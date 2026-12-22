// POST /api/agents/heartbeat (real handler, real Supabase).
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/agents/heartbeat/route";
import { touchAgent } from "@/data/agents";
import { generateToken, hashToken, tokenPrefix } from "@/lib/agent-token";
import { handleHeartbeat } from "@/server/agents/heartbeat";
import { handleIngest } from "@/server/ingest/ingest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const enabled = Boolean(url && anonKey && serviceKey);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const now = () => Math.floor(Date.now() / 1000);

function beat(token: string | null, timestamp = String(now())) {
  const headers: Record<string, string> = { "x-minisoc-timestamp": timestamp };
  if (token) headers.authorization = `Bearer ${token}`;
  return POST(new Request("https://soc.test/api/agents/heartbeat", { method: "POST", headers }));
}

describe.skipIf(!enabled)("POST /api/agents/heartbeat (real Supabase)", () => {
  let service: SupabaseClient;
  let ownerId: string;

  async function newAgent() {
    const token = generateToken();
    const { data, error } = await service
      .from("agents")
      .insert({
        owner_id: ownerId,
        name: "heartbeat-test",
        token_hash: hashToken(token),
        token_prefix: tokenPrefix(token),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { token, id: data.id as string };
  }

  async function lastSeen(id: string): Promise<string | null> {
    const { data, error } = await service.from("agents").select("last_seen_at").eq("id", id).single();
    if (error) throw new Error(error.message);
    return data.last_seen_at;
  }

  beforeAll(async () => {
    service = createClient(url!, serviceKey!, opts);
    const { data, error } = await createClient(url!, anonKey!, opts).auth.signInAnonymously();
    if (error || !data.user) throw new Error("anonymous sign-in failed");
    ownerId = data.user.id;
  }, 30_000);

  afterAll(async () => {
    await service.auth.admin.deleteUser(ownerId); // cascades to agents
  }, 30_000);

  it("updates last_seen_at of the calling agent only", async () => {
    const agent = await newAgent();
    const other = await newAgent();
    expect(await lastSeen(agent.id)).toBeNull();
    expect((await beat(agent.token)).status).toBe(200);
    expect(await lastSeen(agent.id)).not.toBeNull();
    expect(await lastSeen(other.id)).toBeNull();
  });

  it("rejects missing or unknown tokens and stale timestamps", async () => {
    const agent = await newAgent();
    expect((await beat(null)).status).toBe(401);
    expect((await beat(generateToken())).status).toBe(401);
    expect((await beat(agent.token, String(now() - 301))).status).toBe(401);
    expect(await lastSeen(agent.id)).toBeNull();
  });

  it("a revoked agent is rejected and never marked as seen", async () => {
    const agent = await newAgent();
    await service.from("agents").update({ revoked_at: new Date().toISOString() }).eq("id", agent.id);
    expect((await beat(agent.token)).status).toBe(401);
    // Revoked between the token lookup and the update.
    expect(await touchAgent(agent.id)).toBe(false);
    expect(await lastSeen(agent.id)).toBeNull();
  });

  it("has a quota per agent, separate from ingest", async () => {
    const agent = await newAgent();
    const input = { authorization: `Bearer ${agent.token}`, timestampHeader: String(now()) };
    // Ends in "rate_limited" even if the calls straddle a fixed-window boundary.
    const kinds: string[] = [];
    for (let i = 0; i < 4; i++) kinds.push((await handleHeartbeat(input, { rateLimit: 1 })).kind);
    expect(kinds[0]).toBe("ok");
    expect(kinds.at(-1)).toBe("rate_limited");
    // The body is invalid on purpose: reaching validation proves ingest was not limited.
    expect((await handleIngest({ ...input, body: "{}" }, { rateLimit: 1 })).kind).toBe("invalid");
  });
});
