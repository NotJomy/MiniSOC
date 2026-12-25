import { z } from "zod";
import { alertRowSchema, alertStatusSchema } from "@/lib/alerts";
import { eventRowSchema } from "@/lib/events";

export const PAGE_SIZE = 50;

const HOUR_MS = 3_600_000;
const rangeMs = { "1h": HOUR_MS, "24h": 24 * HOUR_MS, "7d": 168 * HOUR_MS, all: null } as const;

export const rangeSchema = z.enum(["1h", "24h", "7d", "all"]);
export type Range = z.infer<typeof rangeSchema>;
export const DEFAULT_RANGE: Range = "24h";

/** Start of the range as an ISO string, or null when it has none. */
export function rangeStart(range: Range, nowMs: number): string | null {
  const ms = rangeMs[range];
  return ms === null ? null : new Date(nowMs - ms).toISOString();
}

export const eventFiltersSchema = z
  .object({
    range: rangeSchema.default(DEFAULT_RANGE),
    severity: eventRowSchema.shape.severity.optional(),
    source: eventRowSchema.shape.source.optional(),
    outcome: eventRowSchema.shape.outcome.optional(),
    ip: z.union([z.ipv4(), z.ipv6()]).optional(),
  })
  .strict();
export type EventFilters = z.infer<typeof eventFiltersSchema>;

export const alertFiltersSchema = z
  .object({
    range: rangeSchema.default(DEFAULT_RANGE),
    severity: alertRowSchema.shape.severity.optional(),
    rule: alertRowSchema.shape.rule_id.optional(),
    status: alertStatusSchema.optional(),
  })
  .strict();
export type AlertFilters = z.infer<typeof alertFiltersSchema>;

/**
 * Reads filters from a query string, which anybody can craft. All or nothing: returns null if any
 * filter is invalid or repeated. Parameters that are not filters are not looked at.
 */
export function parseFilters<S extends z.ZodObject>(
  schema: S,
  params: Pick<URLSearchParams, "getAll">,
): z.infer<S> | null {
  const raw: Record<string, string> = {};
  for (const key of Object.keys(schema.shape)) {
    const values = params.getAll(key);
    if (values.length > 1) return null;
    if (values.length === 1) raw[key] = values[0];
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Query string of the history view with the given filters; empty ones are left out. */
export function historyQuery(filters: Record<string, string | undefined>): string {
  const params = new URLSearchParams({ view: "history" });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params.toString();
}

/**
 * Position of the last row read. `time` is the text sent by Postgres: a JS Date would cut its
 * microseconds and rows would be skipped or repeated.
 */
export const cursorSchema = z
  .object({ time: z.iso.datetime({ offset: true }), id: z.uuid() })
  .strict();
export type Cursor = z.infer<typeof cursorSchema>;

export type Page<T> = { rows: T[]; next: Cursor | null };

/**
 * Builds a page from up to PAGE_SIZE + 1 database rows; the extra one only tells that there are
 * more. The cursor comes from the raw rows, so a malformed row that `parse` drops cannot end or
 * repeat the history.
 */
export function toPage<R extends { id: string }, T>(
  raw: readonly R[],
  time: (row: R) => string,
  parse: (rows: readonly R[]) => T[],
): Page<T> {
  const shown = raw.slice(0, PAGE_SIZE);
  const last = shown.at(-1);
  const more = raw.length > PAGE_SIZE && last !== undefined;
  return {
    rows: parse(shown),
    next: more ? cursorSchema.parse({ time: time(last), id: last.id }) : null,
  };
}

/**
 * PostgREST `or` filter for the rows after the cursor in (time desc, id desc) order. The cursor is
 * validated again because it becomes part of a filter expression.
 */
export function afterCursor(column: "ts" | "created_at", cursor: Cursor): string {
  const { time, id } = cursorSchema.parse(cursor);
  return `${column}.lt."${time}",and(${column}.eq."${time}",id.lt.${id})`;
}
