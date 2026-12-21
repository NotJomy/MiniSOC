// Realtime delivery and isolation over the real WebSocket (public URL + anon key only).
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { subscribeToAlerts } from "@/data/alerts";
import { subscribeToEvents } from "@/data/events";
import type { AlertRow } from "@/lib/alerts";
import type { EventRow } from "@/lib/events";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function anonymousUser() {
  const client = createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) throw new Error(`anonymous sign-in failed: ${error?.message}`);
  return { client, id: data.user.id };
}

async function listen(client: Awaited<ReturnType<typeof anonymousUser>>["client"], ownerId: string) {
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

describe.skipIf(!url || !key)("events over Realtime (real Supabase)", () => {
  it("delivers inserts to the owner only, even if another user asks for them", async () => {
    const a = await anonymousUser();
    const b = await anonymousUser();
    const own = await listen(a.client, a.id);
    // B deliberately filters on A's id: only RLS stands between B and A's rows.
    const spy = await listen(b.client, a.id);

    const { error } = await a.client.rpc("insert_demo_events", {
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
});

describe.skipIf(!url || !key)("alerts over Realtime (real Supabase)", () => {
  it("delivers a new alert to its owner only", async () => {
    const a = await anonymousUser();
    const b = await anonymousUser();
    const listenAlerts = async (client: typeof a.client) => {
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
    const own = await listenAlerts(a.client);
    const spy = await listenAlerts(b.client);

    const { error } = await a.client.rpc("insert_demo_events", {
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
