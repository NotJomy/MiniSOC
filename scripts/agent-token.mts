// Local admin CLI for agent tokens. Runs with the service-role key (never deployed):
//   npm run agent-token -- create --owner <user-uuid> --name <agent-name>
//   npm run agent-token -- rotate <agent-id>
//   npm run agent-token -- revoke <agent-id>
//   npm run agent-token -- list [--owner <user-uuid>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { generateToken, hashToken, tokenPrefix } from "../src/lib/agent-token.ts";
import { parseServerEnv } from "../src/lib/server-env.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USAGE = `Usage:
  agent-token create --owner <user-uuid> --name <agent-name>
  agent-token rotate <agent-id>
  agent-token revoke <agent-id>
  agent-token list [--owner <user-uuid>]`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  const value = i >= 0 ? args[i + 1] : undefined;
  return value?.startsWith("--") ? undefined : value;
}

function connect(): SupabaseClient {
  let env;
  try {
    env = parseServerEnv({
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    });
  } catch (e) {
    return fail(`${(e as Error).message}\nRun through "npm run agent-token" so .env.local is loaded.`);
  }
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function audit(db: SupabaseClient, ownerId: string, agentId: string, action: string, detail: object) {
  const { error } = await db
    .from("audit_log")
    .insert({ owner_id: ownerId, agent_id: agentId, action, detail });
  if (error) fail(`Audit log write failed (${action}): ${error.message}`);
}

async function create(db: SupabaseClient, args: string[]) {
  const owner = flag(args, "owner");
  const name = flag(args, "name");
  if (!owner || !UUID.test(owner)) fail(`--owner must be a user UUID.\n${USAGE}`);
  if (!name || name.length > 64) fail(`--name is required (1-64 chars).\n${USAGE}`);

  const user = await db.auth.admin.getUserById(owner);
  if (user.error || !user.data.user) fail("Owner user not found.");

  const token = generateToken();
  const id = randomUUID();
  const { error } = await db.from("agents").insert({
    id,
    owner_id: owner,
    name,
    token_hash: hashToken(token),
    token_prefix: tokenPrefix(token),
  });
  if (error) fail(`Could not create agent: ${error.message}`);

  // Print first: the agent row exists already, so the token must not be lost if the audit write fails.
  console.log(`Agent created: ${id}`);
  console.log(`Token (shown ONCE, store it now): ${token}`);
  await audit(db, owner, id, "agent.create", { name, prefix: tokenPrefix(token) });
}

/** New token, same agent id: events re-sent after the change still deduplicate. */
async function rotate(db: SupabaseClient, args: string[]) {
  const id = args[0];
  if (!id || !UUID.test(id)) fail(`rotate needs an agent id.\n${USAGE}`);

  const token = generateToken();
  const { data, error } = await db
    .from("agents")
    .update({ token_hash: hashToken(token), token_prefix: tokenPrefix(token) })
    .eq("id", id)
    .is("revoked_at", null) // a revoked agent must not come back to life
    .select("owner_id, name")
    .maybeSingle();
  if (error) fail(`Could not rotate token: ${error.message}`);
  if (!data) fail("Agent not found or revoked.");

  // Print first, as in create: the old token no longer works.
  console.log(`Token rotated: ${id} (the previous token no longer works)`);
  console.log(`Token (shown ONCE, store it now): ${token}`);
  await audit(db, data.owner_id, id, "agent.rotate", { name: data.name, prefix: tokenPrefix(token) });
}

async function revoke(db: SupabaseClient, args: string[]) {
  const id = args[0];
  if (!id || !UUID.test(id)) fail(`revoke needs an agent id.\n${USAGE}`);

  const { data, error } = await db
    .from("agents")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("revoked_at", null)
    .select("owner_id, name")
    .maybeSingle();
  if (error) fail(`Could not revoke agent: ${error.message}`);
  if (!data) fail("Agent not found or already revoked.");

  await audit(db, data.owner_id, id, "agent.revoke", { name: data.name });
  console.log(`Agent revoked: ${id}`);
}

async function list(db: SupabaseClient, args: string[]) {
  const owner = flag(args, "owner");
  if (owner && !UUID.test(owner)) fail("--owner must be a user UUID.");

  let query = db
    .from("agents")
    .select("id, owner_id, name, token_prefix, created_at, revoked_at, last_seen_at")
    .order("created_at", { ascending: false });
  if (owner) query = query.eq("owner_id", owner);
  const { data, error } = await query;
  if (error) fail(`Could not list agents: ${error.message}`);
  if (!data.length) return console.log("No agents.");
  console.table(
    data.map((a) => ({
      id: a.id,
      owner: a.owner_id,
      name: a.name,
      prefix: a.token_prefix,
      status: a.revoked_at ? "revoked" : "active",
      last_seen: a.last_seen_at ?? "never",
    })),
  );
}

const [command, ...rest] = process.argv.slice(2);
const commands = { create, rotate, revoke, list } as const;
if (!command || !(command in commands)) fail(USAGE);
await commands[command as keyof typeof commands](connect(), rest);
