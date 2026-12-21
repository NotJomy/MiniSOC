// Integration tests for the M3 detection engine against the real Supabase project.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const enabled = Boolean(url && anonKey && serviceKey);

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

// Aligned to 5 minutes and in the past, so tests can place events around clock boundaries.
const BASE = (Math.floor(Date.now() / 300_000) - 3) * 300_000;
const at = (seconds: number) => new Date(BASE + seconds * 1000).toISOString();

let nextHost = 0;
const newIp = () => `203.0.113.${++nextHost}`;

function ev(src_ip: string, seconds: number, overrides: Record<string, unknown> = {}) {
  return {
    event_id: randomUUID(),
    ts: at(seconds),
    source: "auth",
    category: "login",
    severity: "medium",
    action: "login_attempt",
    outcome: "failure",
    src_ip,
    user_name: "admin",
    host: "web-01",
    message: "test event",
    metadata: {},
    ...overrides,
  };
}

const failures = (ip: string, count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => ev(ip, start + i));

const denied = (ip: string, ports: number[]) =>
  ports.map((dst_port, i) =>
    ev(ip, i, {
      source: "firewall",
      category: "network",
      action: "connection",
      outcome: "deny",
      metadata: { dst_port },
    }),
  );

const ports = (count: number) => Array.from({ length: count }, (_, i) => 1000 + i);

async function anonymousUser() {
  const c = createClient(url!, anonKey!, opts);
  const { data, error } = await c.auth.signInAnonymously();
  if (error || !data.user) throw new Error(`anonymous sign-in failed: ${error?.message}`);
  return { c, id: data.user.id };
}

