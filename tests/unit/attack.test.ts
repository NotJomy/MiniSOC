import { describe, expect, it } from "vitest";
import type { AlertRow } from "@/lib/alerts";
import {
  groupAttacks,
  keepChanges,
  MAX_EVENT_CELLS,
  parseAttackEvents,
  selectAttack,
  summarizeAttack,
  type AttackEvent,
} from "@/lib/attack";

const IP = "203.0.113.200";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Text as Postgres sends it. */
const at = (second: number) =>
  new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString().replace("Z", "+00:00");

const severity = {
  port_scan: "medium",
  brute_force: "high",
  login_after_brute_force: "critical",
  ingest_quota_reached: "high",
} as const;

let next = 0;
const alert = (
  rule_id: AlertRow["rule_id"],
  first: number,
  last: number,
  rest: Partial<AlertRow> = {},
): AlertRow => ({
  id: id(next++),
  created_at: at(last),
  rule_id,
  severity: severity[rule_id],
  subject: IP,
  event_count: 5,
  first_seen: at(first),
  last_seen: at(last),
  user_name: null,
  acknowledged_at: null,
  ...rest,
});
const event = (second: number, rest: Partial<AttackEvent> = {}): AttackEvent => ({
  id: id(next++),
  ts: at(second),
  category: "login",
  outcome: "failure",
  user_name: "admin",
  port: null,
  ...rest,
});
const probe = (second: number, port: string) =>
  event(second, { category: "network", outcome: "deny", user_name: null, port });
const done = { acknowledged_at: at(9999) };

describe("groupAttacks", () => {
  it("joins the alerts of one address up to 5 minutes apart", () => {
    const alerts = [
      alert("login_after_brute_force", 9, 15),
      alert("port_scan", 0, 8),
      alert("brute_force", 315, 320), // exactly 5 minutes after the last one
      alert("port_scan", 621, 625), // a second more: another attack
      alert("port_scan", 3, 4, { subject: "203.0.113.7" }),
    ];
    const attacks = groupAttacks(alerts);
    expect(attacks.map((a) => [a.subject, a.alerts.length, a.from, a.to])).toEqual([
      [IP, 3, at(0), at(320)],
      [IP, 1, at(621), at(625)],
      ["203.0.113.7", 1, at(3), at(4)],
    ]);
    expect(attacks[0].alerts[0].rule_id).toBe("port_scan"); // from old to new
  });

  it("orders alerts with equal times the same way in every reading", () => {
    const pair = [alert("brute_force", 0, 5), alert("login_after_brute_force", 0, 5)];
    const ids = (alerts: AlertRow[]) => groupAttacks(alerts)[0].alerts.map((a) => a.id);
    expect(ids(pair)).toEqual(ids([...pair].reverse()));
  });

  it("does not shorten an attack when a later alert ends before", () => {
    const [attack] = groupAttacks([alert("brute_force", 0, 200), alert("port_scan", 10, 20)]);
    expect(attack.to).toBe(at(200));
  });

  it("keeps the microseconds of the limits", () => {
    const late = "2026-01-01T00:00:01.123456+00:00";
    const [attack] = groupAttacks([
      alert("port_scan", 0, 1, { last_seen: "2026-01-01T00:00:01.123+00:00" }),
      alert("brute_force", 0, 1, { last_seen: late }),
    ]);
    expect(attack.to).toBe(late);
  });

  it("puts open attacks first, then the most severe, then the newest", () => {
    const one = (subject: string, ...args: Parameters<typeof alert>) =>
      alert(args[0], args[1], args[2], { subject, ...args[3] });
    const attacks = groupAttacks([
      one("closed", "login_after_brute_force", 900, 950, done),
      one("old scan", "port_scan", 0, 10),
      one("new scan", "port_scan", 100, 110),
      // Its critical alert is done: only the open one counts.
      one("half", "login_after_brute_force", 0, 5, done),
      one("half", "port_scan", 50, 60),
      one("brute", "brute_force", 0, 10),
    ]);
    expect(attacks.map((a) => a.subject)).toEqual(["brute", "new scan", "half", "old scan", "closed"]);
  });

  it("leaves out the quota notice, which is not an attack", () => {
    expect(groupAttacks([alert("ingest_quota_reached", 0, 1, { subject: id(1) })])).toEqual([]);
  });
});

describe("selectAttack", () => {
  const first = alert("brute_force", 0, 10);
  const second = alert("port_scan", 0, 10, { subject: "203.0.113.7" });
  const known = new Set([first.id, second.id]);
  const [shown] = groupAttacks([first, second]);
  const acknowledged = { ...first, ...done };

  it("stays after its last alert is acknowledged, until a new alert arrives", () => {
    const attacks = groupAttacks([acknowledged, second]);
    expect(attacks[0].subject).toBe("203.0.113.7");
    expect(selectAttack(attacks, shown, known)?.subject).toBe(IP);

    const more = groupAttacks([acknowledged, second, alert("brute_force", 50, 60, { subject: "203.0.113.8" })]);
    expect(selectAttack(more, shown, known)?.subject).toBe("203.0.113.8");
  });

  it("moves on when the attack no longer exists, and copes with none", () => {
    expect(selectAttack(groupAttacks([second]), shown, known)?.subject).toBe("203.0.113.7");
    expect(selectAttack(groupAttacks([second]), undefined, new Set())?.subject).toBe("203.0.113.7");
    expect(selectAttack([], shown, known)).toBeUndefined();
  });
});

