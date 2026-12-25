// Test users. Supabase allows 30 anonymous sign-ins per hour and IP, shared with the demo in the
// browser: use anonymousUser() only where the demo itself is tested, memberUser() everywhere else.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** False when the Supabase variables are not set: integration tests are skipped. */
export const enabled = Boolean(url && anonKey && serviceKey);

const connect = (key: string) =>
  createClient(url!, key, { auth: { persistSession: false, autoRefreshToken: false } });

export const publicClient = (): SupabaseClient => connect(anonKey!);
export const serviceClient = (): SupabaseClient => connect(serviceKey!);

export type TestUser = { c: SupabaseClient; id: string };

/** Demo session. Costs one anonymous sign-in. */
export async function anonymousUser(): Promise<TestUser> {
  const c = publicClient();
  const { data, error } = await c.auth.signInAnonymously();
  if (error || !data.user) throw new Error(`anonymous sign-in failed: ${error?.message}`);
  return { c, id: data.user.id };
}

/** Account with a password. */
export async function createMember() {
  const email = `test-${randomUUID()}@example.com`; // reserved domain; no email is sent
  const password = randomBytes(24).toString("hex");
  const { data, error } = await serviceClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`could not create test user: ${error?.message}`);
  return { id: data.user.id, email, password };
}

/** Account that only has to exist, e.g. to own agents. No sign-in at all. */
export async function ownerId(): Promise<string> {
  return (await createMember()).id;
}

/** Signed-in, non-anonymous user, for reads under RLS. */
export async function memberUser(): Promise<TestUser> {
  const { id, email, password } = await createMember();
  const c = publicClient();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) {
    await deleteUsers(id);
    throw new Error(`test user sign-in failed: ${error.message}`);
  }
  return { c, id };
}

/** Cascades to agents, events, alerts and audit_log. Accepts users whose setup failed. */
export async function deleteUsers(...ids: (string | undefined)[]): Promise<void> {
  const service = serviceClient();
  for (const id of ids) {
    if (!id) continue;
    const { error } = await service.auth.admin.deleteUser(id);
    if (error) throw new Error(`could not delete test user: ${error.message}`);
  }
}
