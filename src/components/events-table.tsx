import { Cell, DataTable, Row } from "@/components/data-table";
import { SeverityBadge } from "@/components/severity-badge";
import type { EventRow } from "@/lib/events";
import { formatDateTime, formatTime } from "@/lib/time";

type EventsTableProps = {
  events: EventRow[];
  /** Shows the date too, for rows that may not be from today. */
  withDate?: boolean;
  empty?: string;
};

const headings = ["Time", "Severity", "Message", "Source IP", "User", "Source", "Action", "Outcome"];

export function EventsTable({ events, withDate, empty = "No events yet." }: EventsTableProps) {
  const time = withDate ? formatDateTime : formatTime;
  return (
    <DataTable headings={headings} empty={events.length === 0 ? empty : undefined}>
      {/* Plain text only: event data is attacker-controlled. */}
      {events.map((e) => (
        <Row key={e.id} className="tabular:text-[0.9375rem]">
          <Cell className="font-mono text-[0.95em] whitespace-nowrap">{time(e.ts)}</Cell>
          <Cell className="whitespace-nowrap">
            <SeverityBadge severity={e.severity} />
          </Cell>
          <Cell wide blank={!e.message} className="wrap-anywhere">
            <span className="line-clamp-3">{e.message}</span>
          </Cell>
          <Cell blank={!e.src_ip} className="font-mono text-[0.95em]">
            {e.src_ip}
          </Cell>
          <Cell blank={!e.user_name} className="wrap-anywhere">
            {e.user_name}
          </Cell>
          <Cell className="stacked:text-sm stacked:text-muted-foreground">{e.source}</Cell>
          <Cell className="wrap-anywhere stacked:text-sm stacked:text-muted-foreground">{e.action}</Cell>
          <Cell className="stacked:text-sm stacked:text-muted-foreground">{e.outcome}</Cell>
        </Row>
      ))}
    </DataTable>
  );
}
