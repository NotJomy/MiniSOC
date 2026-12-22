// Runs the real CLI (scripts/agent-token.mts) against Supabase, then uses the issued token
// on the real ingest handler. Skipped unless the service-role key is available.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/ingest/route";
import { hashToken } from "@/lib/agent-token";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const enabled = Boolean(url && anonKey && serviceKey);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

const NODE_ARGS = [
  "--experimental-strip-types",
  "--disable-warning=ExperimentalWarning",
  "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
  "scripts/agent-token.mts",
];
const cli = (...args: string[]) => execFileSync("node", [...NODE_ARGS, ...args], { encoding: "utf8" });

function ingest(token: string, eventId: string = randomUUID()) {
  return POST(
    new Request("https://soc.test/api/ingest", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "x-minisoc-timestamp": String(Math.floor(Date.now() / 1000)),
      },
      body: JSON.stringify({
        event_id: eventId,
        ts: new Date().toISOString(),
        source: "system",
        category: "cli",
        severity: "info",
        action: "cli_test",
        outcome: "success",
      }),
    }),
  );
}

describe.skipIf(!enabled)("agent-token CLI (real Supabase)", () => {
  let service: SupabaseClient;
  let ownerId: string;

  beforeAll(async () => {
    service = createClient(url!, serviceKey!, opts);
    const { data, error } = await createClient(url!, anonKey!, opts).auth.signInAnonymously();
    if (error || !data.user) throw new Error("anonymous sign-in failed");
    ownerId = data.user.id;
  }, 30_000);

  afterAll(async () => {
    await service.auth.admin.deleteUser(ownerId);
  }, 30_000);

  it("creates a usable token, stores only its hash, audits, lists and revokes", async () => {
    const out = cli("create", "--owner", ownerId, "--name", "cli-test");
    const id = /Agent created: ([0-9a-f-]{36})/.exec(out)?.[1];
    const token = /Token \(shown ONCE[^)]*\): (msoc_\S+)/.exec(out)?.[1];
    expect(id).toBeDefined();
    expect(token).toBeDefined();

    const row = await service.from("agents").select("token_hash, token_prefix, owner_id").eq("id", id!).single();
    expect(row.data!.token_hash).toBe(hashToken(token!));
    expect(row.data!.token_hash).not.toContain(token!);
    expect(row.data!.owner_id).toBe(ownerId);
    expect(token!.startsWith(row.data!.token_prefix)).toBe(true);

    expect((await ingest(token!)).status).toBe(200);
    expect(cli("list", "--owner", ownerId)).toContain("cli-test");

    expect(cli("revoke", id!)).toContain("Agent revoked");
    expect((await ingest(token!)).status).toBe(401);

    const log = await service.from("audit_log").select("action").eq("agent_id", id!).order("id");
    expect(log.data!.map((r) => r.action)).toEqual(["agent.create", "agent.revoke"]);
    // The token itself must never be written to the audit log.
    const detail = await service.from("audit_log").select("detail").eq("agent_id", id!);
    expect(JSON.stringify(detail.data)).not.toContain(token!);
  }, 60_000);

  it("rotates: old token rejected, same agent id, re-sent events still deduplicate", async () => {
    const tokenOf = (out: string) => /Token \(shown ONCE[^)]*\): (msoc_\S+)/.exec(out)![1];
    const created = cli("create", "--owner", ownerId, "--name", "cli-rotate");
    const id = /Agent created: ([0-9a-f-]{36})/.exec(created)![1];
    const oldToken = tokenOf(created);
    const eventId = randomUUID();
    expect(await (await ingest(oldToken, eventId)).json()).toEqual({ accepted: 1, duplicates: 0 });

    const newToken = tokenOf(cli("rotate", id));
    expect(newToken).not.toBe(oldToken);
    expect((await ingest(oldToken)).status).toBe(401);
    expect(await (await ingest(newToken, eventId)).json()).toEqual({ accepted: 0, duplicates: 1 });

    const row = await service.from("agents").select("token_hash, token_prefix").eq("id", id).single();
    expect(row.data!.token_hash).toBe(hashToken(newToken));
    expect(newToken.startsWith(row.data!.token_prefix)).toBe(true);
    const log = await service.from("audit_log").select("action, detail").eq("agent_id", id).order("id");
    expect(log.data!.map((r) => r.action)).toEqual(["agent.create", "agent.rotate"]);
    expect(JSON.stringify(log.data)).not.toContain(newToken);

    // Rotation must not reactivate a revoked agent.
    cli("revoke", id);
    expect(spawnSync("node", [...NODE_ARGS, "rotate", id], { encoding: "utf8" }).status).toBe(1);
    expect((await ingest(newToken)).status).toBe(401);
  }, 60_000);

  it("fails cleanly on bad input and on a second revoke", () => {
    const run = (...args: string[]) => spawnSync("node", [...NODE_ARGS, ...args], { encoding: "utf8" });
    expect(run("create", "--owner", "nope", "--name", "x").status).toBe(1);
    expect(run("create", "--owner", randomUUID(), "--name", "x").status).toBe(1); // unknown user
    expect(run("revoke", randomUUID()).status).toBe(1); // unknown agent
    expect(run("rotate", randomUUID()).status).toBe(1);
    expect(run("rotate").status).toBe(1);
    expect(run("bogus").status).toBe(1);
    // A flag must not be swallowed as the value of the previous flag.
    expect(run("create", "--name", "--owner", randomUUID()).status).toBe(1);
  }, 60_000);
});
