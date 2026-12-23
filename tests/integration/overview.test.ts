// Integration tests for overview_stats against the real Supabase project.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deleteUsers,
  enabled,
  memberUser,
  publicClient,
  serviceClient,
  type TestUser,
} from "./users";

const STEP = 6 * 3_600_000; // bucket of the 7d range
const BUCKETS = 28;
const LEVELS = ["info", "low", "medium", "high", "critical"] as const;

type Bucket = { t: string } & Record<(typeof LEVELS)[number], number>;
type Stats = {
  from: string;
  to: string;
  totals: { events: number; failed: number; alerts: number; critical_alerts: number };
  series: Bucket[];
  alerts_by_rule: { rule_id: string; count: number }[];
  top_ips: { ip: string; count: number }[];
};

const levels = (bucket: Bucket) => LEVELS.map((level) => bucket[level]);

describe.skipIf(!enabled)("overview_stats (real Supabase)", () => {
  let a: TestUser;
  let b: TestUser;
  let from: number;

  async function stats(user: TestUser, range: string): Promise<Stats> {
    const { data, error } = await user.c.rpc("overview_stats", { p_range: range });
    if (error) throw new Error(error.message);
    return data as Stats;
  }

  beforeAll(async () => {
    // The window moves every 6 hours: do not start right before that.
    const left = STEP - (Date.now() % STEP);
    if (left < 60_000) await new Promise((resolve) => setTimeout(resolve, left + 2_000));
    from = (Math.floor(Date.now() / STEP) + 1 - BUCKETS) * STEP;

    a = await memberUser();
    b = await memberUser();
    const service = serviceClient();
    const agent = await service
      .from("agents")
      .insert({
        owner_id: a.id,
        name: "overview-test",
        token_hash: randomBytes(32).toString("hex"),
        token_prefix: "msoc_test",
      })
      .select("id")
      .single();
    if (agent.error) throw new Error(agent.error.message);

    const ev = (ms: number, severity: string, outcome: string, src_ip: string | null) => ({
      event_id: randomUUID(),
      ts: new Date(ms).toISOString(),
      source: "auth",
      category: "login",
      severity,
      action: "login_attempt",
      outcome,
      src_ip,
      user_name: "admin",
    });
    const recent = from + (BUCKETS - 2) * STEP; // previous bucket: complete, never in the future
    const events = [
      ev(from - 1, "critical", "failure", "203.0.113.99"), // just outside the window
      ev(from, "info", "success", "203.0.113.2"),
      ev(from + STEP - 1, "medium", "deny", "203.0.113.2"),
      ev(from + STEP, "low", "unknown", null),
      // 5 failures and a login: one high and one critical alert.
      ...[0, 1, 2, 3, 4].map((s) => ev(recent + s * 1000, "high", "failure", "203.0.113.1")),
      ev(recent + 5000, "info", "success", "203.0.113.1"),
      ...[3, 4, 5, 6].map((n) => ev(recent, "info", "allow", `203.0.113.${n}`)),
    ];
    const { data, error } = await service.rpc("ingest_events", {
      p_agent_id: agent.data.id,
      p_events: events,
    });
    if (error) throw new Error(error.message);
    expect(data).toBe(events.length);
  }, 120_000);

  afterAll(() => deleteUsers(a?.id, b?.id), 30_000);

  it("adds up known events and alerts", async () => {
    const s = await stats(a, "7d");
    expect(Date.parse(s.from)).toBe(from);
    expect(s.totals).toEqual({ events: 13, failed: 6, alerts: 2, critical_alerts: 1 });
    expect(s.alerts_by_rule).toEqual([
      { rule_id: "brute_force", count: 1 },
      { rule_id: "login_after_brute_force", count: 1 },
    ]);
  });

  it("puts events on the right side of the bucket limits and fills the gaps", async () => {
    const { series } = await stats(a, "7d");
    expect(series.map((bucket) => Date.parse(bucket.t))).toEqual(
      Array.from({ length: BUCKETS }, (_, i) => from + i * STEP),
    );
    expect(levels(series[0])).toEqual([1, 0, 1, 0, 0]);
    expect(levels(series[1])).toEqual([0, 1, 0, 0, 0]);
    expect(levels(series[2])).toEqual([0, 0, 0, 0, 0]);
    expect(levels(series[BUCKETS - 2])).toEqual([5, 0, 0, 5, 0]);
  });

  it("returns the five busiest IPs and ignores events without one", async () => {
    expect((await stats(a, "7d")).top_ips).toEqual([
      { ip: "203.0.113.1", count: 6 },
      { ip: "203.0.113.2", count: 2 },
      { ip: "203.0.113.3", count: 1 },
      { ip: "203.0.113.4", count: 1 },
      { ip: "203.0.113.5", count: 1 },
    ]);
  });

  it("shows nothing of A to B, in every range", async () => {
    for (const [range, buckets] of [["1h", 30], ["24h", 24], ["7d", 28]] as const) {
      const s = await stats(b, range);
      expect(s.totals).toEqual({ events: 0, failed: 0, alerts: 0, critical_alerts: 0 });
      expect(s.series).toHaveLength(buckets);
      expect(s.series.flatMap(levels).every((n) => n === 0)).toBe(true);
      expect(s.alerts_by_rule).toEqual([]);
      expect(s.top_ips).toEqual([]);
    }
  });

  it("rejects unknown ranges and callers without a session", async () => {
    for (const range of ["30d", "", null]) {
      const { error } = await a.c.rpc("overview_stats", { p_range: range });
      expect(error?.code).toBe("22023");
    }
    const { error } = await publicClient().rpc("overview_stats", { p_range: "7d" });
    expect(error?.code).toBe("42501");
  });
});
