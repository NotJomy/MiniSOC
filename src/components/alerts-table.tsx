import { AlertStatus } from "@/components/alert-status";
import { SeverityBadge } from "@/components/severity-badge";
import { ruleNames, type AlertRow } from "@/lib/alerts";

const headings = ["Raised", "Severity", "Rule", "Source", "User", "Count at alert", "Activity", "Status"];

const time = (iso: string) => new Date(iso).toLocaleTimeString();
const dateTime = (iso: string) => new Date(iso).toLocaleString();

type AlertsTableProps = {
  alerts: AlertRow[];
  /** Called with the updated alert after its status was changed. */
  onChange: (alert: AlertRow) => void;
  /** Shows the date too, for rows that may not be from today. */
  withDate?: boolean;
  empty?: string;
};

export function AlertsTable({ alerts, onChange, withDate, empty = "No alerts yet." }: AlertsTableProps) {
  const start = withDate ? dateTime : time;
  return (
    <div className="overflow-x-auto border">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            {headings.map((heading) => (
              <th key={heading} className="px-3 py-2 font-medium whitespace-nowrap">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {alerts.length === 0 ? (
            <tr>
              <td colSpan={headings.length} className="px-3 py-6 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : (
            alerts.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="px-3 py-2 font-mono whitespace-nowrap">{start(a.created_at)}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <SeverityBadge severity={a.severity} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{ruleNames[a.rule_id]}</td>
                <td className="px-3 py-2 font-mono">{a.subject}</td>
                {/* Plain text only: the user name comes from attacker-controlled events. */}
                <td className="max-w-xs truncate px-3 py-2">{a.user_name ?? "—"}</td>
                <td className="px-3 py-2 font-mono">{a.event_count}</td>
                <td className="px-3 py-2 font-mono">
                  <span className="whitespace-nowrap">{start(a.first_seen)} –</span>{" "}
                  <span className="whitespace-nowrap">{time(a.last_seen)}</span>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <AlertStatus alert={a} onChange={onChange} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
