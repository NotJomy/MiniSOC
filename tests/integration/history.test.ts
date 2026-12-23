// Integration tests for the history queries against the real Supabase project.
// Skipped unless NEXT_PUBLIC_SUPABASE_* and SUPABASE_SERVICE_ROLE_KEY are set.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchEventPage } from "@/data/events";
import type { EventRow } from "@/lib/events";
import { eventFiltersSchema, PAGE_SIZE, type Cursor } from "@/lib/history";
import { deleteUsers, enabled, memberUser, serviceClient, type TestUser } from "./users";

const now = Date.now();
const second = new Date(now - 600_000).toISOString().slice(0, 19); // 10 minutes ago
const micro = (n: number) => `${second}.${String(n).padStart(6, "0")}Z`;

const ev = (ts: string, overrides: Record<string, unknown> = {}) => ({
  event_id: randomUUID(),
  ts,
  source: "system",
  category: "process",
  severity: "info",
  action: "started",
  outcome: "success",
  message: "history",
  ...overrides,
});

describe.skipIf(!enabled)("event history (real Supabase)", () => {
  let a: TestUser;
  let b: TestUser;
  let agentId: string;

  async function ingest(events: object[]) {
    const { data, error } = await serviceClient().rpc("ingest_events", {
      p_agent_id: agentId,
      p_events: events,
    });
    if (error) throw new Error(error.message);
    expect(data).toBe(events.length);
  }

  async function walk(user: TestUser, filters: object, afterPage?: () => Promise<void>) {
    const parsed = eventFiltersSchema.parse(filters);
    const pages: EventRow[][] = [];
    let cursor: Cursor | null = null;
    do {
      const page = await fetchEventPage(user.c, parsed, cursor, now);
      pages.push(page.rows);
      cursor = page.next;
      if (pages.length === 1) await afterPage?.();
    } while (cursor && pages.length < 20);
    return pages;
  }

  beforeAll(async () => {
    a = await memberUser();
    b = await memberUser();
    const { data, error } = await serviceClient()
      .from("agents")
      .insert({
        owner_id: a.id,
        name: "history-test",
        token_hash: randomBytes(32).toString("hex"),
        token_prefix: "msoc_test",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    agentId = data.id;

    // 70 events at the same instant, so a page ends among them, and 60 that differ by 1 µs.
    await ingest(Array.from({ length: 70 }, () => ev(micro(500_000))));
    await ingest(Array.from({ length: 60 }, (_, i) => ev(micro(400_000 + i))));
    await ingest([
      ev(new Date(now - 2 * 3_600_000).toISOString(), { severity: "critical", outcome: "deny" }),
      ev(new Date(now - 2 * 86_400_000).toISOString(), { source: "web", src_ip: "2001:db8::1" }),
    ]);
  }, 60_000);

  afterAll(() => deleteUsers(a?.id, b?.id), 30_000);

  it("returns every row exactly once, in order, while new events arrive", async () => {
    const pages = await walk(a, { range: "1h" }, () =>
      ingest(Array.from({ length: 5 }, () => ev(new Date(now - 1000).toISOString()))),
    );
    expect(pages.map((page) => page.length)).toEqual([PAGE_SIZE, PAGE_SIZE, 30]);
    const rows = pages.flat();
    expect(new Set(rows.map((row) => row.id)).size).toBe(130);

    const all = await a.c.from("events").select("id").gte("ts", micro(0)).lte("ts", micro(999_999));
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set(all.data!.map((row) => row.id)));
    const keys = rows.map((row) => `${row.ts} ${row.id}`);
    expect(keys).toEqual([...keys].sort().reverse());
  });

  it("applies each filter", async () => {
    const count = async (filters: object) => (await walk(a, filters)).flat().length;
    expect(await count({ range: "24h", severity: "critical" })).toBe(1);
    expect(await count({ range: "1h", severity: "critical" })).toBe(0);
    expect(await count({ range: "24h", outcome: "deny" })).toBe(1);
    expect(await count({ range: "24h", source: "web" })).toBe(0);
    expect(await count({ range: "7d", source: "web" })).toBe(1);
    expect(await count({ range: "all", ip: "2001:0db8:0::1" })).toBe(1);
    expect(await count({ range: "all", ip: "2001:db8::2" })).toBe(0);
  });

  it("shows nothing of A to B, even with a cursor of A", async () => {
    expect(await walk(b, { range: "all" })).toEqual([[]]);
    const { next } = await fetchEventPage(a.c, { range: "all" }, null, now);
    expect(next).not.toBeNull();
    expect((await fetchEventPage(b.c, { range: "all" }, next, now)).rows).toEqual([]);
  });
});
