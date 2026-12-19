import { describe, expect, it } from "vitest";
import { mergeEvents, type EventRow } from "@/lib/events";

const row = (id: string, second: number): EventRow => ({
  id,
  ts: `2026-01-01T00:00:${String(second).padStart(2, "0")}+00:00`,
  source: "auth",
  severity: "low",
  action: "login_attempt",
  outcome: "failure",
  src_ip: null,
  user_name: null,
  host: null,
  message: null,
});

describe("mergeEvents", () => {
  it("orders newest first", () => {
    expect(mergeEvents([row("a", 1)], [row("b", 3), row("c", 2)]).map((e) => e.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("deduplicates rows seen by both backfill and the live stream", () => {
    expect(mergeEvents([row("a", 1)], [row("a", 1)])).toHaveLength(1);
  });

  it("caps the list, dropping the oldest", () => {
    expect(mergeEvents([row("a", 1)], [row("b", 2), row("c", 3)], 2).map((e) => e.id)).toEqual([
      "c",
      "b",
    ]);
  });
});
