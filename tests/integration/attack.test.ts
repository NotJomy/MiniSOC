// Integration tests for the events of an attack against the real Supabase project.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchOverviewAlerts, fetchRecentAlerts } from "@/data/alerts";
import { fetchAttackEvents, hasEvents } from "@/data/events";
import { groupAttacks, MAX_ATTACK_EVENTS, summarizeAttack, type Attack } from "@/lib/attack";
import { deleteUsers, enabled, memberUser, serviceClient, type TestUser } from "./users";

const IP = "203.0.113.200";
const NOISY = "203.0.113.201";

describe.skipIf(!enabled)("events of an attack (real Supabase)", () => {
  let a: TestUser;
  let b: TestUser;
  let attacks: Attack[];
  let ingest: (events: object[]) => Promise<void>;
  const start = Date.now() - 30 * 60_000;

  const row = (second: number, rest: object) => ({
    event_id: randomUUID(),
    ts: new Date(start + second * 1000).toISOString(),
    severity: "low",
    src_ip: IP,
    ...rest,
  });
  const login = (second: number, outcome: string, src_ip = IP) =>
    row(second, { source: "auth", category: "login", action: "login_attempt", outcome, src_ip, user_name: "admin" });
  const probe = (second: number, dst_port: number) =>
    row(second, { source: "firewall", category: "network", action: "connection", outcome: "deny", metadata: { dst_port } });

  beforeAll(async () => {
    [a, b] = await Promise.all([memberUser(), memberUser()]);
    const service = serviceClient();
    const agent = await service
      .from("agents")
      .insert({
        owner_id: a.id,
        name: "attack-test",
        token_hash: randomBytes(32).toString("hex"),
        token_prefix: "msoc_test",
      })
      .select("id")
      .single();
    if (agent.error) throw new Error(agent.error.message);
    ingest = async (events) => {
      const { error } = await service.rpc("ingest_events", { p_agent_id: agent.data.id, p_events: events });
      if (error) throw new Error(error.message);
    };

    await ingest([
      ...[21, 22, 23, 25, 80, 110, 139, 143, 443].map((port, i) => probe(i, port)),
      ...[9, 10, 11, 12, 13].map((s) => login(s, "failure")),
      login(15, "success"),
      login(16, "failure", "203.0.113.9"), // another address
      login(-400, "failure"), // more than one window before: no alert covers it
    ]);
    // The rule is silent now: these raise no alert, but they are part of the attack.
    await ingest([login(20, "failure"), login(200, "failure"), login(700, "failure")]);
    for (let sent = 0; sent <= MAX_ATTACK_EVENTS; sent += 100) {
      await ingest(Array.from({ length: 100 }, (_, i) => login((sent + i) / 10, "failure", NOISY)));
    }
    attacks = groupAttacks(await fetchRecentAlerts(a.c));
  }, 60_000);

  afterAll(() => deleteUsers(a?.id, b?.id), 30_000);

  const attackOf = (ip: string) => attacks.find((attack) => attack.subject === ip)!;

  it("reads the steps of the attack, silence of the rule included", async () => {
    const attack = attackOf(IP);
    expect(attack.alerts).toHaveLength(3);
    const { events, truncated } = await fetchAttackEvents(a.c, attack);
    const summary = summarizeAttack(attack, events, truncated);
    expect(summary).toMatchObject({ outcome: "access", user: "admin", ports: 9, truncated: false });
    // 5 before the alert and 2 after; the one 11 minutes later is not part of it.
    expect(summary.failures).toBe(7);
    expect(events.map((e) => (Date.parse(e.ts) - start) / 1000)).toEqual([
      200, 20, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
    ]);
    expect(summary.portCells).toMatchObject(
      ["21", "22", "23", "25", "80", "110", "139", "143", "443"].map((port) => ({ port })),
    );
  });

  it("says so when there are too many events, and keeps the newest", async () => {
    const { events, truncated } = await fetchAttackEvents(a.c, attackOf(NOISY));
    expect(truncated).toBe(true);
    expect(events).toHaveLength(MAX_ATTACK_EVENTS);
    expect(Date.parse(events[0].ts) - start).toBe(59_900);
  });

  it("keeps an open critical alert that 50 newer ones push out", async () => {
    // Five failures from each of 50 addresses: one alert each.
    for (let sent = 0; sent < 50; sent += 20) {
      const addresses = Array.from({ length: Math.min(20, 50 - sent) }, (_, i) => `198.51.100.${sent + i + 1}`);
      await ingest(addresses.flatMap((ip) => [1, 2, 3, 4, 5].map((s) => login(1000 + s, "failure", ip))));
    }
    const critical = attackOf(IP).alerts.find((alert) => alert.severity === "critical")!;
    const ids = (alerts: { id: string }[]) => alerts.map((alert) => alert.id);
    expect(ids(await fetchRecentAlerts(a.c))).not.toContain(critical.id);
    const shown = await fetchOverviewAlerts(a.c, AbortSignal.timeout(10_000));
    expect(ids(shown)).toContain(critical.id);
    expect(groupAttacks(shown)[0].subject).toBe(IP);
  });

  it("shows nothing of A to B, even knowing the address and the time", async () => {
    expect(await fetchRecentAlerts(b.c)).toEqual([]);
    expect(await fetchAttackEvents(b.c, attackOf(IP))).toEqual({ events: [], truncated: false });
    const signal = AbortSignal.timeout(10_000);
    expect(await fetchOverviewAlerts(b.c, signal)).toEqual([]);
    expect([await hasEvents(a.c, signal), await hasEvents(b.c, signal)]).toEqual([true, false]);
  });
});
