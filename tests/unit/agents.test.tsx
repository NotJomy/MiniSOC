import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/agents/route";
import { AgentsTable } from "@/components/agents-table";
import { fetchAgents } from "@/data/agents";
import { formatAgo, ONLINE_WINDOW_MS, toAgentView, type AgentRow } from "@/lib/agents";

const getClaims = vi.hoisted(() => vi.fn());
vi.mock("@/data/agents", () => ({ fetchAgents: vi.fn() }));
vi.mock("@/data/supabase/server", () => ({
  createRequestClient: async () => ({ auth: { getClaims } }),
}));
const fetchMock = vi.mocked(fetchAgents);

const now = Date.parse("2026-01-01T12:00:00Z");
const row: AgentRow = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "web-01",
  token_prefix: "msoc_AbCd",
  created_at: "2026-01-01T00:00:00Z",
  last_seen_at: null,
  revoked_at: null,
};
const seen = (msAgo: number, extra: Partial<AgentRow> = {}) =>
  toAgentView({ ...row, last_seen_at: new Date(now - msAgo).toISOString(), ...extra }, now);

describe("toAgentView", () => {
  it("is online strictly inside the window and stale from its end", () => {
    expect(seen(ONLINE_WINDOW_MS - 1).status).toBe("online");
    expect(seen(ONLINE_WINDOW_MS).status).toBe("stale");
  });

  it("tolerates a last_seen slightly in the future", () => {
    expect(seen(-1500)).toMatchObject({ status: "online", seen_seconds_ago: 0 });
  });

  it("revoked wins over a recent heartbeat; no heartbeat yet is never_seen", () => {
    const revoked_at = "2026-01-01T11:59:59Z";
    expect(seen(1000, { revoked_at }).status).toBe("revoked");
    expect(toAgentView({ ...row, revoked_at }, now).status).toBe("revoked");
    expect(toAgentView(row, now)).toMatchObject({ status: "never_seen", seen_seconds_ago: null });
  });

  it("formats ages", () => {
    expect([null, 59, 60, 3600, 86_400].map(formatAgo)).toEqual([
      "never", "59 s ago", "1 min ago", "1 h ago", "1 d ago",
    ]);
  });
});

describe("GET /api/agents", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue([row]);
    getClaims.mockReset().mockResolvedValue({ data: { claims: { sub: "u" } } });
  });

  it("returns the caller's agents with their status, uncached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      agents: [{ ...row, status: "never_seen", seen_seconds_ago: null }],
    });
  });

  it("answers 401 without a session and queries nothing", async () => {
    getClaims.mockResolvedValue({ data: null });
    expect((await GET()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers a generic 500 when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error("secret detail"));
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
    log.mockRestore();
  });
});

describe("AgentsTable", () => {
  it("renders names as inert text", () => {
    const html = renderToStaticMarkup(
      <AgentsTable agents={[toAgentView({ ...row, name: "<img src=x>" }, now)]} />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("Never seen");
  });
});
