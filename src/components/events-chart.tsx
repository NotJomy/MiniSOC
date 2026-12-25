"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { formatBucket, type Bucket, type OverviewRange } from "@/lib/overview";
import { severities, severityColor, severityFill } from "@/lib/severity";
import { cn } from "@/lib/utils";

type EventsChartProps = { series: Bucket[]; range: OverviewRange };

const tick = { fontSize: 12, fill: "var(--muted-foreground)" };

/**
 * Events per bucket, stacked by severity with the most severe at the baseline. Not a stop for the
 * keyboard: the same numbers are in a table next to it.
 */
export function EventsChart({ series, range }: EventsChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart accessibilityLayer={false} data={series} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="t"
          tickFormatter={(t: string) => formatBucket(t, range)}
          tick={tick}
          tickLine={false}
          axisLine={{ stroke: "var(--border)" }}
          interval="equidistantPreserveStart"
          minTickGap={24}
        />
        <YAxis
          allowDecimals={false}
          tickFormatter={(n: number) => n.toLocaleString()}
          tick={tick}
          tickLine={false}
          axisLine={false}
          width="auto"
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", stroke: "none" }}
          isAnimationActive={false}
          content={(props) => <BucketTooltip {...props} range={range} />}
        />
        {severities.map((severity) => (
          <Bar
            key={severity}
            dataKey={severity}
            stackId="events"
            fill={severityFill[severity]}
            maxBarSize={24}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function BucketTooltip({
  active,
  payload,
  range,
}: TooltipContentProps & { range: OverviewRange }) {
  const bucket = payload?.[0]?.payload as Bucket | undefined;
  if (!active || !bucket) return null;
  return (
    <div className="border bg-background px-3 py-2 text-sm">
      <p className="mb-1 text-muted-foreground">From {formatBucket(bucket.t, range)}</p>
      {severities.map((severity) => (
        <p key={severity} className="flex items-center gap-2">
          <span className={cn("h-0.5 w-3", severityColor[severity])} />
          <span className="font-medium tabular-nums">{bucket[severity].toLocaleString()}</span>
          <span className="text-muted-foreground">{severity}</span>
        </p>
      ))}
    </div>
  );
}
