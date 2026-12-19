import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EventsTable } from "@/components/events-table";

describe("EventsTable", () => {
  it("renders hostile event data as inert text", () => {
    const probe = '<img src=x onerror="alert(1)">';
    const html = renderToStaticMarkup(
      <EventsTable
        events={[
          {
            id: "1", ts: "2026-01-01T00:00:00Z", source: "web", severity: "medium",
            action: probe, outcome: "deny", src_ip: null, user_name: probe, host: null, message: probe,
          },
        ]}
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
