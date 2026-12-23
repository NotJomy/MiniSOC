"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BucketTable,
  RankedBars,
  SeverityLegend,
  StatTiles,
} from "@/components/overview-parts";
import { SimulateControls } from "@/components/simulate-controls";
import { useOverview } from "@/hooks/use-overview";
import { ruleNames } from "@/lib/alerts";
import {
  overviewRanges,
  overviewRangeSchema,
  parseOverviewRange,
  type Overview,
  type OverviewRange,
} from "@/lib/overview";
import { cn } from "@/lib/utils";

// Recharts is large: only this page downloads it, after the numbers.
const EventsChart = dynamic(() => import("@/components/events-chart").then((m) => m.EventsChart), {
  ssr: false,
});

export function OverviewPanel() {
  const range = parseOverviewRange(useSearchParams().get("range"));
  const { data, failed, refresh } = useOverview(range);

  return (
    <>
      <SimulateControls onSimulated={refresh} />
      <RangeLinks current={range} />
      {failed ? (
        <p role="alert" className="mb-3 text-sm text-destructive">
          Could not refresh the overview.{data ? " The numbers below may be out of date." : ""}
        </p>
      ) : null}
      {data ? (
        // While another range loads, the previous one stays in place, dimmed.
        <div className={cn(data.range !== range && "opacity-50")} aria-busy={data.range !== range}>
          <OverviewContent stats={data.stats} range={data.range} />
        </div>
      ) : failed ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      )}
    </>
  );
}

function RangeLinks({ current }: { current: OverviewRange }) {
  return (
    <nav aria-label="Range" className="mb-4 flex w-fit border">
      {overviewRangeSchema.options.map((range) => (
        <Link
          key={range}
          href={`/overview?range=${range}`}
          aria-current={range === current ? "page" : undefined}
          className={cn(
            "border-l px-3 py-1.5 text-sm first:border-l-0 hover:bg-accent",
            range === current ? "bg-muted font-medium" : "text-muted-foreground",
          )}
        >
          {overviewRanges[range]}
        </Link>
      ))}
    </nav>
  );
}

function OverviewContent({ stats, range }: { stats: Overview; range: OverviewRange }) {
  return (
    <div className="flex flex-col gap-4">
      <StatTiles totals={stats.totals} />
      <section className="border p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Events by severity</h2>
          <SeverityLegend />
        </div>
        {stats.totals.events === 0 ? (
          <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">
            No events in this range.
          </p>
        ) : (
          <>
            <div className="h-64">
              <EventsChart series={stats.series} range={range} />
            </div>
            <BucketTable series={stats.series} range={range} />
          </>
        )}
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <RankedBars
          title="Alerts by rule"
          rows={stats.alerts_by_rule.map((r) => ({ label: ruleNames[r.rule_id], count: r.count }))}
          empty="No alerts in this range."
        />
        <RankedBars
          title="Top source IPs"
          rows={stats.top_ips.map(({ ip, count }) => ({ label: ip, count }))}
          empty="No source addresses in this range."
          mono
        />
      </div>
    </div>
  );
}
