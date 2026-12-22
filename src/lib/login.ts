import { z } from "zod";

export const emailSchema = z.email().max(254);

/** PKCE authorization code from the magic link callback. */
export const loginCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

/** What the UI shows. Not an authorization decision: RLS decides what each user can read. */
export type SessionInfo = { mode: "demo" } | { mode: "private"; email: string };

export function toSessionInfo(
  user: { is_anonymous?: boolean; email?: string } | null | undefined,
): SessionInfo {
  if (!user || user.is_anonymous || !user.email) return { mode: "demo" };
  return { mode: "private", email: user.email };
}
