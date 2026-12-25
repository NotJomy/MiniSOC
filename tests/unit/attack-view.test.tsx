import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { rangeOf } from "@/components/alerts-table";
import { AttackView } from "@/components/attack-view";
import type { AlertRow } from "@/lib/alerts";
import { groupAttacks, type AttackEvent } from "@/lib/attack";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const at = (second: number) => new Date(NOW - 60_000 + second * 1000).toISOString();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const alert = (n: number, rest: Partial<AlertRow>): AlertRow => ({
  id: id(n), created_at: at(16), rule_id: "brute_force", severity: "high", subject: "203.0.113.200",
  event_count: 6, first_seen: at(9), last_seen: at(14), user_name: "admin", acknowledged_at: null, ...rest,
});
const scan = alert(1, {
  rule_id: "port_scan", severity: "medium", event_count: 9, first_seen: at(0), last_seen: at(8), user_name: null,
});
const brute = alert(2, {});
const access = alert(3, { rule_id: "login_after_brute_force", severity: "critical", last_seen: at(15) });

const failures = (user_name = "admin"): AttackEvent[] =>
  [9, 10, 11, 12, 13, 14].map((s) => ({
    id: id(100 + s), ts: at(s), category: "login", outcome: "failure", user_name, port: null,
  }));

function render(alerts: AlertRow[], events: AttackEvent[] = [], rest: { truncated?: boolean; now?: number } = {}) {
  const [attack] = groupAttacks(alerts);
  return renderToStaticMarkup(
    <AttackView
      attack={{ ...attack, events, truncated: rest.truncated ?? false }}
      now={rest.now ?? NOW}
      fresh={false}
      onAlertChange={() => {}}
    />,
  );
}
/** What is read on screen. */
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1");

describe("AttackView", () => {
  it("tells a full attack, the worst alert first", () => {
    const page = text(render([scan, brute, access], failures()));
    expect(page).toContain("203.0.113.200 got in as admin");
    expect(page).toContain("Over 15 seconds, it scanned 9 ports, failed 6 logins and signed in. 3 alerts still open.");
    expect(page).toMatch(/critical Login after brute force.*high Brute-force login.*medium Port scan/);
  });

  it("does not claim an intrusion it cannot support", () => {
    for (const events of [[], failures("root")]) {
      const page = text(render([{ ...access, user_name: "bob" }], events));
      expect(page).toContain("203.0.113.200 signed in as bob after failed logins");
      expect(page).toContain("We could not confirm");
      expect(page).not.toContain("got in");
    }
  });

  it("names what happened without an access", () => {
    expect(text(render([brute], failures()))).toContain("203.0.113.200 tried to get in Over 5 seconds, it failed 6 logins. 1 alert still open.");
    expect(text(render([scan]))).toContain("203.0.113.200 scanned 9 ports");
  });

  it("says when it is not from today, incomplete, deleted or acknowledged", () => {
    expect(text(render([scan], [], { now: NOW + 3 * 86_400_000 }))).toContain("On 10 Jan, over");
    expect(text(render([brute], failures(), { truncated: true }))).toContain("failed at least 6 logins");
    expect(text(render([scan]))).toContain("already deleted");
    const cut = text(render([scan, brute], failures(), { truncated: true })); // no probe among the events read
    expect(cut).toContain("Too many events to draw this step");
    expect(cut).not.toContain("already deleted");
    const done = { acknowledged_at: at(20) };
    expect(text(render([{ ...scan, ...done }]))).toContain("Its alert is acknowledged.");
    expect(text(render([{ ...scan, ...done }, { ...brute, ...done }]))).toContain("All its alerts are acknowledged.");
  });

  it("explains the cells of a large attack", () => {
    const many = Array.from({ length: 121 }, (_, i) => ({ ...failures()[0], id: id(200 + i), ts: at(9 + i) }));
    const page = text(render([brute], many));
    expect(page).toContain("Failed 121 logins");
    expect(page).toContain("Each cell counts 10 seconds. The rule needs 5 in 5 minutes");
  });

  it("renders hostile account names as inert text", () => {
    const user_name = '<img src=x onerror="alert(1)">';
    const html = render([{ ...access, user_name }], failures(user_name));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("shows five alerts of a long attack and links to the rest", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...brute, id: id(i + 10) }));
    const html = render(many);
    expect(html.match(/<tr/g)).toHaveLength(6); // heading and five rows
    expect(text(html)).toContain("See the other 3 alerts");
  });
});

describe("rangeOf", () => {
  it("chooses a history range that contains the alert", () => {
    const age = (hours: number) => rangeOf({ ...brute, created_at: new Date(NOW - hours * 3_600_000).toISOString() }, NOW);
    expect([age(1), age(23.5), age(166), age(167.5), age(1000)]).toEqual(["24h", "7d", "7d", "all", "all"]);
  });
});