describe.skipIf(!enabled)("detection engine (real Supabase)", () => {
  let service: SupabaseClient;
  let a: Awaited<ReturnType<typeof anonymousUser>>;
  let b: Awaited<ReturnType<typeof anonymousUser>>;
  let agentId: string;

  async function ingest(events: object[]) {
    const { data, error } = await service.rpc("ingest_events", {
      p_agent_id: agentId,
      p_events: events,
    });
    if (error) throw new Error(error.message);
    return data as number;
  }

  async function alertsFor(ip: string, client = a.c) {
    const { data, error } = await client
      .from("alerts")
      .select("rule_id, severity, event_count, user_name, is_demo")
      .eq("subject", ip)
      .order("rule_id");
    if (error) throw new Error(error.message);
    return data;
  }

  beforeAll(async () => {
    service = createClient(url!, serviceKey!, opts);
    a = await anonymousUser();
    b = await anonymousUser();
    const { data, error } = await service
      .from("agents")
      .insert({
        owner_id: a.id,
        name: "detection-test",
        token_hash: randomBytes(32).toString("hex"),
        token_prefix: "msoc_test",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    agentId = data.id;
  }, 30_000);

  afterAll(async () => {
    // Deleting the users cascades to agents, events, counters and alerts.
    await service.auth.admin.deleteUser(a.id);
    await service.auth.admin.deleteUser(b.id);
  }, 30_000);

  it("brute force: 4 failures do not alert, the 5th does", async () => {
    const ip = newIp();
    await ingest(failures(ip, 4));
    expect(await alertsFor(ip)).toHaveLength(0);
    await ingest(failures(ip, 1, 4));
    expect(await alertsFor(ip)).toEqual([
      { rule_id: "brute_force", severity: "high", event_count: 5, user_name: "admin", is_demo: false },
    ]);
  });

  it("port scan: 8 distinct ports alert, 7 ports repeated do not", async () => {
    const quiet = newIp();
    await ingest(denied(quiet, [...ports(7), ...ports(7)]));
    expect(await alertsFor(quiet)).toHaveLength(0);

    const scanner = newIp();
    await ingest(denied(scanner, ports(8)));
    expect(await alertsFor(scanner)).toMatchObject([{ rule_id: "port_scan", event_count: 8 }]);
  });

  it("login after brute force: critical, also in the same batch and across windows", async () => {
    const sameBatch = newIp();
    await ingest([...failures(sameBatch, 5), ev(sameBatch, 10, { outcome: "success" })]);
    expect(await alertsFor(sameBatch)).toMatchObject([
      { rule_id: "brute_force" },
      { rule_id: "login_after_brute_force", severity: "critical", event_count: 5 },
    ]);

    // Failures at the end of one window, success at the start of the next one.
    const boundary = newIp();
    await ingest(failures(boundary, 5, 290));
    await ingest([ev(boundary, 305, { outcome: "success" })]);
    expect((await alertsFor(boundary)).map((r) => r.rule_id)).toContain("login_after_brute_force");
  });

  it("a success without enough recent failures does not alert", async () => {
    const few = newIp();
    await ingest([...failures(few, 4), ev(few, 10, { outcome: "success" })]);
    expect(await alertsFor(few)).toHaveLength(0);

    const late = newIp();
    await ingest(failures(late, 5));
    await ingest([ev(late, 400, { outcome: "success" })]);
    expect((await alertsFor(late)).map((r) => r.rule_id)).toEqual(["brute_force"]);
  });

  it("failures after a login do not count towards it", async () => {
    const ip = newIp();
    await ingest([
      ...failures(ip, 1),
      ev(ip, 3, { outcome: "success" }),
      ...failures(ip, 4, 60),
    ]);
    expect((await alertsFor(ip)).map((r) => r.rule_id)).toEqual(["brute_force"]);
  });

  it("detects a login that arrives before the failures that preceded it", async () => {
    const ip = newIp();
    await ingest([ev(ip, 10, { outcome: "success" })]);
    expect(await alertsFor(ip)).toHaveLength(0);
    await ingest(failures(ip, 5));
    expect((await alertsFor(ip)).map((r) => r.rule_id)).toEqual([
      "brute_force",
      "login_after_brute_force",
    ]);
  });

  it("detects attacks that straddle a clock boundary", async () => {
    const guesser = newIp();
    await ingest(failures(guesser, 4, 296));
    await ingest(failures(guesser, 4, 300));
    expect(await alertsFor(guesser)).toMatchObject([{ rule_id: "brute_force" }]);

    const scanner = newIp();
    const events = denied(scanner, ports(14)).map((e, i) => ({ ...e, ts: at(53 + i) }));
    await ingest(events);
    expect(await alertsFor(scanner)).toMatchObject([{ rule_id: "port_scan", event_count: 14 }]);
  });

  it("counts the whole batch and raises one alert per window of a long attack", async () => {
    const ip = newIp();
    await ingest(failures(ip, 11));
    await ingest(failures(ip, 11, 100));
    expect(await alertsFor(ip)).toMatchObject([{ rule_id: "brute_force", event_count: 11 }]);
    await ingest(failures(ip, 11, 400));
    expect(await alertsFor(ip)).toHaveLength(2);
  });

  it("accounts behind the same IP that were not attacked share one alert", async () => {
    const ip = newIp();
    const login = (name: string, seconds: number) =>
      ev(ip, seconds, { outcome: "success", user_name: name });
    // admin is attacked; alice and bob just log in from the same network.
    await ingest([...failures(ip, 5), login("alice", 10), login("bob", 11)]);
    await ingest([login("carol", 12), login("admin", 13), login("dave", 14)]);
    const critical = (await alertsFor(ip)).filter((r) => r.rule_id === "login_after_brute_force");
    expect(critical.map((r) => r.user_name).sort()).toEqual(["admin", "alice"]);
  });

  it("counts distinct ports over a sliding window, not over the whole batch", async () => {
    const slow = newIp();
    // 12 ports, one every 10 s: at most 7 within any minute.
    await ingest(denied(slow, ports(12)).map((e, i) => ({ ...e, ts: at(i * 10) })));
    expect(await alertsFor(slow)).toHaveLength(0);

    const repeated = newIp();
    // Port 1000 is seen again and again, so it must count once and must not expire early.
    const sequence = [1000, 1001, 1000, 1002, 1003, 1000, 1004, 1005, 1006, 1007];
    await ingest(denied(repeated, sequence).map((e, i) => ({ ...e, ts: at(i * 6) })));
    expect(await alertsFor(repeated)).toMatchObject([{ rule_id: "port_scan", event_count: 8 }]);
  });

  it("alerts for each account compromised from the same IP", async () => {
    const ip = newIp();
    await ingest([
      ...failures(ip, 5),
      ...["alice", "bob", "carol"].map((user_name) => ev(ip, 5, { user_name })),
      ev(ip, 10, { outcome: "success", user_name: "alice" }),
      ev(ip, 10, { outcome: "success", user_name: "bob" }),
    ]);
    await ingest([
      ev(ip, 20, { outcome: "success", user_name: "carol" }),
      ev(ip, 21, { outcome: "success", user_name: "alice" }),
    ]);
    const critical = (await alertsFor(ip)).filter((r) => r.rule_id === "login_after_brute_force");
    expect(critical.map((r) => r.user_name).sort()).toEqual(["alice", "bob", "carol"]);
  });

  it("evaluates old and recent events of one batch separately", async () => {
    const ip = newIp();
    const twoDays = 2 * 86_400;
    await ingest([...failures(ip, 5, -twoDays), ...failures(ip, 5)]);
    expect(await alertsFor(ip)).toMatchObject([
      { rule_id: "brute_force", event_count: 5 },
      { rule_id: "brute_force", event_count: 5 },
    ]);
  });

  it("10 parallel requests produce exactly one alert", async () => {
    const ip = newIp();
    const results = await Promise.all(failures(ip, 10).map((e) => ingest([e])));
    expect(results.reduce((sum, n) => sum + n, 0)).toBe(10);
    expect(await alertsFor(ip)).toMatchObject([{ rule_id: "brute_force" }]);
  });

  it("re-sending the same events does not count them again", async () => {
    const ip = newIp();
    const batch = failures(ip, 4);
    await ingest(batch);
    await ingest(batch);
    await Promise.all([ingest(batch), ingest(batch)]);
    expect(await alertsFor(ip)).toHaveLength(0);
  });

  it("another user sees none of the alerts", async () => {
    const ip = newIp();
    await ingest(failures(ip, 5));
    expect(await alertsFor(ip)).toHaveLength(1);
    expect(await alertsFor(ip, b.c)).toHaveLength(0);
  });

  it("clients cannot write alerts or call the detector", async () => {
    const forged = await a.c.from("alerts").insert({
      owner_id: a.id,
      rule_id: "brute_force",
      severity: "high",
      subject: "x",
      window_start: at(0),
      event_count: 1,
      first_seen: at(0),
      last_seen: at(0),
      is_demo: false,
    });
    expect(forged.error).not.toBeNull();
    expect((await a.c.from("alerts").delete().eq("owner_id", a.id)).error).not.toBeNull();
    for (const c of [a.c, service]) {
      expect((await c.rpc("detect_events", { p_ids: [randomUUID()] })).error).not.toBeNull();
    }
  });

  it("demo events raise demo alerts for their owner only", async () => {
    const ip = newIp();
    const now = Date.now();
    const events = Array.from({ length: 12 }, (_, i) => ({
      ...ev(ip, 0),
      event_id: undefined,
      ts: new Date(now - (12 - i) * 1000).toISOString(),
    }));
    const { error } = await b.c.rpc("insert_demo_events", { p_events: events });
    expect(error).toBeNull();
    expect(await alertsFor(ip, b.c)).toMatchObject([
      { rule_id: "brute_force", event_count: 12, is_demo: true },
    ]);
    expect(await alertsFor(ip)).toHaveLength(0);
  });

  it("the demo alert cap keeps 20 per user and never deletes real alerts", async () => {
    await ingest(failures(newIp(), 5));
    const count = async (isDemo: boolean) => {
      const r = await service
        .from("alerts")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", a.id)
        .eq("is_demo", isDemo);
      return r.count;
    };
    const realBefore = await count(false);
    for (let call = 0; call < 6; call++) {
      const events = Array.from({ length: 4 }, newIp).flatMap((ip) =>
        failures(ip, 5).map((e) => ({ ...e, event_id: undefined })),
      );
      const { error } = await a.c.rpc("insert_demo_events", { p_events: events });
      expect(error).toBeNull();
    }
    expect(await count(true)).toBe(20);
    expect(await count(false)).toBe(realBefore);
  }, 30_000);
});
