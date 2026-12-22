import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseIngestBody } from "@/lib/ingest";

// agents/tests/test_parser.py proves that the Python agent produces exactly these events.
it("the server accepts the events produced by the Python agent", () => {
  const events = JSON.parse(readFileSync("agents/tests/fixtures/events.json", "utf8"));
  const parsed = parseIngestBody({ events }, Date.parse("2026-12-22T12:00:00Z"));
  expect(parsed).toEqual(events);
});
