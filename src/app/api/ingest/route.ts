import { reply, replyError } from "@/app/api/agent-reply";
import { MAX_BODY_BYTES } from "@/lib/ingest";
import { handleIngest, type IngestOutcome } from "@/server/ingest/ingest";

function respond(outcome: IngestOutcome) {
  switch (outcome.kind) {
    case "ok":
      return reply(200, { accepted: outcome.accepted, duplicates: outcome.duplicates });
    case "invalid":
      return reply(400, { error: "invalid_request" });
    default:
      return replyError(outcome.kind);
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
