import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlertsTable } from "@/components/alerts-table";
import { parseAlertRows, type AlertRow } from "@/lib/alerts";

const row: AlertRow = {
  id: "00000000-0000-4000-8000-000000000001",
  created_at: "2026-01-01T00:00:10Z",
  rule_id: "brute_force",
  severity: "high",
  subject: "203.0.113.7",
  event_count: 5,
  first_seen: "2026-01-01T00:00:00Z",
  last_seen: "2026-01-01T00:00:04Z",
  user_name: "admin",
  acknowledged_at: null,
};

describe("parseAlertRows", () => {
  it("keeps valid rows and drops malformed ones", () => {
    const rows = [row, { ...row, rule_id: "unknown" }, { ...row, event_count: 0 }, null];
    expect(parseAlertRows(rows)).toEqual([row]);
  });
});

describe("AlertsTable", () => {
  it("renders hostile event data as inert text", () => {
    const probe = '<img src=x onerror="alert(1)">';
    const html = renderToStaticMarkup(
      <AlertsTable alerts={[{ ...row, user_name: probe }]} onChange={() => {}} />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("Brute-force login");
  });

  it("offers the action that fits the status", () => {
    const render = (acknowledged_at: string | null) =>
      renderToStaticMarkup(<AlertsTable alerts={[{ ...row, acknowledged_at }]} onChange={() => {}} />);
    expect(render(null)).toMatch(/>Open<.*>Acknowledge</);
    expect(render("2026-01-01T00:01:00Z")).toMatch(/>Acknowledged<.*>Reopen</);
  });
});
