import { getCaptchaToken } from "@/data/captcha";
import { getBrowserClient } from "@/data/supabase/browser";
import { toSessionInfo, type SessionInfo } from "@/lib/login";

export type MagicLinkResult = "sent" | "rate_limited" | "failed";

/**
 * Answered like a sent link, so the form does not reveal who has access: unknown accounts, and
 * the cooldown between emails, which only existing accounts can hit.
 */
const NOT_REVEALED = new Set([
  "otp_disabled",
  "signup_disabled",
  "user_not_found",
  "over_email_send_rate_limit",
]);

/** Emails a sign-in link. Never creates an account: owners are added in the Supabase dashboard. */
export async function requestMagicLink(email: string, redirectTo: string): Promise<MagicLinkResult> {
  const captchaToken = await getCaptchaToken();
  const { error } = await getBrowserClient().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo, captchaToken },
  });
  if (!error || NOT_REVEALED.has(error.code ?? "")) return "sent";
  return error.status === 429 ? "rate_limited" : "failed";
}

/**
 * Ends the session in this browser only. The local session is removed even when the server cannot
 * be reached, so there is no failure to report: callers must always leave the private view.
 */
export async function signOut(): Promise<void> {
  try {
    const { error } = await getBrowserClient().auth.signOut({ scope: "local" });
    if (error) console.warn("sign-out not confirmed by the server:", error.message);
  } catch (error) {
    console.warn("sign-out failed:", error instanceof Error ? error.message : "unknown error");
  }
}

/** Calls back with the current session and on every change. */
export function watchSession(callback: (session: SessionInfo) => void): () => void {
  const { data } = getBrowserClient().auth.onAuthStateChange((_event, session) =>
    callback(toSessionInfo(session?.user)),
  );
  return () => data.subscription.unsubscribe();
}
