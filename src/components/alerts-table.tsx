import Link from "next/link";
import { AlertStatus } from "@/components/alert-status";
import { Cell, DataTable, Row } from "@/components/data-table";
import { SeverityBadge } from "@/components/severity-badge";
import { ruleNames, type AlertRow } from "@/lib/alerts";
import { historyQuery } from "@/lib/history";
import { formatDateTime, formatDay, formatTime, plural } from "@/lib/time";
import { link } from "@/lib/utils";

const DAY_MS = 86_400_000;

type AlertsTableProps = {
  alerts: AlertRow[];
  /** Called with the updated alert after its status was changed. */
  onChange: (alert: AlertRow) => void;
  /** Shows the date too, for rows that may not be from today. */
  withDate?: boolean;
  /** Inside one attack: its address is already in the title, and each rule leads to its history. */
  ofAttack?: { now: number };
  empty?: string;
};

export function AlertsTable({ alerts, onChange, withDate, ofAttack, empty = "No alerts yet." }: AlertsTableProps) {
  const start = withDate ? formatDateTime : formatTime;
  const headings = [
    ...(ofAttack ? [] : ["Raised"]),
    "Severity",
    "Rule",
    ...(ofAttack ? [] : ["Source"]),
    "Why it fired",
    ...(ofAttack ? ["Activity"] : []),
    "Status",
  ];
  return (
    <DataTable headings={headings} endLast empty={alerts.length === 0 ? empty : undefined}>
      {alerts.map((alert) => (
        <Row key={alert.id}>
          {ofAttack ? null : (
            <Cell wide className="font-mono text-[0.95em] whitespace-nowrap stacked:text-muted-foreground">
              {start(alert.created_at)}
            </Cell>
          )}
          <Cell className="whitespace-nowrap">
            <SeverityBadge severity={alert.severity} />
          </Cell>
          <Cell>
            {ofAttack ? (
              <Link
                href={`/alerts?${historyQuery({ range: rangeOf(alert, ofAttack.now), rule: alert.rule_id })}`}
                className={`${link} inline-block min-h-6`}
              >
                {ruleNames[alert.rule_id]}
              </Link>
            ) : (
              ruleNames[alert.rule_id]
            )}
          </Cell>
          {ofAttack ? null : (
            <Cell wide blank={alert.rule_id === "ingest_quota_reached"} className="font-mono text-[0.95em]">
              {alert.subject}
            </Cell>
          )}
          <Cell wide className="wrap-anywhere">
            {reason(alert)}
            {ofAttack ? null : (
              <div className="mt-0.5 text-sm text-muted-foreground">
                <Activity alert={alert} />
              </div>
            )}
          </Cell>
          {ofAttack ? (
            <Cell wide className="text-[0.95em] text-muted-foreground">
              <Activity alert={alert} />
            </Cell>
          ) : null}
          <Cell wide>
            <AlertStatus alert={alert} onChange={onChange} />
          </Cell>
        </Row>
      ))}
    </DataTable>
  );
}

/** When it happened, with the day only if it was not the day of the alert. */
function Activity({ alert }: { alert: AlertRow }) {
  const sameDay = formatDay(alert.first_seen) === formatDay(alert.created_at);
  return (
    <span className="font-mono">
      <span className="whitespace-nowrap">
        {(sameDay ? formatTime : formatDateTime)(alert.first_seen)} to
      </span>{" "}
      <span className="whitespace-nowrap">{formatTime(alert.last_seen)}</span>
    </span>
  );
}

/** Why the rule fired, with the numbers its alert recorded. */
function reason(alert: AlertRow) {
  // Plain text only: the account name comes from attacker-controlled events.
  const user = <bdi>{alert.user_name ?? "an unknown account"}</bdi>;
  switch (alert.rule_id) {
    case "port_scan":
      return <>{plural(alert.event_count, "different port")} denied</>;
    case "brute_force":
      return <>{plural(alert.event_count, "failed login")}, the last as {user}</>;
    case "login_after_brute_force":
      return <>Signed in as {user} after {plural(alert.event_count, "failure")}</>;
    case "ingest_quota_reached":
      return <>An agent filled its daily storage: {plural(alert.event_count, "event")} that day</>;
  }
}

/** Shortest range of the history that still contains the alert. */
export function rangeOf(alert: AlertRow, now: number) {
  const age = now - Date.parse(alert.created_at);
  // An hour of margin, for a page that stays open.
  return age < 23 * 3_600_000 ? "24h" : age < 7 * DAY_MS - 3_600_000 ? "7d" : "all";
}
