import { describe, expect, it } from "vitest";
import {
  isEventTsAcceptable,
  isTimestampFresh,
  MAX_BATCH,
  parseIngestBody,
  toDbEvent,
} from "@/lib/ingest";

const NOW = Date.parse("2026-12-20T12:00:00Z");

function ev(overrides: Record<string, unknown> = {}) {
  return {
    event_id: crypto.randomUUID(),
    ts: "2026-12-20T11:59:00Z",
    source: "auth",
    category: "login",
    severity: "low",
    action: "login_attempt",
    outcome: "failure",
    src_ip: "203.0.113.7",
    user: "alice",
    host: "web-01",
    message: "Failed login",
    metadata: { attempts: 3 },
    ...overrides,
  };
}

describe("parseIngestBody", () => {
  it("accepts a single event and defaults metadata", () => {
    const noMeta: Record<string, unknown> = ev();
    delete noMeta.metadata;
    const out = parseIngestBody(noMeta, NOW);
    expect(out).toHaveLength(1);
    expect(out![0].metadata).toEqual({});
  });

  it("accepts a batch and ipv6", () => {
    const out = parseIngestBody({ events: [ev(), ev({ src_ip: "2001:db8::1" })] }, NOW);
    expect(out).toHaveLength(2);
  });

  it("accepts emoji and a literal backslash-u0000", () => {
    expect(parseIngestBody(ev({ message: "ok \u{1F600} \\u0000" }), NOW)).toHaveLength(1);
  });

  it("maps user to user_name for the database", () => {
    const [e] = parseIngestBody(ev(), NOW)!;
    const db = toDbEvent(e);
    expect(db.user_name).toBe("alice");
    expect(db).not.toHaveProperty("user");
  });

  it.each<[string, unknown]>([
    ["unknown field", ev({ agent_id: crypto.randomUUID() })],
    ["unknown field in batch", { events: [ev()], extra: 1 }],
    ["not an object", "hello"],
    ["null", null],
    ["array body", [ev()]],
    ["empty batch", { events: [] }],
    ["too many events", { events: Array.from({ length: MAX_BATCH + 1 }, () => ev()) }],
    ["bad uuid", ev({ event_id: "nope" })],
    ["NUL in message", ev({ message: "a\u0000b" })],
    ["NUL in user", ev({ user: "\u0000" })],
    ["NUL in metadata value", ev({ metadata: { k: "\u0000" } })],
    ["NUL in metadata key", ev({ metadata: { "k\u0000": 1 } })],
    ["unpaired surrogate", ev({ message: "\ud800" })],
    ["bad enum", ev({ severity: "urgent" })],
    ["bad ip", ev({ src_ip: "999.1.1.1" })],
    ["bad ts", ev({ ts: "yesterday" })],
    ["long category", ev({ category: "x".repeat(65) })],
    ["long message", ev({ message: "x".repeat(1025) })],
    ["empty action", ev({ action: "" })],
    ["nested metadata", ev({ metadata: { a: { b: 1 } } })],
    ["array metadata value", ev({ metadata: { a: [1] } })],
    ["too many metadata keys", ev({ metadata: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i])) })],
    ["huge metadata", ev({ metadata: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, "x".repeat(256)])) })],
    ["one bad event in batch", { events: [ev(), ev({ outcome: "maybe" })] }],
  ])("rejects %s", (_name, body) => {
    expect(parseIngestBody(body, NOW)).toBeNull();
  });

  it("rejects events too far in the future or too old", () => {
    expect(parseIngestBody(ev({ ts: "2026-12-20T12:10:00Z" }), NOW)).toBeNull();
    expect(parseIngestBody(ev({ ts: "2026-12-10T12:00:00Z" }), NOW)).toBeNull();
    expect(parseIngestBody({ events: [ev(), ev({ ts: "2026-12-10T12:00:00Z" })] }, NOW)).toBeNull();
  });
});

describe("isEventTsAcceptable", () => {
  it("allows skew into the future and up to 7 days back", () => {
    expect(isEventTsAcceptable("2026-12-20T12:04:00Z", NOW)).toBe(true);
    expect(isEventTsAcceptable("2026-12-13T12:00:01Z", NOW)).toBe(true);
    expect(isEventTsAcceptable("2026-12-13T11:59:00Z", NOW)).toBe(false);
  });
});

describe("isTimestampFresh", () => {
  const nowS = NOW / 1000;
  it("accepts values within ±5 minutes", () => {
    expect(isTimestampFresh(String(nowS), NOW)).toBe(true);
    expect(isTimestampFresh(String(nowS - 300), NOW)).toBe(true);
    expect(isTimestampFresh(String(nowS + 300), NOW)).toBe(true);
  });
  it("rejects stale, future and malformed values", () => {
    expect(isTimestampFresh(String(nowS - 301), NOW)).toBe(false);
    expect(isTimestampFresh(String(nowS + 301), NOW)).toBe(false);
    for (const bad of [null, "", "abc", "-5", "12.5", "1e9", "9".repeat(14)]) {
      expect(isTimestampFresh(bad, NOW)).toBe(false);
    }
  });
});
