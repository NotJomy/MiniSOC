import { describe, expect, it } from "vitest";
import {
  afterCursor,
  alertFiltersSchema,
  eventFiltersSchema,
  historyQuery,
  PAGE_SIZE,
  parseFilters,
  rangeStart,
  toPage,
} from "@/lib/history";

const parse = (query: string) => parseFilters(eventFiltersSchema, new URLSearchParams(query));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TIME = "2026-12-23T10:00:00.123456+00:00";

describe("parseFilters", () => {
  it("uses the default range and ignores parameters that are not filters", () => {
    expect(parse("view=history&utm_source=x")).toEqual({ range: "24h" });
  });

  it("round-trips through the query string", () => {
    const filters = { range: "7d", severity: "high", source: "auth", outcome: "deny", ip: "2001:db8::1" };
    expect(parse(historyQuery(filters))).toEqual(filters);
    expect(historyQuery({ range: "24h", severity: undefined, ip: "" })).toBe("view=history&range=24h");
  });

  it.each([
    "range=30d",
    "range=toString",
    "severity=",
    "severity=HIGH",
    "severity=high&severity=low",
    "source=auth,web",
    "outcome=deny)",
    "ip=1.2.3",
    "ip=1.2.3.4/0",
    "ip=1.2.3.4,severity.eq.high",
    `ip=${"1".repeat(5000)}`,
  ])("rejects %s", (query) => {
    expect(parse(query)).toBeNull();
  });
});

describe("alert filters", () => {
  const parseAlert = (query: string) => parseFilters(alertFiltersSchema, new URLSearchParams(query));

  it("accepts known rules and severities only", () => {
    const filters = { range: "all", severity: "critical", rule: "port_scan", status: "open" };
    expect(parseAlert(historyQuery(filters))).toEqual(filters);
    expect(parseAlert("rule=port_scan,id.not.is.null")).toBeNull();
    expect(parseAlert("rule=__proto__")).toBeNull();
    expect(parseAlert("status=closed")).toBeNull();
  });
});

describe("rangeStart", () => {
  it("counts back from now, and has no start for all", () => {
    const now = Date.parse("2026-12-23T10:00:00Z");
    expect(rangeStart("1h", now)).toBe("2026-12-23T09:00:00.000Z");
    expect(rangeStart("7d", now)).toBe("2026-12-16T10:00:00.000Z");
    expect(rangeStart("all", now)).toBeNull();
  });
});

describe("cursor", () => {
  it("keeps the microseconds", () => {
    expect(afterCursor("ts", { time: TIME, id: id(1) })).toBe(
      `ts.lt."${TIME}",and(ts.eq."${TIME}",id.lt.${id(1)})`,
    );
  });

  it("rejects anything that could change the filter expression", () => {
    expect(() => afterCursor("ts", { time: `${TIME}",id.not.is.null`, id: id(1) })).toThrow();
    expect(() => afterCursor("ts", { time: TIME, id: `${id(1)}),or(id.not.is.null` })).toThrow();
  });
});

describe("toPage", () => {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ id: id(i), ts: TIME }));
  const page = (count: number) => toPage(rows(count), (r) => r.ts, (r) => [...r]);

  it("has a next page only when there is an extra row", () => {
    expect(page(0)).toEqual({ rows: [], next: null });
    expect(page(PAGE_SIZE).next).toBeNull();
    const more = page(PAGE_SIZE + 1);
    expect(more.rows).toHaveLength(PAGE_SIZE);
    expect(more.next).toEqual({ time: TIME, id: id(PAGE_SIZE - 1) });
  });

  it("goes on after rows that were dropped as malformed", () => {
    const { rows: kept, next } = toPage(rows(PAGE_SIZE + 1), (r) => r.ts, () => []);
    expect(kept).toEqual([]);
    expect(next?.id).toBe(id(PAGE_SIZE - 1));
  });
});
