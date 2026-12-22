import { createBrowserClient } from "@supabase/ssr";
import {
  isAuthApiError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

let client: SupabaseClient | undefined;
let pendingSession: Promise<string> | undefined;

export function getBrowserClient(): SupabaseClient {
  const env = getPublicEnv();
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

async function getOrCreateUserId(): Promise<string> {
  const supabase = getBrowserClient();
  const existing = await supabase.auth.getSession();
  if (existing.data.session) return existing.data.session.user.id;
  // A refresh that failed for lack of network keeps the real session in storage: signing in
  // anonymously now would overwrite it. Only a rejected or missing session may be replaced.
  const { error: failure } = existing;
  if (failure && !isAuthApiError(failure) && !isAuthSessionMissingError(failure)) {
    throw new Error("Could not read the session");
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) throw new Error("Could not start a demo session");
  return data.user.id;
}

/**
 * Returns the current user id, creating an anonymous demo session if there is none.
 * Concurrent calls share one promise, and a Web Lock serializes tabs, so only one user
 * is created. Nothing is cached afterwards: the session may disappear.
 */
export function ensureSession(): Promise<string> {
  pendingSession ??= (async () => {
    if (!navigator.locks) return getOrCreateUserId();
    return await navigator.locks.request("minisoc-session", getOrCreateUserId);
  })().finally(() => {
    pendingSession = undefined;
  });
  return pendingSession;
}

/**
 * Calls back with the user id whenever a session is established or replaced, and with null on
 * sign-out, also from another tab. Other events without a session are transient failures.
 */
export function onUserChange(callback: (userId: string | null) => void): () => void {
  const { data } = getBrowserClient().auth.onAuthStateChange((event, session) => {
    if (session) callback(session.user.id);
    else if (event === "SIGNED_OUT") callback(null);
  });
  return () => data.subscription.unsubscribe();
}
