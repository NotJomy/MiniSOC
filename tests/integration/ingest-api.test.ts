// End-to-end tests of POST /api/ingest (real handler, real Supabase). No HTTP server needed:
// the route handler is called with a standard Request.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/ingest/route";
import { generateToken, hashToken, tokenPrefix } from "@/lib/agent-token";
import { MAX_BODY_BYTES } from "@/lib/ingest";
import { parseAlertRows } from "@/lib/alerts";
import { handleIngest } from "@/server/ingest/ingest";
import { deleteUsers, enabled, ownerId as newOwner, serviceClient } from "./users";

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
    user: "alice",
    host: "web-01",
    message: "Failed login",
    metadata: { attempts: 3 },
    ...overrides,
  };
}

function send(
  token: string | null,
  body: unknown,
  opts: { timestamp?: string; raw?: string } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-minisoc-timestamp": opts.timestamp ?? String(Math.floor(Date.now() / 1000)),
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return POST(
    new Request("https://soc.test/api/ingest", {
      method: "POST",
      headers,
      body: opts.raw ?? JSON.stringify(body),
    }),
  );
}

describe.skipIf(!enabled)("POST /api/ingest (real Supabase)", () => {
  let service: SupabaseClient;
  let ownerId: string;

  async function newAgent() {
    const token = generateToken();
    const { data, error } = await service
      .from("agents")
      .insert({
        owner_id: ownerId,
        name: "api-test",
        token_hash: hashToken(token),
        token_prefix: tokenPrefix(token),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { token, id: data.id as string };
  }

  async function countRows(eventId: string) {
    const { count } = await service
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId);
    return count;
  }

  beforeAll(async () => {
    service = serviceClient();
    ownerId = await newOwner();
  }, 30_000);

  afterAll(async () => {
    await deleteUsers(ownerId);
  }, 30_000);

  it("stores an event and reports counts", async () => {
    const agent = await newAgent();
    const e = ev();
    const res = await send(agent.token, e);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accepted: 1, duplicates: 0 });
    expect(await countRows(e.event_id)).toBe(1);

    const { data } = await service
      .from("events")
      .select("owner_id, agent_id, user_name, is_demo")
      .eq("event_id", e.event_id)
      .single();
    expect(data).toEqual({ owner_id: ownerId, agent_id: agent.id, user_name: "alice", is_demo: false });
  });

  it("is idempotent: the same event twice = 1 row", async () => {
    const agent = await newAgent();
    const e = ev();
    expect(await (await send(agent.token, e)).json()).toEqual({ accepted: 1, duplicates: 0 });
    expect(await (await send(agent.token, e)).json()).toEqual({ accepted: 0, duplicates: 1 });
    expect(await countRows(e.event_id)).toBe(1);
  });

  it("handles a batch with an internal duplicate", async () => {
    const agent = await newAgent();
    const a = ev();
    const res = await send(agent.token, { events: [a, a, ev()] });
    expect(await res.json()).toEqual({ accepted: 2, duplicates: 1 });
  });

  it("parallel identical requests store exactly one row", async () => {
    const agent = await newAgent();
    const e = ev();
    const responses = await Promise.all(Array.from({ length: 10 }, () => send(agent.token, e)));
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(bodies.reduce((sum, b) => sum + b.accepted, 0)).toBe(1);
    expect(await countRows(e.event_id)).toBe(1);
  });

  it("rejects missing, malformed and unknown tokens with 401", async () => {
    const e = ev();
    expect((await send(null, e)).status).toBe(401);
    expect((await send("garbage", e)).status).toBe(401);
    expect((await send(generateToken(), e)).status).toBe(401);
    expect(await countRows(e.event_id)).toBe(0);
  });

  it("rejects a revoked token on the very next request", async () => {
    const agent = await newAgent();
    expect((await send(agent.token, ev())).status).toBe(200);
    await service.from("agents").update({ revoked_at: new Date().toISOString() }).eq("id", agent.id);
    const e = ev();
    expect((await send(agent.token, e)).status).toBe(401);
    expect(await countRows(e.event_id)).toBe(0);
  });

  it("rejects replays: timestamp outside ±5 minutes or malformed", async () => {
    const agent = await newAgent();
    const now = Math.floor(Date.now() / 1000);
    for (const ts of [String(now - 301), String(now + 360), "abc", ""]) {
      const e = ev();
      expect((await send(agent.token, e, { timestamp: ts })).status).toBe(401);
      expect(await countRows(e.event_id)).toBe(0);
    }
    expect((await send(agent.token, ev(), { timestamp: String(now - 240) })).status).toBe(200);
  });

  it("rejects invalid payloads with 400 and stores nothing", async () => {
    const agent = await newAgent();
    const e = ev({ agent_id: randomUUID() }); // unknown field (agent_id comes from the token)
    expect((await send(agent.token, e)).status).toBe(400);
    expect((await send(agent.token, null, { raw: "{nope" })).status).toBe(400);
    expect((await send(agent.token, ev({ severity: "urgent" }))).status).toBe(400);
    const old = ev({ ts: new Date(Date.now() - 8 * 86_400_000).toISOString() });
    expect((await send(agent.token, old)).status).toBe(400);
    expect(await countRows(e.event_id)).toBe(0);
    expect(await countRows(old.event_id)).toBe(0);
  });

  it("rejects oversized bodies with 413", async () => {
    const agent = await newAgent();
    const res = await send(agent.token, null, { raw: "x".repeat(MAX_BODY_BYTES + 1) });
    expect(res.status).toBe(413);
  });

  it("refuses new events over the daily storage quota, without affecting other agents", async () => {
    const [limited, other] = [await newAgent(), await newAgent()];
    // Any stored event uses up a quota of one byte; the batch that crosses the limit is accepted.
    const { error } = await service.from("agents").update({ daily_quota_bytes: 1 }).eq("id", limited.id);
    expect(error).toBeNull();
    expect((await send(limited.token, ev())).status).toBe(200);

    const refused = ev();
    const res = await send(limited.token, refused);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await countRows(refused.event_id)).toBe(0);
    expect((await send(other.token, ev())).status).toBe(200);

    // Its owner is told, once: a refused agent still looks online.
    await send(limited.token, ev());
    const alerts = await service
      .from("alerts")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("rule_id", "ingest_quota_reached");
    expect(parseAlertRows(alerts.data ?? [])).toMatchObject([{ severity: "high", event_count: 1 }]);

    // Raising the quota takes effect at once.
    await service.from("agents").update({ daily_quota_bytes: 100_000 }).eq("id", limited.id);
    expect((await send(limited.token, refused)).status).toBe(200);
  });

  it("rate limits per agent with 429 and Retry-After, without affecting other agents", async () => {
    const limited = await newAgent();
    const other = await newAgent();
    const input = (token: string) => ({
      authorization: `Bearer ${token}`,
      timestampHeader: String(Math.floor(Date.now() / 1000)),
      body: JSON.stringify(ev()),
    });
    // Three calls fit in one fixed window, or up to six if the calls straddle two of them.
    const kinds: string[] = [];
    while (kinds.length < 7 && kinds.at(-1) !== "rate_limited") {
      kinds.push((await handleIngest(input(limited.token), { rateLimit: 3 })).kind);
    }
    expect(kinds.at(-1)).toBe("rate_limited");
    expect(kinds.length).toBeGreaterThan(3);
    expect(kinds.slice(0, -1).every((kind) => kind === "ok")).toBe(true);
    expect((await handleIngest(input(other.token), { rateLimit: 3 })).kind).toBe("ok");
  });
});
