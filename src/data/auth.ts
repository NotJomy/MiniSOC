import { getBrowserClient } from "@/data/supabase/browser";
import { toSessionInfo, type SessionInfo } from "@/lib/login";

export type MagicLinkResult = "sent" | "rate_limited" | "failed";

/** Unknown accounts: answered like a sent link, so the form does not reveal who has access. */
const NO_SUCH_ACCOUNT = new Set(["otp_disabled", "signup_disabled", "user_not_found"]);

/** Emails a sign-in link. Never creates an account: owners are added in the Supabase dashboard. */
export async function requestMagicLink(email: string, redirectTo: string): Promise<MagicLinkResult> {
  const { error } = await getBrowserClient().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (!error || NO_SUCH_ACCOUNT.has(error.code ?? "")) return "sent";
  return error.status === 429 ? "rate_limited" : "failed";
}

/** Ends the session in this browser only. */
export async function signOut(): Promise<boolean> {
  const { error } = await getBrowserClient().auth.signOut({ scope: "local" });
  return !error;
}

/** Calls back with the current session and on every change. */
export function watchSession(callback: (session: SessionInfo) => void): () => void {
  const { data } = getBrowserClient().auth.onAuthStateChange((_event, session) =>
    callback(toSessionInfo(session?.user)),
  );
  return () => data.subscription.unsubscribe();
}
