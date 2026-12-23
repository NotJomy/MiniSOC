import { SeverityBadge } from "@/components/severity-badge";
import { formatBucket, type Bucket, type Overview, type OverviewRange } from "@/lib/overview";
import { severities } from "@/lib/severity";

export function StatTiles({ totals }: { totals: Overview["totals"] }) {
  const tiles = [
    { label: "Events", value: totals.events },
    { label: "Failed or denied", value: totals.failed },
    { label: "Alerts", value: totals.alerts },
    { label: "Critical alerts", value: totals.critical_alerts },
  ];
  return (
    <dl className="grid grid-cols-2 border-t border-l lg:grid-cols-4">
      {tiles.map(({ label, value }) => (
        <div key={label} className="border-r border-b p-4">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-2xl font-semibold tracking-tight">{value.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SeverityLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {severities.map((severity) => (
        <li key={severity}>
          <SeverityBadge severity={severity} />
        </li>
      ))}
    </ul>
  );
}

/** The numbers of the chart as text: small bars and colors cannot be read by everybody. */
export function BucketTable({ series, range }: { series: Bucket[]; range: OverviewRange }) {
  const busy = series.filter((bucket) => severities.some((severity) => bucket[severity] > 0));
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        View as table
      </summary>
      <div className="mt-2 max-h-72 overflow-auto border">
        <table className="w-full text-left">
          <thead className="border-b bg-muted">
            <tr>
              <th className="px-3 py-1.5 font-medium">From</th>
              {severities.map((severity) => (
                <th key={severity} className="px-3 py-1.5 text-right font-medium">
                  {severity}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {busy.map((bucket) => (
              <tr key={bucket.t} className="border-b last:border-0">
                <td className="px-3 py-1.5 font-mono whitespace-nowrap">
                  {formatBucket(bucket.t, range)}
                </td>
                {severities.map((severity) => (
                  <td key={severity} className="px-3 py-1.5 text-right tabular-nums">
                    {bucket[severity].toLocaleString()}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

type RankedBarsProps = {
  title: string;
  rows: { label: string; count: number }[];
  empty: string;
  mono?: boolean;
};

/** Horizontal bars with every value written next to them, longest first. */
export function RankedBars({ title, rows, empty, mono }: RankedBarsProps) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className="border p-4">
      <h2 className="mb-3 text-sm font-medium">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      <ul className="flex flex-col gap-3">
        {rows.map(({ label, count }) => (
          <li key={label} className="text-sm">
            <div className="mb-1 flex justify-between gap-4">
              {/* Plain text only: source addresses come from events. */}
              <span className={mono ? "truncate font-mono" : "truncate"}>{label}</span>
              <span className="tabular-nums">{count.toLocaleString()}</span>
            </div>
            <div className="h-2 bg-foreground/70" style={{ width: `${(count / max) * 100}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}
