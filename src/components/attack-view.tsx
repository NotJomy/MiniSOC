"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { AlertStatus } from "@/components/alert-status";
import { AttackStrip } from "@/components/attack-strip";
import { SeverityBadge } from "@/components/severity-badge";
import { ruleNames, type AlertRow } from "@/lib/alerts";
import { summarizeAttack, type Attack, type AttackEvent, type AttackSummary } from "@/lib/attack";
import { historyQuery } from "@/lib/history";
import { severities } from "@/lib/severity";
import { formatDay, formatDuration, formatTime, plural } from "@/lib/time";
import { link } from "@/lib/utils";

const MAX_ALERTS = 5;
const DAY_MS = 86_400_000;

type AttackViewProps = {
  attack: Attack & { events: AttackEvent[]; truncated: boolean };
  /** Moment of the reading, to tell today from other days. */
  now: number;
  /** The visitor has just caused it. */
  fresh: boolean;
  onAlertChange: (alert: AlertRow) => void;
};

export function AttackView({ attack, now, fresh, onAlertChange }: AttackViewProps) {
  const summary = summarizeAttack(attack, attack.events, attack.truncated);
  const open = attack.alerts.filter((alert) => alert.acknowledged_at === null).length;
  const heading = useRef<HTMLHeadingElement>(null);

  // The button that was pressed is gone: keyboards and screen readers continue at the result.
  useEffect(() => {
    if (fresh && document.activeElement === document.body) heading.current?.focus();
  }, [fresh]);

  return (
    <>
      <header className="mb-7">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-2xl leading-tight font-bold tracking-tight wrap-anywhere md:text-3xl"
        >
          <Headline attack={attack} summary={summary} />
        </h1>
        <p className="mt-1.5 max-w-[70ch] text-muted-foreground">
          {story(attack, summary, now)}{" "}
          {open > 0
            ? `${plural(open, "alert")} still open.`
            : attack.alerts.length === 1
              ? "Its alert is acknowledged."
              : "All its alerts are acknowledged."}
        </p>
      </header>
      <section aria-label="The attack, step by step">
        <AttackStrip summary={summary} fresh={fresh} />
      </section>
      <AttackAlerts alerts={attack.alerts} now={now} onChange={onAlertChange} />
    </>
  );
}

function Headline({ attack, summary }: { attack: Attack; summary: AttackSummary }) {
  const ip = <span className="font-mono">{attack.subject}</span>;
  // Plain text only: the account name comes from attacker-controlled events.
  const user = <bdi>{summary.user ?? "an unknown account"}</bdi>;
  switch (summary.outcome) {
    case "access":
      return <>{ip} got in as {user}</>;
    case "other_access":
      return <>{ip} signed in as {user} after failed logins</>;
    case "logins":
      return <>{ip} tried to get in</>;
    case "scan":
      return <>{ip} scanned {plural(summary.ports, "port")}</>;
  }
}

function story(attack: Attack & { events: AttackEvent[] }, summary: AttackSummary, now: number) {
  const least = summary.truncated ? "at least " : "";
  const steps = [
    summary.ports > 0 && `scanned ${least}${plural(summary.ports, "port")}`,
    summary.failures > 0 && `failed ${least}${plural(summary.failures, "login")}`,
    summary.signedInAt && "signed in",
  ].filter((step) => step !== false && step !== null);
  const text =
    steps.length > 1 ? `${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1]}` : steps[0];

  const start = Date.parse(attack.from);
  const end = Math.max(Date.parse(attack.to), ...attack.events.map((event) => Date.parse(event.ts)));
  const day = formatDay(start) === formatDay(now) && now - start < DAY_MS ? "" : `On ${formatDay(start)}, `;
  const sentence = `${day ? `${day}over` : "Over"} ${formatDuration(end - start)}, it ${text}.`;
  return summary.outcome === "other_access"
    ? `${sentence} We could not confirm that this account was the one being guessed: other people may share the address.`
    : sentence;
}

/** Why the rule fired, with the numbers its alert recorded. */
function reason(alert: AlertRow) {
  const user = <bdi>{alert.user_name ?? "an unknown account"}</bdi>;
  switch (alert.rule_id) {
    case "port_scan":
      return <>{plural(alert.event_count, "different port")} denied</>;
    case "brute_force":
      return <>{plural(alert.event_count, "failed login")}, the last as {user}</>;
    case "login_after_brute_force":
      return <>Signed in as {user} after {plural(alert.event_count, "failure")}</>;
    case "ingest_quota_reached":
      return <>Daily storage quota reached</>;
  }
}

/** Shortest range of the history that still contains the alert. */
export function rangeOf(alert: AlertRow, now: number) {
  const age = now - Date.parse(alert.created_at);
  // An hour of margin, for a page that stays open.
  return age < 23 * 3_600_000 ? "24h" : age < 7 * DAY_MS - 3_600_000 ? "7d" : "all";
}

type AttackAlertsProps = {
  alerts: AlertRow[];
  now: number;
  onChange: (alert: AlertRow) => void;
};

function AttackAlerts({ alerts, now, onChange }: AttackAlertsProps) {
  const sorted = [...alerts].sort(
    (a, b) =>
      severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
      Date.parse(b.last_seen) - Date.parse(a.last_seen),
  );
  const shown = sorted.slice(0, MAX_ALERTS);
  return (
    <section className="mt-8" aria-labelledby="attack-alerts">
      <h2 id="attack-alerts" className="mb-3 text-lg font-semibold">
        Alerts from this attack
      </h2>
      {/* On a phone each row becomes a block; the roles keep it a table for screen readers. */}
      <table role="table" className="w-full text-left max-md:block">
        <thead role="rowgroup" className="text-sm text-muted-foreground max-md:sr-only">
          <tr role="row" className="border-b">
            {["Severity", "Rule", "Why it fired", "Activity", "Status"].map((heading) => (
              <th
                key={heading}
                role="columnheader"
                scope="col"
                className="pr-4 pb-2 font-normal last:pr-0 last:text-right"
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-md:block">
          {shown.map((alert) => (
            <tr
              key={alert.id}
              role="row"
              className="border-b max-md:grid max-md:grid-cols-[auto_1fr] max-md:gap-x-3 max-md:gap-y-1 max-md:py-3.5 md:[&>td]:py-2.5 md:[&>td]:pr-4 md:[&>td:last-child]:pr-0"
            >
              <td role="cell" className="whitespace-nowrap">
                <SeverityBadge severity={alert.severity} />
              </td>
              <td role="cell">
                <Link
                  href={`/alerts?${historyQuery({ range: rangeOf(alert, now), rule: alert.rule_id })}`}
                  className={`${link} inline-block min-h-6`}
                >
                  {ruleNames[alert.rule_id]}
                </Link>
              </td>
              <td role="cell" className="wrap-anywhere max-md:col-span-2">
                {reason(alert)}
              </td>
              <td role="cell" className="font-mono text-[0.95em] text-muted-foreground max-md:col-span-2">
                <span className="whitespace-nowrap">{formatTime(alert.first_seen)} to</span>{" "}
                <span className="whitespace-nowrap">{formatTime(alert.last_seen)}</span>
              </td>
              <td role="cell" className="max-md:col-span-2 md:[&>div]:justify-end">
                <AlertStatus alert={alert} onChange={onChange} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {alerts.length > MAX_ALERTS ? (
        <p className="mt-3">
          <Link href="/alerts" className={`${link} inline-block min-h-6`}>
            See the other {plural(alerts.length - MAX_ALERTS, "alert")}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
