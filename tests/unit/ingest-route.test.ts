import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ingest/route";
import { MAX_BODY_BYTES } from "@/lib/ingest";
import { handleIngest } from "@/server/ingest/ingest";

vi.mock("@/server/ingest/ingest", () => ({ handleIngest: vi.fn() }));
const handle = vi.mocked(handleIngest);

function post(body: string, headers: Record<string, string> = {}) {
  return POST(
    new Request("https://soc.test/api/ingest", {
      method: "POST",
      headers: { authorization: "Bearer t", "x-minisoc-timestamp": "1", ...headers },
      body,
    }),
  );
}

describe("POST /api/ingest", () => {
  beforeEach(() => handle.mockReset().mockResolvedValue({ kind: "ok", accepted: 1, duplicates: 0 }));

  it("passes headers and body to the server layer and returns counts", async () => {
    const res = await post("{}");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accepted: 1, duplicates: 0 });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(handle).toHaveBeenCalledWith({
      authorization: "Bearer t",
      timestampHeader: "1",
      body: "{}",
    });
  });

  it("rejects oversized bodies before the server layer (declared and actual)", async () => {
    expect((await post("x", { "content-length": String(MAX_BODY_BYTES + 1) })).status).toBe(413);
    expect((await post("x".repeat(MAX_BODY_BYTES + 1))).status).toBe(413);
    expect(handle).not.toHaveBeenCalled();
  });

  it("counts bytes, not characters", async () => {
    expect((await post("é".repeat(MAX_BODY_BYTES / 2 + 1))).status).toBe(413);
  });

  it.each([
    [{ kind: "unauthorized" }, 401, "unauthorized"],
    [{ kind: "invalid" }, 400, "invalid_request"],
    [{ kind: "rate_limited" }, 429, "rate_limited"],
    [{ kind: "failed" }, 500, "server_error"],
  ] as const)("maps %j to %i with a generic error", async (outcome, status, error) => {
    handle.mockResolvedValue(outcome);
    const res = await post("{}");
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
    if (status === 429) expect(res.headers.get("Retry-After")).toBe("60");
  });
});
