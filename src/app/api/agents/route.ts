import { reply, replyError } from "@/app/api/agent-reply";
import { listAgentsForCurrentUser } from "@/server/agents/list";

/** Read-only and cookie-authenticated: other origins cannot read the response (no CORS). */
export async function GET() {
  const result = await listAgentsForCurrentUser();
  return result.kind === "ok" ? reply(200, { agents: result.agents }) : replyError(result.kind);
}
