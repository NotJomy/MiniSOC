// Route handler → server → real Supabase, with an in-memory cookie jar.
import { createServerClient } from "@supabase/ssr";
import { afterAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/demo/simulate/route";
import type { ScenarioId } from "@/lib/simulate";
import { deleteUsers, enabled, memberUser } from "./users";

const jar = new Map<string, string>();
const store = {
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string) => void jar.set(name, value),
};
vi.mock("next/headers", () => ({ cookies: async () => store }));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const call = (scenario: ScenarioId = "normal") =>
  POST(
    new Request("https://soc.test/api/demo/simulate", {
      method: "POST",
      headers: { host: "soc.test", origin: "https://soc.test" },
      body: JSON.stringify({ scenario }),
    }),
  );

describe.skipIf(!enabled)("simulate endpoint (real Supabase)", () => {
  let userId: string | undefined;
  let otherId: string | undefined;
  afterAll(() => deleteUsers(userId, otherId), 30_000);

  it("requires a session, then runs each scenario for that user only", async () => {
    expect((await call()).status).toBe(401);

    const client = createServerClient(url!, key!, {
      cookies: { getAll: store.getAll, setAll: (all) => all.forEach((c) => store.set(c.name, c.value)) },
    });
    const { data, error } = await client.auth.signInAnonymously();
    userId = data.user?.id;
    expect(error).toBeNull();

    const rules = async () => {
      const { data, error } = await client.from("alerts").select("rule_id").order("rule_id");
      expect(error).toBeNull();
      return data!.map((alert) => alert.rule_id);
    };
    // Twice: repeating it must not add up to an alert either.
    for (const quiet of ["normal", "distributed", "distributed"] as const) {
      expect((await call(quiet)).status).toBe(200);
    }
    expect(await rules()).toEqual([]);

    expect((await call("full_attack")).status).toBe(200);
    const raised = ["brute_force", "login_after_brute_force", "port_scan"];
    expect(await rules()).toEqual(raised);
    expect((await call("full_attack")).status).toBe(200);
    expect(await rules()).toEqual(raised); // silent for the same source

    const stored = await client.from("events").select("id");
    expect(stored.data).toHaveLength(8 + 2 * 12 + 2 * 20);

    const other = await memberUser();
    otherId = other.id;
    expect((await other.c.from("events").select("id")).data).toEqual([]);
    expect((await other.c.from("alerts").select("id")).data).toEqual([]);

    // Exhaust the per-minute quota (up to two windows, in case the minute rolls over).
    let status = 200;
    for (let i = 0; i < 22 && status === 200; i++) status = (await call()).status;
    expect(status).toBe(429);
  }, 30_000);
});
