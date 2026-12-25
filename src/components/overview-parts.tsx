import Link from "next/link";
import { historyQuery } from "@/lib/history";
import { formatBucket, type Bucket, type Overview, type OverviewRange } from "@/lib/overview";
import { severities, severityColor } from "@/lib/severity";
import { plural } from "@/lib/time";
import { cn, link } from "@/lib/utils";

const eventsPath = (filters: Record<string, string>) => `/events?${historyQuery(filters)}`;

/** Total of the range, and how many events of each severity. */
export function EventTotals({ stats, range }: { stats: Overview; range: OverviewRange }) {
  return (
    <>
      <p>
        <Link href={eventsPath({ range })} className={`${link} inline-block min-h-6 font-semibold`}>
          {plural(stats.totals.events, "event")}
        </Link>
        , {stats.totals.failed.toLocaleString("en")} of them failed or denied
      </p>
      <p className="text-sm text-muted-foreground">
        Severity of each event as it arrived. An alert can be more severe than its events.
      </p>
      <ul className="mt-1.5 mb-4 flex flex-wrap gap-x-5 gap-y-1">
        {severities.map((severity) => (
          <li key={severity} className="flex min-h-7 items-center gap-2">
            <span className={cn("size-2.5 rounded-[2px]", severityColor[severity])} />
            <Link href={eventsPath({ range, severity })} className={link}>
              {stats.series.reduce((sum, bucket) => sum + bucket[severity], 0).toLocaleString("en")}{" "}
              {severity}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The numbers of the chart as text: small bars and colors cannot be read by everybody. */
export function BucketTable({ series, range }: { series: Bucket[]; range: OverviewRange }) {
  const busy = series.filter((bucket) => severities.some((severity) => bucket[severity] > 0));
  return (
    <details className="mt-3 text-sm">
      <summary className="min-h-6 w-fit cursor-pointer text-muted-foreground hover:text-foreground">
        View as table
      </summary>
      <div className="mt-2 max-h-72 overflow-auto">
        <table className="w-full text-left">
          <thead className="border-b text-muted-foreground">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-normal">From</th>
              {severities.map((severity) => (
                <th key={severity} scope="col" className="px-1.5 py-1.5 text-right font-normal last:pr-0 sm:px-3">
                  {severity}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {busy.map((bucket) => (
              <tr key={bucket.t} className="border-b last:border-0">
                <td className="py-1.5 pr-2 font-mono whitespace-nowrap">
                  {formatBucket(bucket.t, range)}
                </td>
                {severities.map((severity) => (
                  <td key={severity} className="px-1.5 py-1.5 text-right tabular-nums last:pr-0 sm:px-3">
                    {bucket[severity].toLocaleString("en")}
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

type SourcesProps = {
  ips: Overview["top_ips"];
  range: OverviewRange;
  /** Addresses with an alert. */
  alerted: ReadonlySet<string>;
};

/** The busiest addresses. Those with an alert come first: volume alone is not a threat. */
export function Sources({ ips, range, alerted }: SourcesProps) {
  const sorted = [...ips].sort((a, b) => Number(alerted.has(b.ip)) - Number(alerted.has(a.ip)));
  return (
    <section aria-labelledby="sources">
      <h3 id="sources" className="mb-2 font-semibold">
        Busiest sources
      </h3>
      {ips.length === 0 ? (
        <p className="text-muted-foreground">No source addresses in this range.</p>
      ) : (
        <ul>
          {sorted.map(({ ip, count }) => (
            <li key={ip} className="flex min-h-11 flex-wrap items-center gap-x-4 border-b">
              {/* Plain text only: source addresses come from events. */}
              <Link href={eventsPath({ range, ip })} className={`${link} mr-auto font-mono wrap-anywhere`}>
                {ip}
              </Link>
              {alerted.has(ip) ? <span className="text-sm font-semibold">Raised alerts</span> : null}
              <span className="min-w-18 text-right">{plural(count, "event")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
