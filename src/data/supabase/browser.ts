import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

let client: SupabaseClient | undefined;
let pendingSession: Promise<string> | undefined;

export function getBrowserClient(): SupabaseClient {
  const env = getPublicEnv();
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

/**
 * Returns the current user id, creating an anonymous demo session on first visit.
 * The shared promise avoids creating two users when React runs effects twice.
 */
export function ensureSession(): Promise<string> {
  pendingSession ??= (async () => {
    const supabase = getBrowserClient();
    const existing = await supabase.auth.getSession();
    if (existing.data.session) return existing.data.session.user.id;

    const { data, error } = await supabase.auth.signInAnonymously();
    if (error || !data.user) throw new Error("Could not start a demo session");
    return data.user.id;
  })().catch((error: unknown) => {
    pendingSession = undefined;
    throw error;
  });
  return pendingSession;
}
