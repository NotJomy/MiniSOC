// Realtime delivery and isolation over the real WebSocket (service role only to manage users).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { subscribeToAlerts } from "@/data/alerts";
import { subscribeToEvents } from "@/data/events";
import type { AlertRow } from "@/lib/alerts";
import type { EventRow } from "@/lib/events";
import { anonymousUser, deleteUsers, enabled, memberUser, type TestUser } from "./users";

async function listen(client: TestUser["c"], ownerId: string) {
  const received: EventRow[] = [];
  let ready!: () => void;
  const isReady = new Promise<void>((resolve) => (ready = resolve));
  const stop = await subscribeToEvents(client, ownerId, {
    onInsert: (e) => received.push(e),
    onReady: () => ready(),
    onStatus: () => {},
  });
  await isReady;
  return { received, stop };
}

describe.skipIf(!enabled)("Realtime (real Supabase)", () => {
  let a: TestUser;
  let b: TestUser;

  beforeAll(async () => {
    a = await anonymousUser();
    b = await memberUser();
  }, 30_000);

  afterAll(() => deleteUsers(a?.id, b?.id), 30_000);

  it("delivers inserts to the owner only, even if another user asks for them", async () => {
    const own = await listen(a.c, a.id);
    // B deliberately filters on A's id: only RLS stands between B and A's rows.
    const spy = await listen(b.c, a.id);

    const { error } = await a.c.rpc("insert_demo_events", {
      p_events: [
        { source: "auth", category: "login", severity: "low", action: "login_attempt", outcome: "failure" },
      ],
    });
    expect(error).toBeNull();

    await expect.poll(() => own.received.length, { timeout: 10_000 }).toBe(1);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(spy.received).toHaveLength(0);

    own.stop();
    spy.stop();
  }, 40_000);

  it("delivers a new alert to its owner only", async () => {
    const listenAlerts = async (client: typeof a.c) => {
      const received: AlertRow[] = [];
      let ready!: () => void;
      const isReady = new Promise<void>((resolve) => (ready = resolve));
      const stop = await subscribeToAlerts(client, a.id, {
        onInsert: (row) => received.push(row),
        onReady: () => ready(),
        onStatus: () => {},
      });
      await isReady;
      return { received, stop };
    };
    const own = await listenAlerts(a.c);
    const spy = await listenAlerts(b.c);

    const { error } = await a.c.rpc("insert_demo_events", {
      p_events: Array.from({ length: 12 }, () => ({
        source: "auth", category: "login", severity: "low", action: "login_attempt",
        outcome: "failure", src_ip: "203.0.113.7",
      })),
    });
    expect(error).toBeNull();

    await expect.poll(() => own.received.length, { timeout: 10_000 }).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(spy.received).toHaveLength(0);

    own.stop();
    spy.stop();
  }, 40_000);
});
