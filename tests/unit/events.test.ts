import { describe, expect, it } from "vitest";
import { mergeEvents, parseEventRows, type EventRow, withoutStale } from "@/lib/events";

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

describe("parseEventRows", () => {
  it("skips a malformed row instead of failing the whole list", () => {
    const good = { ...row("x", 1), id: "3f0f8c3e-8f6a-4c2b-9d55-1f2a9a7b4c11" };
    expect(parseEventRows([good, { ...good, severity: "bogus" }])).toEqual([good]);
  });
});

describe("withoutStale", () => {
  it("drops only rows read before they were changed here", () => {
    const [a, b] = [{ id: "a" }, { id: "b" }];
    const changedAt = new Map([["a", 100]]);
    const read = (readAt: number) => withoutStale([{ row: a, readAt }, { row: b, readAt }], changedAt);
    expect(read(0)).toEqual([b]); // the inserted row, arriving late
    expect(read(99)).toEqual([b]); // a read in flight when it was changed
    expect(read(101)).toEqual([a, b]); // a newer read may bring changes from another tab
  });
});
