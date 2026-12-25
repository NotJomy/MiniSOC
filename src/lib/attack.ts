import { z } from "zod";
import type { AlertRow } from "@/lib/alerts";
import { severities } from "@/lib/severity";

/**
 * Alerts of one address closer than this belong to one attack. It is also how long a login rule
 * stays silent after an alert, so what the attacker did meanwhile still counts (docs/DATABASE.md).
 */
export const ATTACK_GAP_MS = 5 * 60_000;
export const MAX_ATTACK_EVENTS = 500;
/** With more events than this, a cell stands for a stretch of time instead of one event. */
export const MAX_EVENT_CELLS = 40;
const TIME_CELLS = 12;

const PORT = /^[1-9][0-9]{0,4}$/;

/** The part of an event that its attack needs. Everything in it was written by the attacker. */
export const attackEventSchema = z.object({
  id: z.uuid(),
  ts: z.string(),
  category: z.string().max(64),
  outcome: z.string().max(16),
  user_name: z.string().max(128).nullable(),
  port: z.string().nullable(),
});
export type AttackEvent = z.infer<typeof attackEventSchema>;

/** Keeps the valid rows: one malformed row must not hide all the others. */
export function parseAttackEvents(rows: readonly unknown[]): AttackEvent[] {
  return rows.flatMap((row) => {
    const parsed = attackEventSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

/** What one address did, as far as its alerts tell. Never empty; the alerts go from old to new. */
export type Attack = { subject: string; alerts: AlertRow[]; from: string; to: string };

/** Compares two times sent by Postgres. The text decides below the millisecond. */
function compareTimes(a: string, b: string): number {
  return Date.parse(a) - Date.parse(b) || (a < b ? -1 : a > b ? 1 : 0);
}

const isOpen = (alert: AlertRow) => alert.acknowledged_at === null;

/** Position of the most severe alert that counts: open ones, or all when none is open. */
function worst({ alerts }: Attack): number {
  const open = alerts.filter(isOpen);
  const counted = open.length > 0 ? open : alerts;
  return Math.min(...counted.map((alert) => severities.indexOf(alert.severity)));
}

/** Attacks in the order they need attention: open first, then the most severe, then the newest. */
export function groupAttacks(alerts: readonly AlertRow[]): Attack[] {
  const attacks: Attack[] = [];
  const latest = new Map<string, Attack>(); // last attack of each address
  const inOrder = alerts
    .filter((alert) => alert.rule_id !== "ingest_quota_reached") // its subject is an agent
    // Alerts of one batch share their times: the id keeps their order the same in every reading.
    .sort((a, b) => compareTimes(a.first_seen, b.first_seen) || (a.id < b.id ? -1 : 1));
  for (const alert of inOrder) {
    const attack = latest.get(alert.subject);
    if (attack && Date.parse(alert.first_seen) - Date.parse(attack.to) <= ATTACK_GAP_MS) {
      attack.alerts.push(alert);
      if (compareTimes(alert.last_seen, attack.to) > 0) attack.to = alert.last_seen;
    } else {
      const { subject, first_seen: from, last_seen: to } = alert;
      const next = { subject, alerts: [alert], from, to };
      latest.set(subject, next);
      attacks.push(next);
    }
  }
  const open = (attack: Attack) => Number(attack.alerts.some(isOpen));
  return attacks.sort(
    (a, b) => open(b) - open(a) || worst(a) - worst(b) || compareTimes(b.to, a.to),
  );
}

/**
 * The attack to show. Acknowledging its last alert must not replace it under the reader: it stays
 * until an alert arrives that was not in `known`.
 */
export function selectAttack(
  attacks: readonly Attack[],
  shown: Attack | undefined,
  known: ReadonlySet<string>,
): Attack | undefined {
  const news = attacks.some((attack) => attack.alerts.some((alert) => !known.has(alert.id)));
  const shownIds = new Set(shown?.alerts.map((alert) => alert.id));
  const same = attacks.find((attack) => attack.alerts.some((alert) => shownIds.has(alert.id)));
  return (news ? undefined : same) ?? attacks[0];
}

/** Rows as they were read, except those changed here after the reading started. */
export function keepChanges<T extends { id: string }>(
  read: readonly T[],
  readAt: number,
  current: readonly T[],
  changedAt: ReadonlyMap<string, number>,
): T[] {
  const byId = new Map(current.map((row) => [row.id, row]));
  return read.map((row) => (readAt > (changedAt.get(row.id) ?? -1) ? row : byId.get(row.id) ?? row));
}

/** One event, or the number of events in a stretch of time. */
export type Cell =
  | { kind: "event"; id: string; ts: string; port: string | null }
  | { kind: "count"; from: number; to: number; count: number };

export type AttackSummary = {
  /**
   * How far it went. `access`: it signed in to an account it had been guessing. `other_access`:
   * somebody signed in from the same address, which many people may share.
   */
  outcome: "access" | "other_access" | "logins" | "scan";
  /** Account of the sign-in. */
  user: string | null;
  signedInAt: string | null;
  failures: number;
  /** Different ports. */
  ports: number;
  failureCells: Cell[];
  portCells: Cell[];
  /** There were more events than could be read: the numbers are a minimum. */
  truncated: boolean;
};

function toCells(events: readonly AttackEvent[], perEvent: boolean): Cell[] {
  if (perEvent) return events.map(({ id, ts, port }) => ({ kind: "event", id, ts, port }));
  if (events.length === 0) return [];
  const start = Date.parse(events[0].ts);
  const step = Math.max(1, (Date.parse(events[events.length - 1].ts) - start) / TIME_CELLS);
  const cells = Array.from({ length: TIME_CELLS }, (_, i) => ({
    kind: "count" as const,
    from: start + i * step,
    to: start + (i + 1) * step,
    count: 0,
  }));
  for (const { ts } of events) {
    cells[Math.min(TIME_CELLS - 1, Math.floor((Date.parse(ts) - start) / step))].count++;
  }
  return cells;
}

/**
 * Tells an attack from its alerts and events. Events are deleted before alerts: a step whose events
 * are gone keeps the number its alert recorded, and has no cells.
 */
export function summarizeAttack(
  attack: Attack,
  events: readonly AttackEvent[],
  truncated: boolean,
): AttackSummary {
  const ofRule = (rule: AlertRow["rule_id"]) => attack.alerts.filter((a) => a.rule_id === rule);
  const recorded = (alerts: AlertRow[]) => Math.max(0, ...alerts.map((a) => a.event_count));
  const sorted = [...events].sort((a, b) => compareTimes(a.ts, b.ts));

  const scans = ofRule("port_scan");
  const accesses = ofRule("login_after_brute_force");
  const guessing = [...ofRule("brute_force"), ...accesses];
  const failed = guessing.length
    ? sorted.filter((e) => e.category === "login" && e.outcome === "failure")
    : [];
  const probes = scans.length
    ? sorted.filter((e) => e.category === "network" && e.outcome === "deny" && PORT.test(e.port ?? ""))
    : [];

  // As the rule does: only failures of that account in the 5 minutes before the sign-in. A typo of
  // its owner afterwards proves nothing.
  const guessed = ({ user_name, last_seen }: AlertRow) =>
    user_name !== null &&
    failed.some(
      (e) =>
        e.user_name === user_name &&
        compareTimes(e.ts, last_seen) <= 0 &&
        Date.parse(last_seen) - Date.parse(e.ts) <= ATTACK_GAP_MS,
    );
  const intrusion = accesses.findLast(guessed);
  const access = intrusion ?? accesses.at(-1);
  const perEvent = failed.length + probes.length <= MAX_EVENT_CELLS;

  return {
    outcome: intrusion ? "access" : access ? "other_access" : guessing.length ? "logins" : "scan",
    user: access?.user_name ?? null,
    signedInAt: access?.last_seen ?? null,
    failures: Math.max(failed.length, recorded(guessing)),
    ports: Math.max(new Set(probes.map((e) => e.port)).size, recorded(scans)),
    failureCells: toCells(failed, perEvent),
    portCells: toCells(probes, perEvent),
    truncated,
  };
}
