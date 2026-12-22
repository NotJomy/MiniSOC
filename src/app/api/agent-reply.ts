/** Responses shared by the agent endpoints (generic errors, never cached). */
export function reply(status: number, body: object, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

export function replyError(kind: "unauthorized" | "rate_limited" | "failed") {
  switch (kind) {
    case "unauthorized":
      return reply(401, { error: "unauthorized" });
    case "rate_limited":
      return reply(429, { error: "rate_limited" }, { "Retry-After": "60" });
    case "failed":
      return reply(500, { error: "server_error" });
  }
}
