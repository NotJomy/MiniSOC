import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BucketTable, RankedBars, StatTiles } from "@/components/overview-parts";
import { overviewSchema, parseOverviewRange, type Bucket } from "@/lib/overview";

const bucket = (t: string, counts: Partial<Bucket> = {}): Bucket => ({
  t, info: 0, low: 0, medium: 0, high: 0, critical: 0, ...counts,
});

describe("parseOverviewRange", () => {
  it("falls back to the default for anything unknown", () => {
    expect(parseOverviewRange("7d")).toBe("7d");
    for (const value of [null, "", "all", "30d", "toString"]) {
      expect(parseOverviewRange(value)).toBe("24h");
    }
  });
});

describe("overviewSchema", () => {
  const stats = {
    from: "2026-01-01T00:00:00+00:00",
    to: "2026-01-02T00:00:00+00:00",
    totals: { events: 1, failed: 0, alerts: 1, critical_alerts: 0 },
    series: [bucket("2026-01-01T00:00:00+00:00", { info: 1 })],
    alerts_by_rule: [{ rule_id: "port_scan", count: 1 }],
    top_ips: [{ ip: "203.0.113.1", count: 1 }],
  };

  it("accepts the shape of overview_stats and rejects impossible counts", () => {
    expect(overviewSchema.parse(stats)).toEqual(stats);
    const negative = { ...stats, totals: { ...stats.totals, events: -1 } };
    expect(overviewSchema.safeParse(negative).success).toBe(false);
  });
});

describe("overview parts", () => {
  it("renders hostile labels as inert text", () => {
    const rows = [{ label: "<img src=x onerror=alert(1)>", count: 1 }];
    const html = renderToStaticMarkup(<RankedBars title="IPs" rows={rows} empty="-" />);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("scales bars to the largest value and explains an empty list", () => {
    const rows = [{ label: "a", count: 8 }, { label: "b", count: 2 }];
    const html = renderToStaticMarkup(<RankedBars title="IPs" rows={rows} empty="Nothing" />);
    expect(html).toContain("width:100%");
    expect(html).toContain("width:25%");
    expect(renderToStaticMarkup(<RankedBars title="IPs" rows={[]} empty="Nothing" />)).toContain("Nothing");
  });

  it("lists only buckets with events in the table", () => {
    const series = [bucket("2026-01-01T00:00:00Z"), bucket("2026-01-01T01:00:00Z", { critical: 3 })];
    const html = renderToStaticMarkup(<BucketTable series={series} range="24h" />);
    expect(html.match(/<tr/g)).toHaveLength(2); // heading and one row
  });

  it("shows the four totals", () => {
    const totals = { events: 11, failed: 22, alerts: 33, critical_alerts: 44 };
    const html = renderToStaticMarkup(<StatTiles totals={totals} />);
    for (const value of [11, 22, 33, 44]) expect(html).toContain(`>${value}<`);
  });
});
