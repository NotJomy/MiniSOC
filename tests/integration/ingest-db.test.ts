// Integration tests for the M2.1 schema against the real Supabase project.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchAgents } from "@/data/agents";
import {
  anonymousUser,
  deleteUsers,
  enabled,
  memberUser,
  publicClient,
  serviceClient,
  type TestUser,
} from "./users";

function ev(overrides: Record<string, unknown> = {}) {
  return {
    event_id: randomUUID(),
    ts: new Date().toISOString(),
    source: "auth",
    category: "login",
    severity: "low",
    action: "login_attempt",
    outcome: "failure",
    src_ip: "203.0.113.7",
    user_name: "alice",
    host: "web-01",
    message: "Failed login for alice",
    metadata: {},
    ...overrides,
  };
}

describe.skipIf(!enabled)("ingestion schema (real Supabase)", () => {
  let service: SupabaseClient;
  let a: TestUser;
  let b: TestUser;
  let agentId: string;

  async function newAgent(ownerId: string): Promise<string> {
    const { data, error } = await service
      .from("agents")
      .insert({
        owner_id: ownerId,
        name: "test-agent",
        token_hash: randomBytes(32).toString("hex"),
        token_prefix: "msoc_test",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data.id;
  }

  beforeAll(async () => {
    service = serviceClient();
    a = await memberUser();
    b = await memberUser();
    agentId = await newAgent(a.id);
    const { error } = await service
      .from("audit_log")
      .insert({ owner_id: a.id, agent_id: agentId, action: "agent.create" });
    if (error) throw new Error(error.message);
  }, 30_000);

  afterAll(async () => {
    // Deleting the users cascades to agents, events and audit_log.
    await deleteUsers(a?.id, b?.id);
  }, 30_000);

  it("owner sees own agent, another user sees none", async () => {
    const cols = "id, owner_id, name, token_prefix, created_at, revoked_at, last_seen_at";
    const mine = await a.c.from("agents").select(cols);
    expect(mine.error).toBeNull();
    expect(mine.data).toHaveLength(1);
    const theirs = await b.c.from("agents").select(cols);
    expect(theirs.error).toBeNull();
    expect(theirs.data).toHaveLength(0);
  });

  it("the Agents page query returns only the caller's agents, without the hash", async () => {
    const mine = await fetchAgents(a.c);
    expect(mine.map((agent) => agent.id)).toEqual([agentId]);
    expect(mine[0]).not.toHaveProperty("token_hash");
    expect(await fetchAgents(b.c)).toEqual([]);
  });

  it("never exposes token_hash to clients", async () => {
    const r = await a.c.from("agents").select("token_hash");
    expect(r.error).not.toBeNull();
    const all = await a.c.from("agents").select("*");
    expect(all.error).not.toBeNull();
  });

  it("clients cannot write agents or audit_log", async () => {
    const ins = await a.c.from("agents").insert({
      owner_id: a.id,
      name: "x",
      token_hash: randomBytes(32).toString("hex"),
      token_prefix: "msoc_x",
    });
    expect(ins.error).not.toBeNull();
    const upd = await a.c.from("agents").update({ revoked_at: null }).eq("id", agentId);
    expect(upd.error).not.toBeNull();
    const log = await a.c.from("audit_log").insert({ owner_id: a.id, action: "forged" });
    expect(log.error).not.toBeNull();
  });

  it("audit_log is isolated per user and append-only even for the server", async () => {
    const mine = await a.c.from("audit_log").select("id, action");
    expect(mine.data).toHaveLength(1);
    const theirs = await b.c.from("audit_log").select("id");
    expect(theirs.data).toHaveLength(0);

    const upd = await service.from("audit_log").update({ action: "tampered" }).eq("owner_id", a.id);
    expect(upd.error).not.toBeNull();
    const del = await service.from("audit_log").delete().eq("owner_id", a.id);
    expect(del.error).not.toBeNull();
  });

  it("ingest_events and consume_rate_limit are not callable by clients", async () => {
    const anon = publicClient();
    for (const c of [anon, a.c]) {
      const i = await c.rpc("ingest_events", { p_agent_id: agentId, p_events: [ev()] });
      expect(i.error).not.toBeNull();
      const r = await c.rpc("consume_rate_limit", { p_key: "x", p_limit: 1, p_window_seconds: 60 });
      expect(r.error).not.toBeNull();
    }
  });

  it("ingest is idempotent: same event twice = 1 row, visible to the owner only", async () => {
    const e = ev();
    const first = await service.rpc("ingest_events", { p_agent_id: agentId, p_events: [e] });
    expect(first.error).toBeNull();
    expect(first.data).toBe(1);
    const second = await service.rpc("ingest_events", { p_agent_id: agentId, p_events: [e, e] });
    expect(second.error).toBeNull();
    expect(second.data).toBe(0);

    const mine = await a.c.from("events").select("id, agent_id, owner_id, is_demo").eq("event_id", e.event_id);
    expect(mine.data).toHaveLength(1);
    expect(mine.data![0]).toMatchObject({ agent_id: agentId, owner_id: a.id, is_demo: false });
    const theirs = await b.c.from("events").select("id").eq("event_id", e.event_id);
    expect(theirs.data).toHaveLength(0);
  });

  it("parallel identical requests store exactly one row", async () => {
    const e = ev();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        service.rpc("ingest_events", { p_agent_id: agentId, p_events: [e] }),
      ),
    );
    expect(results.every((r) => r.error === null)).toBe(true);
    expect(results.reduce((sum, r) => sum + (r.data as number), 0)).toBe(1);
  });

  it("two agents of one owner can both store the same event_id (idempotency is per agent)", async () => {
    const second = await newAgent(a.id);
    const e = ev();
    const r1 = await service.rpc("ingest_events", { p_agent_id: agentId, p_events: [e] });
    const r2 = await service.rpc("ingest_events", { p_agent_id: second, p_events: [e] });
    expect([r1.data, r2.data]).toEqual([1, 1]);
    const { count } = await service
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("event_id", e.event_id);
    expect(count).toBe(2);
  });

  it("rejects out-of-range timestamps instead of reporting them as duplicates", async () => {
    const old = ev({ ts: new Date(Date.now() - 8 * 86_400_000).toISOString() });
    const r = await service.rpc("ingest_events", { p_agent_id: agentId, p_events: [old] });
    expect(r.error?.code).toBe("22023");
  });

  it("the demo rolling cap never deletes real ingested events", async () => {
    const owner = await anonymousUser();
    const id = await newAgent(owner.id);
    const batch = () => Array.from({ length: 100 }, () => ev());
    for (let i = 0; i < 2; i++) {
      const r = await service.rpc("ingest_events", { p_agent_id: id, p_events: batch() });
      expect(r.data).toBe(100);
    }
    const sim = await owner.c.rpc("insert_demo_events", { p_events: [ev({ event_id: undefined })] });
    expect(sim.error).toBeNull();
    const { count } = await service
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", owner.id)
      .eq("is_demo", false);
    expect(count).toBe(200);
    await deleteUsers(owner.id);
  }, 60_000);

  it("no API role can run the cleanup, and service_role can only read events", async () => {
    for (const fn of ["purge_demo_data", "purge_old_data", "purge_idle_visitors"]) {
      for (const client of [publicClient(), a.c, service]) {
        expect((await client.rpc(fn)).error?.code).toBe("42501");
      }
    }
    const row = { owner_id: a.id, ...ev() };
    expect((await service.from("events").insert(row)).error?.code).toBe("42501");
    expect((await service.from("events").delete().eq("owner_id", a.id)).error?.code).toBe("42501");
  });

  it("rejects a revoked agent", async () => {
    const id = await newAgent(a.id);
    await service.from("agents").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    const r = await service.rpc("ingest_events", { p_agent_id: id, p_events: [ev()] });
    expect(r.error).not.toBeNull();
  });

  it("rate limit allows up to the limit, then denies", async () => {
    const key = `test:${randomUUID()}`;
    const call = () =>
      service.rpc("consume_rate_limit", { p_key: key, p_limit: 2, p_window_seconds: 600 });
    expect((await call()).data).toBe(true);
    expect((await call()).data).toBe(true);
    expect((await call()).data).toBe(false);
  });
});
