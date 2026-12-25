"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { AlertsTable } from "@/components/alerts-table";
import { AttackStrip } from "@/components/attack-strip";
import type { AlertRow } from "@/lib/alerts";
import { summarizeAttack, type Attack, type AttackEvent, type AttackSummary } from "@/lib/attack";
import { severities } from "@/lib/severity";
import { formatDay, formatDuration, plural } from "@/lib/time";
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
      <AlertsTable alerts={shown} onChange={onChange} ofAttack={{ now }} />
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
