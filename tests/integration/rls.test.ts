// Integration tests against the real Supabase project (public URL + anon key only).
// Skipped automatically when NEXT_PUBLIC_SUPABASE_* are not set.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const enabled = Boolean(url && key);

function client(): SupabaseClient {
  return createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function anonymousUser() {
  const c = client();
  const { data, error } = await c.auth.signInAnonymously();
  if (error || !data.user) throw new Error(`anonymous sign-in failed: ${error?.message}`);
  return { c, id: data.user.id };
}

function ev(overrides: Record<string, unknown> = {}) {
  return {
    source: "auth",
    category: "login",
    severity: "low",
    action: "login_attempt",
    outcome: "failure",
    src_ip: "203.0.113.7",
    user_name: "alice",
    host: "web-01",
    message: "Failed login for alice",
    ...overrides,
  };
}

describe.skipIf(!enabled)("events RLS + insert_demo_events (real Supabase)", () => {
  let a: Awaited<ReturnType<typeof anonymousUser>>;
  let b: Awaited<ReturnType<typeof anonymousUser>>;

  beforeAll(async () => {
    a = await anonymousUser();
    b = await anonymousUser();
  }, 30_000);

  it("rejects the RPC without a session (anon key only)", async () => {
    const { error } = await client().rpc("insert_demo_events", { p_events: [ev()] });
    expect(error).not.toBeNull();
  });

  it("lets A insert via RPC, A sees own rows, B sees none", async () => {
    const { data, error } = await a.c.rpc("insert_demo_events", { p_events: [ev(), ev(), ev()] });
    expect(error).toBeNull();
    expect(data).toBe(3);

    const mine = await a.c.from("events").select("id, owner_id, is_demo");
    expect(mine.error).toBeNull();
    expect(mine.data).toHaveLength(3);
    expect(mine.data!.every((r) => r.owner_id === a.id && r.is_demo)).toBe(true);

    const theirs = await b.c.from("events").select("id");
    expect(theirs.error).toBeNull();
    expect(theirs.data).toHaveLength(0);
  });

  it("denies direct INSERT / UPDATE / DELETE on events", async () => {
    const ins = await a.c.from("events").insert({ owner_id: a.id, ...ev() });
    expect(ins.error).not.toBeNull();
    const upd = await a.c.from("events").update({ severity: "critical" }).eq("owner_id", a.id);
    expect(upd.error).not.toBeNull();
    const del = await a.c.from("events").delete().eq("owner_id", a.id);
    expect(del.error).not.toBeNull();
    const still = await a.c.from("events").select("id");
    expect(still.data).toHaveLength(3);
  });

  it("cannot read the quota table", async () => {
    const r = await a.c.from("demo_quota").select("*");
    expect(r.error !== null || r.data?.length === 0).toBe(true);
  });

  it("rejects bad batches and invalid values", async () => {
    const tooMany = await a.c.rpc("insert_demo_events", { p_events: Array.from({ length: 21 }, () => ev()) });
    expect(tooMany.error).not.toBeNull();
    const empty = await a.c.rpc("insert_demo_events", { p_events: [] });
    expect(empty.error).not.toBeNull();
    const notArray = await a.c.rpc("insert_demo_events", { p_events: ev() });
    expect(notArray.error).not.toBeNull();
    const badSeverity = await a.c.rpc("insert_demo_events", { p_events: [ev({ severity: "apocalyptic" })] });
    expect(badSeverity.error).not.toBeNull();
    const longMessage = await a.c.rpc("insert_demo_events", { p_events: [ev({ message: "x".repeat(1025) })] });
    expect(longMessage.error).not.toBeNull();
    for (const overrides of [{ message: "x".repeat(257) }, { ts: "infinity" }]) {
      const r = await a.c.rpc("insert_demo_events", { p_events: [ev(overrides)] });
      expect(r.error).not.toBeNull();
    }
  });

  it("ignores a spoofed owner_id inside the payload", async () => {
    const { error } = await a.c.rpc("insert_demo_events", { p_events: [ev({ owner_id: b.id })] });
    expect(error).toBeNull();
    const theirs = await b.c.from("events").select("id");
    expect(theirs.data).toHaveLength(0);
  });

  it("rate limits (10 calls/min), caps rows at 200 and rolls over", async () => {
    const msToNextMinute = () => 60_000 - (Date.now() % 60_000);
    const nextWindow = () => new Promise((r) => setTimeout(r, msToNextMinute() + 2_000));
    // The limit is a fixed one-minute window: do not let the calls straddle two of them.
    if (msToNextMinute() < 20_000) await nextWindow();

    const c = await anonymousUser();
    const batch = Array.from({ length: 20 }, () => ev());
    for (let i = 0; i < 10; i++) {
      const r = await c.c.rpc("insert_demo_events", { p_events: batch });
      expect(r.error).toBeNull();
    }
    const limited = await c.c.rpc("insert_demo_events", { p_events: batch });
    expect(limited.error).not.toBeNull();

    const count = await c.c.from("events").select("id", { count: "exact", head: true });
    expect(count.count).toBe(200);

    await nextWindow();
    const again = await c.c.rpc("insert_demo_events", { p_events: batch });
    expect(again.error).toBeNull();
    const after = await c.c.from("events").select("id", { count: "exact", head: true });
    expect(after.count).toBe(200);
  }, 120_000);
});
