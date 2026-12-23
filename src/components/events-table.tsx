import { SeverityBadge } from "@/components/severity-badge";
import type { EventRow } from "@/lib/events";

type EventsTableProps = {
  events: EventRow[];
  /** Shows the date too, for rows that may not be from today. */
  withDate?: boolean;
  empty?: string;
};

export function EventsTable({ events, withDate, empty = "No events yet." }: EventsTableProps) {
  return (
    <div className="overflow-x-auto border">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            {["Time", "Severity", "Source", "Action", "Outcome", "Source IP", "User", "Message"].map(
              (heading) => (
                <th key={heading} className="px-3 py-2 font-medium whitespace-nowrap">
                  {heading}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {events.length === 0 ? (
            <tr>
              <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : (
            events.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {withDate
                    ? new Date(e.ts).toLocaleString()
                    : new Date(e.ts).toLocaleTimeString()}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <SeverityBadge severity={e.severity} />
                </td>
                <td className="px-3 py-2">{e.source}</td>
                <td className="px-3 py-2">{e.action}</td>
                <td className="px-3 py-2">{e.outcome}</td>
                <td className="px-3 py-2 font-mono">{e.src_ip ?? "—"}</td>
                <td className="px-3 py-2">{e.user_name ?? "—"}</td>
                {/* Plain text only: event data is attacker-controlled. */}
                <td className="max-w-md truncate px-3 py-2">{e.message}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
