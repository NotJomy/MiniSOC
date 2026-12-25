"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import { AttackView } from "@/components/attack-view";
import { FirstVisit } from "@/components/first-visit";
import { BucketTable, EventTotals, Sources } from "@/components/overview-parts";
import { SimulateMenu, type Scenario } from "@/components/simulate-menu";
import { Button } from "@/components/ui/button";
import { useOverview, type OverviewData } from "@/hooks/use-overview";
import { useSessionInfo } from "@/hooks/use-session-info";
import { useSimulation } from "@/hooks/use-simulation";
import { groupAttacks } from "@/lib/attack";
import {
  OVERVIEW_POLL_MS,
  overviewRanges,
  overviewRangeSchema,
  parseOverviewRange,
  type OverviewRange,
} from "@/lib/overview";
import { formatDay, formatTime, plural } from "@/lib/time";
import { cn, link } from "@/lib/utils";

// Recharts is large: only this page downloads it, after the numbers.
const EventsChart = dynamic(() => import("@/components/events-chart").then((m) => m.EventsChart), {
  ssr: false,
});

const RETRY = `Trying again every ${OVERVIEW_POLL_MS / 1000} seconds.`;

/** A simulation the visitor ran, and the alerts there were before. */
type Run = { userId: string; scenario: Scenario; at: number; before: ReadonlySet<string> };

export function OverviewPanel() {
  const range = parseOverviewRange(useSearchParams().get("range"));
  const { data, failed, refresh, replaceAlert } = useOverview(range);
  const session = useSessionInfo();
  const { run, pending, error } = useSimulation();
  const [lastRun, setLast] = useState<Run>();

  // Next keeps the pages you leave: an old result must not be told again on return.
  useLayoutEffect(() => () => setLast(undefined), []);

  async function simulate(scenario: Scenario) {
    if (!data) return;
    const { userId } = data;
    const before = new Set(data.alerts.map((alert) => alert.id));
    if (!(await run(scenario.id))) return;
    setLast({ userId, scenario, at: Date.now(), before });
    refresh();
  }

  if (!data || !session) {
    return failed ? (
      <>
        <h1 className="mb-3 text-2xl font-bold">Overview</h1>
        <Notice onRetry={refresh}>
          <b className="font-semibold">Could not load your data.</b> {RETRY}
        </Notice>
      </>
    ) : (
      <Loading />
    );
  }

  const demo = session.mode === "demo";
  const last = lastRun?.userId === data.userId ? lastRun : undefined;
  const newAlerts = last ? data.alerts.filter((alert) => !last.before.has(alert.id)) : [];
  const fresh = data.attack?.alerts.some((alert) => newAlerts.includes(alert)) ?? false;
  const simulation = demo ? (
    <p role="status" className="mb-6 max-w-[80ch] text-muted-foreground empty:sr-only">
      {last ? describeRun(last, data.readAt, newAlerts.length) : null}
      {newAlerts.length > 0 && !fresh ? " A more serious attack stays on screen; the new one is in Alerts." : null}
    </p>
  ) : null;
  const problem = (
    <>
      {error && demo ? (
        <p role="alert" className="mb-6 text-destructive">
          {error}
        </p>
      ) : null}
      {failed ? (
        <Notice onRetry={refresh}>
          <b className="font-semibold">
            {data.range === range
              ? "Could not refresh."
              : `Could not load the ${overviewRanges[range].toLowerCase()}.`}
          </b>{" "}
          Showing the {overviewRanges[data.range].toLowerCase()}, as it was at{" "}
          <span className="font-mono">{formatTime(data.readAt)}</span>. {RETRY}
        </Notice>
      ) : null}
    </>
  );

  const first = demo && data.empty;
  const quota = data.alerts.find(
    (alert) => alert.rule_id === "ingest_quota_reached" && alert.acknowledged_at === null,
  );
  const attacks = groupAttacks(data.alerts).length;
  return (
    <>
      {first ? null : (
        <div className="mb-6 flex min-h-10 items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            {failed ? "Not updating since " : "Updated at "}
            <span className="font-mono">{formatTime(data.readAt)}</span>
            {failed ? "" : `, every ${OVERVIEW_POLL_MS / 1000} seconds`}
          </p>
          {demo ? <SimulateMenu label="Run another attack" pending={pending} onRun={simulate} /> : null}
        </div>
      )}
      {/* Always in this place: screen readers only announce changes inside an existing region. */}
      {simulation}
      {problem}
      {first ? (
        <FirstVisit pending={pending} onRun={simulate} />
      ) : (
        <>
          {quota ? (
            <p className="mb-6">
              <b className="font-semibold">
                Agent <bdi>{quota.subject}</bdi> reached its daily storage quota
              </b>{" "}
              on{" "}
              {formatDay(quota.created_at)}, and its new events were refused.{" "}
              <Link href="/alerts" className={link}>
                See the alert
              </Link>
            </p>
          ) : null}
          {data.attack ? (
            <AttackView
              key={data.attack.alerts[0].id}
              attack={data.attack}
              now={data.readAt}
              fresh={fresh}
              onAlertChange={replaceAlert}
            />
          ) : (
            <NoAttack demo={demo} events={data.stats.totals.events} range={data.range} />
          )}
          {attacks > 1 ? (
            <p className="mt-4">
              <Link href="/alerts" className={`${link} inline-block min-h-6`}>
                {plural(attacks - 1, "other attack")} in your latest alerts
              </Link>
            </p>
          ) : null}
          <Received data={data} range={failed ? data.range : range} />
        </>
      )}
    </>
  );
}

