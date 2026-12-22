import { z } from "zod";

/** Agents beat every 30 s, so one or two lost heartbeats do not mark an agent as stale. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;
export const AGENTS_POLL_MS = 15_000;
export const MAX_AGENTS = 100;

export const agentRowSchema = z.object({
  id: z.uuid(),
  name: z.string().max(64),
  token_prefix: z.string().max(16),
  created_at: z.string(),
  last_seen_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
});
export type AgentRow = z.infer<typeof agentRowSchema>;

export const agentStatusSchema = z.enum(["online", "stale", "never_seen", "revoked"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const agentViewSchema = agentRowSchema.extend({
  status: agentStatusSchema,
  /** Seconds since the last heartbeat, by the server clock. */
  seen_seconds_ago: z.number().int().nonnegative().nullable(),
});
export type AgentView = z.infer<typeof agentViewSchema>;

export const agentsResponseSchema = z.object({ agents: z.array(agentViewSchema) });

/** Uses the server clock only: a wrong clock in the browser must not change the status. */
export function toAgentView(row: AgentRow, nowMs: number): AgentView {
  if (row.last_seen_at === null) {
    return { ...row, status: row.revoked_at ? "revoked" : "never_seen", seen_seconds_ago: null };
  }
  // Clamped: database and server clocks may differ slightly.
  const age = Math.max(0, nowMs - Date.parse(row.last_seen_at));
  const status = row.revoked_at ? "revoked" : age < ONLINE_WINDOW_MS ? "online" : "stale";
  return { ...row, status, seen_seconds_ago: Math.floor(age / 1000) };
}

export function formatAgo(seconds: number | null): string {
  if (seconds === null) return "never";
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} d ago`;
}
