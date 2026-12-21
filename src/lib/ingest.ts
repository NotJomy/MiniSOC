import { z } from "zod";
import { eventRowSchema } from "@/lib/events";

export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_BATCH = 100;
export const TIMESTAMP_SKEW_S = 300;
/** Agents may send buffered events, but nothing older than this. */
export const MAX_EVENT_AGE_S = 7 * 24 * 60 * 60;

const MAX_METADATA_KEYS = 20;
const MAX_METADATA_BYTES = 4096;

// Postgres cannot store NUL or unpaired surrogates: reject them here (400) instead of failing
// the whole insert (500).
const text = (max: number) =>
  z.string().max(max).refine((s) => !/[\0\p{Surrogate}]/u.test(s), "unsupported character");

const metadataSchema = z
  .record(text(64).min(1), z.union([text(256), z.number().finite(), z.boolean()]))
  .refine((m) => Object.keys(m).length <= MAX_METADATA_KEYS, "too many metadata keys")
  .refine((m) => JSON.stringify(m).length <= MAX_METADATA_BYTES, "metadata too large");

export const ingestEventSchema = z
  .object({
    event_id: z.uuid(),
    ts: z.iso.datetime({ offset: true }),
    source: eventRowSchema.shape.source,
    category: text(64).min(1),
    severity: eventRowSchema.shape.severity,
    action: text(64).min(1),
    outcome: eventRowSchema.shape.outcome,
    src_ip: z.union([z.ipv4(), z.ipv6()]).optional(),
    user: text(128).optional(),
    host: text(255).optional(),
    message: text(1024).optional(),
    metadata: metadataSchema.default({}),
  })
  .strict();

export const ingestBatchSchema = z
  .object({ events: z.array(ingestEventSchema).min(1).max(MAX_BATCH) })
  .strict();

export type IngestEvent = z.infer<typeof ingestEventSchema>;

/** Shape expected by the `ingest_events` database function (`user` → `user_name`). */
export function toDbEvent(e: IngestEvent) {
  const { user, ...rest } = e;
  return { ...rest, user_name: user };
}

/** Accepts one event or `{ events: [...] }`. Returns null when invalid (no details leaked). */
export function parseIngestBody(body: unknown, nowMs: number = Date.now()): IngestEvent[] | null {
  const isBatch = typeof body === "object" && body !== null && "events" in body;
  const parsed = isBatch ? ingestBatchSchema.safeParse(body) : ingestEventSchema.safeParse(body);
  if (!parsed.success) return null;
  const events = "events" in parsed.data ? parsed.data.events : [parsed.data];
  return events.every((e) => isEventTsAcceptable(e.ts, nowMs)) ? events : null;
}

/** Event time must not be in the future (beyond skew) nor older than MAX_EVENT_AGE_S. */
export function isEventTsAcceptable(ts: string, nowMs: number): boolean {
  const t = Date.parse(ts);
  if (Number.isNaN(t)) return false;
  return t <= nowMs + TIMESTAMP_SKEW_S * 1000 && t >= nowMs - MAX_EVENT_AGE_S * 1000;
}

/** Anti-replay: `X-MiniSOC-Timestamp` (unix seconds) must be within ±TIMESTAMP_SKEW_S of now. */
export function isTimestampFresh(header: string | null, nowMs: number = Date.now()): boolean {
  if (!header || !/^\d{1,13}$/.test(header)) return false;
  return Math.abs(nowMs / 1000 - Number(header)) <= TIMESTAMP_SKEW_S;
}
