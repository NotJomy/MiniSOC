// Route handler → server → real Supabase, with an in-memory cookie jar.
import { createServerClient } from "@supabase/ssr";
import { afterAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/demo/simulate/route";
import { deleteUsers, enabled } from "./users";

const jar = new Map<string, string>();
const store = {
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string) => void jar.set(name, value),
};
vi.mock("next/headers", () => ({ cookies: async () => store }));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const call = () =>
  POST(
    new Request("https://soc.test/api/demo/simulate", {
      method: "POST",
      headers: { host: "soc.test", origin: "https://soc.test" },
      body: JSON.stringify({ scenario: "port_scan", count: 5 }),
    }),
  );

describe.skipIf(!enabled)("simulate endpoint (real Supabase)", () => {
  let userId: string | undefined;
  afterAll(() => deleteUsers(userId), 30_000);

  it("requires a session, then stores events for that user", async () => {
    expect((await call()).status).toBe(401);

    const client = createServerClient(url!, key!, {
      cookies: { getAll: store.getAll, setAll: (all) => all.forEach((c) => store.set(c.name, c.value)) },
    });
    const { data, error } = await client.auth.signInAnonymously();
    userId = data.user?.id;
    expect(error).toBeNull();

    expect((await call()).status).toBe(200);
    const stored = await client.from("events").select("id");
    expect(stored.data).toHaveLength(5);

    // Exhaust the per-minute quota (up to two windows, in case the minute rolls over).
    let status = 200;
    for (let i = 0; i < 22 && status === 200; i++) status = (await call()).status;
    expect(status).toBe(429);
  }, 30_000);
});
