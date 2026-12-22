import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/agents/heartbeat/route";
import { handleHeartbeat } from "@/server/agents/heartbeat";

vi.mock("@/server/agents/heartbeat", () => ({ handleHeartbeat: vi.fn() }));
const handle = vi.mocked(handleHeartbeat);

const post = () =>
  POST(
    new Request("https://soc.test/api/agents/heartbeat", {
      method: "POST",
      headers: { authorization: "Bearer t", "x-minisoc-timestamp": "1" },
    }),
  );

describe("POST /api/agents/heartbeat", () => {
  beforeEach(() => handle.mockReset());

  it("passes the credentials on and confirms", async () => {
    handle.mockResolvedValue({ kind: "ok" });
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(handle).toHaveBeenCalledWith({ authorization: "Bearer t", timestampHeader: "1" });
  });

  it.each([
    [{ kind: "unauthorized" }, 401, "unauthorized"],
    [{ kind: "rate_limited" }, 429, "rate_limited"],
    [{ kind: "failed" }, 500, "server_error"],
  ] as const)("maps %j to %i with a generic error", async (outcome, status, error) => {
    handle.mockResolvedValue(outcome);
    const res = await post();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
    if (status === 429) expect(res.headers.get("Retry-After")).toBe("60");
  });
});
