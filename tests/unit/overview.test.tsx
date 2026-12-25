import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BucketTable, EventTotals, Sources } from "@/components/overview-parts";
import { formatBucket, overviewSchema, parseOverviewRange, type Bucket } from "@/lib/overview";

const bucket = (t: string, counts: Partial<Bucket> = {}): Bucket => ({
  t, info: 0, low: 0, medium: 0, high: 0, critical: 0, ...counts,
});

describe("parseOverviewRange", () => {
  it("falls back to the default for anything unknown", () => {
    expect(parseOverviewRange("7d")).toBe("7d");
    for (const value of [null, "", "all", "30d", "toString"]) {
      expect(parseOverviewRange(value)).toBe("1h");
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
    const ips = [{ ip: "<img src=x onerror=alert(1)>", count: 1 }];
    const html = renderToStaticMarkup(<Sources ips={ips} range="1h" alerted={new Set()} />);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("puts the addresses that raised alerts before the busiest ones", () => {
    const ips = [{ ip: "198.51.100.1", count: 90 }, { ip: "203.0.113.1", count: 2 }];
    const html = renderToStaticMarkup(<Sources ips={ips} range="7d" alerted={new Set(["203.0.113.1"])} />);
    expect(html).toMatch(/>203\.0\.113\.1<.*Raised alerts.*>198\.51\.100\.1</);
    expect(html.match(/Raised alerts/g)).toHaveLength(1);
    expect(html).toContain("/events?view=history&amp;range=7d&amp;ip=203.0.113.1");
  });

  it("lists only buckets with events in the table", () => {
    const series = [bucket("2026-01-01T00:00:00Z"), bucket("2026-01-01T01:00:00Z", { critical: 3 })];
    const html = renderToStaticMarkup(<BucketTable series={series} range="24h" />);
    expect(html.match(/<tr/g)).toHaveLength(2); // heading and one row
  });

  it("adds up the severities and links each one to its events", () => {
    const stats = {
      from: "", to: "", alerts_by_rule: [], top_ips: [],
      totals: { events: 11, failed: 7, alerts: 0, critical_alerts: 0 },
      series: [bucket("2026-01-01T00:00:00Z", { low: 4 }), bucket("2026-01-01T01:00:00Z", { low: 6, high: 1 })],
    };
    const text = renderToStaticMarkup(<EventTotals stats={stats} range="1h" />);
    expect(text).toContain("11 events");
    expect(text).toContain("7 of them failed or denied");
    expect(text).toMatch(/severity=low"[^>]*>10 low</);
    expect(text).toMatch(/severity=critical"[^>]*>0 critical</);
  });

  it("writes the day only in the longest range", () => {
    const t = new Date(2026, 11, 24, 18, 5).toISOString();
    expect(formatBucket(t, "1h")).toBe("18:05");
    expect(formatBucket(t, "7d")).toBe("24 Dec 18:05");
  });
});
