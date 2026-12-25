// Attacks on our own TEST project (docs/SECURITY.md, offensive testing policy). The attacker is a
// demo visitor, who anyone can become, or somebody with the public key alone. The victim is a
// private account with an agent, events, an alert and audit entries.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateToken, hashToken, tokenPrefix } from "@/lib/agent-token";
import { anonymousUser, deleteUsers, enabled, memberUser, publicClient, serviceClient, type TestUser } from "./users";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const TABLES = ["events", "alerts", "agents", "audit_log", "demo_quota", "rate_limits"] as const;

const failure = (overrides: Record<string, unknown> = {}) => ({
  event_id: randomUUID(),
  ts: new Date().toISOString(),
  source: "auth",
  category: "login",
  severity: "low",
  action: "login_attempt",
  outcome: "failure",
  src_ip: "203.0.113.50",
  user_name: "root",
  ...overrides,
});

describe.skipIf(!enabled)("offensive tests (own test project)", () => {
  let service: SupabaseClient;
  let attacker: TestUser;
  let victim: TestUser;
  let agentId: string;
  const ingest = (events: object[]) => service.rpc("ingest_events", { p_agent_id: agentId, p_events: events });

  beforeAll(async () => {
    service = serviceClient();
    [attacker, victim] = await Promise.all([anonymousUser(), memberUser()]);
    const token = generateToken();
    const agent = await service
      .from("agents")
      .insert({ owner_id: victim.id, name: "victim", token_hash: hashToken(token), token_prefix: tokenPrefix(token) })
      .select("id")
      .single();
    agentId = agent.data!.id;
    await service.from("audit_log").insert({ owner_id: victim.id, agent_id: agentId, action: "agent.create" });
    expect((await ingest(Array.from({ length: 5 }, () => failure()))).data).toBe(5);
    // The victim does have something to steal: otherwise "nothing found" would prove nothing.
    for (const table of ["events", "alerts", "audit_log"]) {
      expect((await victim.c.from(table).select("id")).data!.length).toBeGreaterThan(0);
    }
  }, 30_000);

  afterAll(() => deleteUsers(attacker?.id, victim?.id), 30_000);

  it("no table gives anything of the victim, nor accepts a write", async () => {
    for (const client of [attacker.c, publicClient()]) {
      for (const table of TABLES) {
        const read = await client.from(table).select("*", { count: "exact" });
        expect(read.data ?? [], `${table}: rows`).toEqual([]);
        expect(read.count ?? 0, `${table}: count`).toBe(0);

        const key = table === "rate_limits" ? "key" : "owner_id";
        const row = { [key]: table === "rate_limits" ? `ingest-day:${agentId}` : victim.id };
        for (const write of [
          client.from(table).insert(row),
          client.from(table).upsert(row),
          client.from(table).update(row).eq(key, row[key]),
          client.from(table).delete().eq(key, row[key]),
        ]) {
          expect((await write).error?.code, `${table}: write`).toBe("42501");
        }
      }
    }
    // Anyone may select this column (Realtime needs it), so here RLS is the only protection.
    for (const table of ["events", "alerts"]) {
      const ids = await publicClient().from(table).select("id", { count: "exact" });
      expect([ids.error, ids.data, ids.count], `${table}: ids without a session`).toEqual([null, [], 0]);
    }
  }, 60_000);

  it("neither joins, filters nor other schemas get around RLS", async () => {
    const c = attacker.c;
    expect((await c.from("events").select("id, agents(name)")).data ?? []).toEqual([]);
    expect((await c.from("agents").select("id, events(id, message)")).data ?? []).toEqual([]);
    expect((await c.from("events").select("id").or(`owner_id.eq.${victim.id},is_demo.eq.false`)).data).toEqual([]);
    for (const [schema, table] of [["auth", "users"], ["cron", "job"], ["vault", "secrets"]]) {
      expect((await c.schema(schema as "public").from(table).select("*")).error, schema).not.toBeNull();
    }
    for (const token of [await accessToken(c), anonKey]) {
      for (const collection of ["eventsCollection", "alertsCollection"]) {
        const graphql = await fetch(`${url}/graphql/v1`, {
          method: "POST",
          headers: { apikey: anonKey, authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ query: `{ ${collection} { edges { node { id } } } }` }),
        });
        expect(await graphql.text(), collection).not.toMatch(/"node":\s*\{/);
      }
    }
  });

  it("server-side functions are out of reach", async () => {
    const calls: [string, object][] = [
      ["ingest_events", { p_agent_id: agentId, p_events: [failure()] }],
      ["consume_rate_limit", { p_key: `ingest:${agentId}`, p_limit: 1, p_window_seconds: 60 }],
      ["detect_events", { p_ids: [randomUUID()] }],
      ["purge_demo_data", {}],
      ["purge_old_data", {}],
      ["purge_idle_visitors", {}],
    ];
    for (const client of [attacker.c, publicClient()]) {
      for (const [name, args] of calls) {
        expect((await client.rpc(name, args)).error?.code, name).toBe("42501");
      }
    }
    const { data } = await attacker.c.rpc("overview_stats", { p_range: "7d" });
    expect(JSON.stringify(data)).not.toContain("203.0.113.50");
  });

  it("forged and altered tokens are refused", async () => {
    const [header, payload, signature] = (await accessToken(attacker.c)).split(".");
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
    const asVictim = encode({ ...decode(payload), sub: victim.id, is_anonymous: false });
    const asServer = encode({ ...decode(payload), role: "service_role" });
    const none = encode({ alg: "none", typ: "JWT" });
    const hs256 = encode({ alg: "HS256", typ: "JWT" });
    // Signed with something public, in case the server confuses a public key with a secret.
    const signed = (body: string) =>
      `${hs256}.${body}.${createHmac("sha256", anonKey).update(`${hs256}.${body}`).digest("base64url")}`;

    for (const token of [
      `${header}.${asVictim}.${signature}`,
      `${header}.${asServer}.${signature}`,
      `${none}.${asVictim}.`,
      `${none}.${asServer}.`,
      signed(asVictim),
      signed(asServer),
    ]) {
      const response = await fetch(`${url}/rest/v1/events?select=id`, {
        headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(401);
    }
  });

  it("the profile a user can edit does not change what they are", async () => {
    const claims = { is_anonymous: false, role: "service_role", sub: victim.id };
    expect((await attacker.c.auth.updateUser({ data: claims })).error).toBeNull();
    expect((await attacker.c.auth.refreshSession()).error).toBeNull();
    expect((await attacker.c.from("events").select("id")).data).toEqual([]);

    // The other way round: a private account cannot pass for a demo visitor.
    expect((await victim.c.auth.updateUser({ data: { is_anonymous: true } })).error).toBeNull();
    expect((await victim.c.auth.refreshSession()).error).toBeNull();
    const demo = await victim.c.rpc("insert_demo_events", { p_events: [failure()] });
    expect(demo.error?.code).toBe("42501");
  });

  it("hostile text is stored as it is, never executed", async () => {
    const hostile = [
      `'); drop table public.events; --`,
      `<img src=x onerror="alert(1)"><script>alert(1)</script>`,
      `\${7*7} {{7*7}} %s %n ../../etc/passwd`,
      `\u202Egnp.exe\r\nSet-Cookie: a=b`,
    ];
    expect((await ingest(hostile.map((text) => failure({ message: text, user_name: text, src_ip: null })))).data).toBe(4);
    const { data } = await victim.c.from("events").select("message, user_name").is("src_ip", null);
    expect(data!.map((e) => e.message).sort()).toEqual([...hostile].sort());
    expect(data!.every((e) => e.message === e.user_name)).toBe(true);
  });

  it("nobody else hears the victim over the WebSocket, not even that something happened", async () => {
    const heard: unknown[] = [];
    const spy = async (client: SupabaseClient, table: string | undefined, schema = "public") => {
      await client.realtime.setAuth();
      await new Promise<void>((resolve) => {
        client
          .channel(`spy-${randomUUID()}`)
          .on("postgres_changes", { event: "*", schema, table }, (payload) => heard.push({ who: client === attacker.c ? "demo" : "public key", table, payload }))
          // Accepted or refused: either way the subscription has been processed.
          .on("system", {}, () => resolve())
          .subscribe((status) => status !== "SUBSCRIBED" && resolve());
      });
    };
    const outsider = publicClient(); // public key alone, no session
    for (const client of [attacker.c, outsider]) {
      await spy(client, undefined); // every table
      await spy(client, "agents");
      await spy(client, "users", "auth");
    }
    // Control: the victim does receive it, so the silence of the others means something.
    let own = 0;
    await victim.c.realtime.setAuth();
    await new Promise<void>((resolve) => {
      victim.c
        .channel(`own-${randomUUID()}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "events" }, () => own++)
        .on("system", {}, (m: { extension?: string; status?: string }) => {
          if (m.extension === "postgres_changes" && m.status === "ok") resolve();
        })
        .subscribe();
    });
    // Five failures from a new source: an alert is inserted too.
    expect((await ingest(Array.from({ length: 5 }, () => failure({ src_ip: "203.0.113.51" })))).data).toBe(5);
    await expect.poll(() => own, { timeout: 10_000 }).toBe(5);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(heard).toEqual([]);
    await Promise.all([attacker.c, outsider, victim.c].map((client) => client.removeAllChannels()));
  }, 60_000);

  it("parallel requests do not slip past the demo quota", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () => attacker.c.rpc("insert_demo_events", { p_events: [failure()] })),
    );
    const accepted = results.filter((r) => !r.error).length;
    expect(results.filter((r) => r.error).every((r) => r.error!.code === "54000")).toBe(true);
    // 10 per fixed window; twice that if the burst straddles two of them.
    expect(accepted).toBeGreaterThanOrEqual(10);
    expect(accepted).toBeLessThanOrEqual(20);
    expect((await attacker.c.from("events").select("id")).data).toHaveLength(accepted);
  }, 30_000);
});

async function accessToken(client: SupabaseClient): Promise<string> {
  return (await client.auth.getSession()).data.session!.access_token;
}
