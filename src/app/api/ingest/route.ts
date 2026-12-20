import { MAX_BODY_BYTES } from "@/lib/ingest";
import { handleIngest, type IngestOutcome } from "@/server/ingest/ingest";

function reply(status: number, body: object, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

function respond(outcome: IngestOutcome) {
  switch (outcome.kind) {
    case "ok":
      return reply(200, { accepted: outcome.accepted, duplicates: outcome.duplicates });
    case "unauthorized":
      return reply(401, { error: "unauthorized" });
    case "rate_limited":
      return reply(429, { error: "rate_limited" }, { "Retry-After": "60" });
    case "invalid":
      return reply(400, { error: "invalid_request" });
    case "failed":
      return reply(500, { error: "server_error" });
  }
}

export async function POST(request: Request) {
  // Size cap before reading anything. Bearer auth, no cookies: no CSRF/Origin check needed.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return reply(413, { error: "payload_too_large" });

  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return reply(413, { error: "payload_too_large" });

  return respond(
    await handleIngest({
      authorization: request.headers.get("authorization"),
      timestampHeader: request.headers.get("x-minisoc-timestamp"),
      body,
    }),
  );
}
