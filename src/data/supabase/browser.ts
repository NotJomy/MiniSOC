import { createBrowserClient } from "@supabase/ssr";
import {
  isAuthApiError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { getCaptchaToken } from "@/data/captcha";
import { getPublicEnv } from "@/lib/env";

let client: SupabaseClient | undefined;
let pendingSession: Promise<string> | undefined;

export function getBrowserClient(): SupabaseClient {
  const env = getPublicEnv();
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

/** Undefined when a demo session may be started. */
async function currentUserId(): Promise<string | undefined> {
  const existing = await getBrowserClient().auth.getSession();
  if (existing.data.session) return existing.data.session.user.id;
  // A refresh that failed for lack of network keeps the real session in storage: signing in
  // anonymously now would overwrite it. Only a rejected or missing session may be replaced.
  const { error: failure } = existing;
  if (failure && !isAuthApiError(failure) && !isAuthSessionMissingError(failure)) {
    throw new Error("Could not read the session");
  }
  return undefined;
}

async function getOrCreateUserId(captchaToken: string | undefined): Promise<string> {
  // Again: solving the CAPTCHA takes time, and another tab may have signed in meanwhile.
  const existing = await currentUserId();
  if (existing) return existing;

  const { data, error } = await getBrowserClient().auth.signInAnonymously({
    options: { captchaToken },
  });
  if (error || !data.user) throw new Error("Could not start a demo session");
  return data.user.id;
}

/** Resolves to a token, or to the id of a user who signed in in another tab meanwhile. */
async function captchaOrUser(): Promise<{ token?: string; userId?: string }> {
  const controller = new AbortController();
  const stop = onUserChange((id) => id && controller.abort());
  try {
    return { token: await getCaptchaToken(controller.signal) };
  } catch (error) {
    // Failed or no longer needed: either way, a session that exists by now is good.
    const userId = await currentUserId();
    if (userId) return { userId };
    throw error;
  } finally {
    stop();
  }
}

/**
 * Returns the current user id, creating an anonymous demo session if there is none.
 * Concurrent calls share one promise, and a Web Lock serializes tabs, so only one user
 * is created. Nothing is cached afterwards: the session may disappear.
 */
export function ensureSession(): Promise<string> {
  pendingSession ??= (async () => {
    const existing = await currentUserId();
    if (existing) return existing;
    // Outside the lock: a hidden tab waiting for a click must not block the others.
    const { token, userId } = await captchaOrUser();
    if (userId) return userId;
    if (!navigator.locks) return getOrCreateUserId(token);
    return await navigator.locks.request("minisoc-session", () => getOrCreateUserId(token));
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
