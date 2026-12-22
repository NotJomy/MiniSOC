import { reply, replyError } from "@/app/api/agent-reply";
import { handleHeartbeat } from "@/server/agents/heartbeat";

/** Bearer auth, no cookies: no CSRF/Origin check needed. The body is never read. */
export async function POST(request: Request) {
  const outcome = await handleHeartbeat({
    authorization: request.headers.get("authorization"),
    timestampHeader: request.headers.get("x-minisoc-timestamp"),
  });
  return outcome.kind === "ok" ? reply(200, { ok: true }) : replyError(outcome.kind);
}