describe("summarizeAttack", () => {
  const summary = (alerts: AlertRow[], events: AttackEvent[], truncated = false) =>
    summarizeAttack(groupAttacks(alerts)[0], events, truncated);
  const failures = [9, 10, 11, 12, 13, 14].map((s) => event(s));
  const scan = alert("port_scan", 0, 8, { event_count: 3 });
  const brute = alert("brute_force", 9, 14, { user_name: "admin" });
  const access = alert("login_after_brute_force", 9, 15, { user_name: "admin" });

  it("tells a full attack, one cell per event, whatever the order of the rows", () => {
    const events = [...failures, probe(2, "80"), probe(1, "22"), probe(3, "22")].reverse();
    const s = summary([access, brute, scan], events);
    expect(s).toMatchObject({
      outcome: "access", user: "admin", signedInAt: at(15), failures: 6, ports: 3, truncated: false,
    });
    expect(s.portCells).toMatchObject([{ port: "22" }, { port: "80" }, { port: "22" }]);
    expect(s.failureCells).toHaveLength(6);
  });

  it("claims an intrusion only into an account that was attacked", () => {
    const bob = { ...access, user_name: "bob" };
    expect(summary([bob], failures)).toMatchObject({ outcome: "other_access", user: "bob" });
    expect(summary([access, { ...bob, last_seen: at(20) }], failures)).toMatchObject({
      outcome: "access", user: "admin", signedInAt: at(15),
    });
    const nameless = { ...access, user_name: null };
    expect(summary([nameless], [event(9, { user_name: null })]).outcome).toBe("other_access");
  });

  it("does not take a typo after the sign-in, or a failure long before, for a guessed account", () => {
    const access = alert("login_after_brute_force", 0, 10, { user_name: "alice" });
    const [attack] = groupAttacks([access]);
    const root = [1, 2, 3, 4, 5].map((s) => event(s, { user_name: "root" }));
    const outcome = (second: number) =>
      summarizeAttack(attack, [...root, event(second, { user_name: "alice" })], false).outcome;
    expect([130, -291].map(outcome)).toEqual(["other_access", "other_access"]);
    expect([9, 10, -290].map(outcome)).toEqual(["access", "access", "access"]);
  });

  it("says no more than its alerts: failures or ports below the threshold are left out", () => {
    expect(summary([scan], [...failures, probe(1, "22")])).toMatchObject({
      outcome: "scan", failures: 0, failureCells: [], user: null, signedInAt: null,
    });
    expect(summary([brute], [...failures, probe(1, "22")])).toMatchObject({
      outcome: "logins", ports: 0, portCells: [],
    });
  });

  it("counts what the attacker did while the rule was silent", () => {
    const events = Array.from({ length: 30 }, (_, i) => event(9 + i));
    expect(summary([brute], events).failures).toBe(30);
  });

  it("keeps the recorded numbers when the events are gone", () => {
    expect(summary([scan, brute], [])).toMatchObject({
      failures: 5, ports: 3, failureCells: [], portCells: [],
    });
  });

  it("groups by time above the limit, without losing any event", () => {
    const many = Array.from({ length: MAX_EVENT_CELLS + 1 }, (_, i) => event(i));
    expect(summary([brute], many.slice(1)).failureCells[0].kind).toBe("event");
    const { failureCells } = summary([brute], many, true);
    expect(failureCells).toHaveLength(12);
    const counts = failureCells.map((cell) => (cell.kind === "count" ? cell.count : -1));
    expect(counts.reduce((a, b) => a + b)).toBe(many.length);
    expect(Math.min(...counts)).toBeGreaterThan(0);

    // All at the same instant: no division by zero.
    const burst = summary([brute], many.map((e) => ({ ...e, ts: at(0) }))).failureCells;
    expect(burst[0]).toMatchObject({ kind: "count", count: many.length });
  });

  it("ignores probes whose port is not one", () => {
    const events = ["0", "-1", "123456", "<b>", "443"].map((port, i) => probe(i, port));
    expect(summary([{ ...scan, event_count: 1 }], events)).toMatchObject({
      ports: 1, portCells: [{ port: "443" }],
    });
  });
});

describe("keepChanges", () => {
  it("prefers what was changed here to an answer read before", () => {
    const old = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
    const current = [{ id: "a", v: 2 }, { id: "c", v: 2 }];
    const changedAt = new Map([["a", 100], ["c", 100]]);
    expect(keepChanges(old, 99, current, changedAt)).toEqual([{ id: "a", v: 2 }, { id: "b", v: 1 }]);
    expect(keepChanges(old, 101, current, changedAt)).toEqual(old);
    expect(keepChanges(old, 99, [], changedAt)).toEqual(old); // no longer on screen
  });
});

describe("parseAttackEvents", () => {
  it("drops malformed rows only", () => {
    const good = event(1);
    expect(parseAttackEvents([good, { ...good, ts: 5 }, null, { ...good, user_name: "x".repeat(129) }])).toEqual([good]);
  });
});
