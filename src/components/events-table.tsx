import type { EventRow, Severity } from "@/lib/events";
import { cn } from "@/lib/utils";

const severityColor: Record<Severity, string> = {
  info: "bg-slate-400",
  low: "bg-sky-500",
  medium: "bg-amber-500",
  high: "bg-orange-600",
  critical: "bg-red-600",
};

export function EventsTable({ events }: { events: EventRow[] }) {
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
                No events yet.
              </td>
            </tr>
          ) : (
            events.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {new Date(e.ts).toLocaleTimeString()}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className={cn("mr-2 inline-block size-2", severityColor[e.severity])} />
                  {e.severity}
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
