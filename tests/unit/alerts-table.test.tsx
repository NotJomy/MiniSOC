import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlertsTable } from "@/components/alerts-table";
import { newestFirst, type AlertRow } from "@/lib/alerts";

const local = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();
const alert = (rest: Partial<AlertRow>): AlertRow => ({
  id: "00000000-0000-4000-8000-000000000001", created_at: local(5, 0, 1), rule_id: "brute_force", severity: "high",
  subject: "203.0.113.200", event_count: 6, first_seen: local(5, 0, 0), last_seen: local(5, 0, 1),
  user_name: "admin", acknowledged_at: null, ...rest,
});
const render = (row: AlertRow) =>
  renderToStaticMarkup(<AlertsTable alerts={[row]} onChange={() => {}} withDate />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("newestFirst", () => {
  it("puts the most severe first only among alerts of the same instant", () => {
    const at = "2026-12-24T10:00:00.123456+00:00";
    const rows = (
      [["medium", at], ["critical", at], ["high", at], ["low", "2026-12-24T10:00:00.123457+00:00"], ["critical", "2026-12-24T09:00:00+00:00"]] as const
    ).map(([severity, created_at]) => alert({ severity, created_at }));
    expect(newestFirst(rows).map((row) => row.severity)).toEqual(["low", "critical", "high", "medium", "critical"]);
  });
});

describe("AlertsTable", () => {
  it("writes the day of the activity only when it is not that of the alert", () => {
    expect(text(render(alert({})))).toContain("5 Dec 00:01:00");
    expect(text(render(alert({})))).toContain("as admin 00:00:00 to 00:01:00");
    expect(text(render(alert({ first_seen: local(4, 23, 58) })))).toContain("4 Dec 23:58:00 to 00:01:00");
  });

  it("names the agent that reached its quota", () => {
    const page = text(render(alert({ rule_id: "ingest_quota_reached", subject: "db-01 (1a2b3c4d)", user_name: null })));
    expect(page).toContain("db-01 (1a2b3c4d) This agent filled its daily storage");
  });

  it("renders hostile account names as inert text", () => {
    const html = render(alert({ user_name: "<img src=x onerror=alert(1)>" }));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
