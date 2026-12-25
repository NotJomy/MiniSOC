import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatDuration, formatTime, plural } from "@/lib/time";

describe("times", () => {
  it("writes them one way, whatever the language of the browser", () => {
    const local = new Date(2026, 11, 4, 0, 5, 9).toISOString();
    expect(formatTime(local)).toBe("00:05:09");
    expect(formatDateTime(local)).toBe("4 Dec 00:05:09");
    expect(formatDate(local)).toBe("4 Dec 2026");
  });

  it("rounds durations to a readable unit", () => {
    expect([0, 1000, 15_000, 119_000, 120_000, 7_200_000].map(formatDuration)).toEqual([
      "1 second", "1 second", "15 seconds", "119 seconds", "2 minutes", "2 hours",
    ]);
  });

  it("counts", () => {
    expect([0, 1, 1234].map((n) => plural(n, "alert"))).toEqual(["0 alerts", "1 alert", "1,234 alerts"]);
  });
});