function describeRun({ scenario, at }: Run, readAt: number, alerts: number): string {
  if (readAt < at) return `${scenario.label} sent. Reading the result…`;
  return alerts > 0
    ? `${scenario.label}: ${plural(alerts, "new alert")}.`
    : `${scenario.label}: no new alerts. ${scenario.quiet}`;
}

function Notice({ onRetry, children }: { onRetry: () => void; children: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-input bg-card px-4 py-3">
      <p role="alert">{children}</p>
      <Button variant="outline" className="max-md:h-11" onClick={onRetry}>
        Retry now
      </Button>
    </div>
  );
}

function Loading() {
  return (
    <>
      <h1 className="text-2xl font-bold">Overview</h1>
      <p role="status" className="mt-1.5 mb-7 text-muted-foreground">
        Loading…
      </p>
      <div aria-hidden className="grid h-18 grid-cols-[9fr_6fr_2fr] gap-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-[3px] bg-card" />
        ))}
      </div>
    </>
  );
}

type NoAttackProps = { demo: boolean; events: number; range: OverviewRange };

function NoAttack({ demo, events, range }: NoAttackProps) {
  return (
    <header>
      <h1 className="text-2xl leading-tight font-bold tracking-tight md:text-3xl">No attacks detected</h1>
      <p className="mt-1.5 max-w-[70ch] text-muted-foreground">
        {events > 0 ? (
          <>
            {plural(events, "event")} in the {overviewRanges[range].toLowerCase()}, and no alert. The
            rules look for three patterns, so this does not prove that nothing happened.
          </>
        ) : demo ? (
          `No events in the ${overviewRanges[range].toLowerCase()}. Choose a longer range to see the older ones.`
        ) : (
          <>
            No events in the {overviewRanges[range].toLowerCase()}. Check that{" "}
            <Link href="/agents" className={`${link} text-foreground`}>
              your agents
            </Link>{" "}
            are sending.
          </>
        )}
      </p>
    </header>
  );
}

/** What the range applies to: everything below the attack. */
function Received({ data, range }: { data: OverviewData; range: OverviewRange }) {
  const { stats } = data;
  const stale = data.range !== range;
  const alerted = new Set(data.alerts.map((alert) => alert.subject));
  return (
    <section className="mt-12" aria-labelledby="received">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="received" className="text-lg font-semibold">
          Everything received
        </h2>
        <RangeLinks current={range} />
      </div>
      {/* While another range loads, the previous one stays in place, dimmed. */}
      <div
        aria-busy={stale}
        className={cn("grid gap-x-12 gap-y-9 xl:grid-cols-[3fr_2fr]", stale && "opacity-50")}
      >
        <div className="min-w-0">
          {stats.totals.events === 0 ? (
            <p className="text-muted-foreground">No events in this range.</p>
          ) : (
            <>
              <EventTotals stats={stats} range={data.range} />
              <div
                role="img"
                aria-label="Bar chart of events over time by severity. The table below has its numbers."
                className="h-40"
              >
                <EventsChart series={stats.series} range={data.range} />
              </div>
              <BucketTable series={stats.series} range={data.range} />
            </>
          )}
        </div>
        {stats.totals.events > 0 ? (
          <Sources ips={stats.top_ips} range={data.range} alerted={alerted} />
        ) : null}
      </div>
    </section>
  );
}

function RangeLinks({ current }: { current: OverviewRange }) {
  return (
    <nav aria-label="Range" className="flex rounded-lg bg-sidebar p-[3px] max-sm:w-full">
      {overviewRangeSchema.options.map((range) => (
        <Link
          key={range}
          href={`/overview?range=${range}`}
          scroll={false}
          aria-current={range === current ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center justify-center rounded-[3px] px-3.5 text-[0.9375rem] whitespace-nowrap hover:text-foreground max-sm:flex-1 max-sm:px-1 md:min-h-8.5",
            range === current ? "bg-border font-semibold" : "text-muted-foreground",
          )}
        >
          {overviewRanges[range]}
        </Link>
      ))}
    </nav>
  );
}
