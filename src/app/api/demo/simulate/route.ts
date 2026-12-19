import { simulateRequestSchema } from "@/lib/simulate";
import { simulateForCurrentUser, type SimulateResult } from "@/server/demo/simulate";

const MAX_BODY_CHARS = 256;

const STATUS: Record<SimulateResult, number> = {
  ok: 200,
  unauthenticated: 401,
  forbidden: 403,
  rate_limited: 429,
  failed: 500,
};

function reply(status: number, error?: string) {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (status === 429) headers["Retry-After"] = "60";
  return Response.json(error ? { error } : { ok: true }, { status, headers });
}

/** CSRF defense: this endpoint is cookie-authenticated, so only same-origin calls are allowed. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return Boolean(origin && host && URL.canParse(origin) && new URL(origin).host === host);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply(403, "forbidden");

  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return reply(413, "payload_too_large");

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, "invalid_request");
  }
  const parsed = simulateRequestSchema.safeParse(body);
  if (!parsed.success) return reply(400, "invalid_request");

  const result = await simulateForCurrentUser(parsed.data);
  return reply(STATUS[result], result === "ok" ? undefined : result);
}
