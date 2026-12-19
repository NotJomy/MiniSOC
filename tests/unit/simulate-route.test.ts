import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/demo/simulate/route";
import { simulateForCurrentUser } from "@/server/demo/simulate";

vi.mock("@/server/demo/simulate", () => ({ simulateForCurrentUser: vi.fn() }));
const simulate = vi.mocked(simulateForCurrentUser);

function post(body: string, origin: string | null = "https://soc.test") {
  const headers: Record<string, string> = { host: "soc.test" };
  if (origin) headers.origin = origin;
  return POST(new Request("https://soc.test/api/demo/simulate", { method: "POST", headers, body }));
}
const valid = JSON.stringify({ scenario: "normal", count: 2 });

describe("POST /api/demo/simulate", () => {
  beforeEach(() => simulate.mockReset().mockResolvedValue("ok"));

  it("runs a valid same-origin request", async () => {
    expect((await post(valid)).status).toBe(200);
  });

  it.each([null, "https://evil.test", "null"])("rejects origin %s", async (origin) => {
    expect((await post(valid, origin)).status).toBe(403);
    expect(simulate).not.toHaveBeenCalled();
  });

  it("rejects malformed, invalid and oversized bodies", async () => {
    expect((await post("{nope")).status).toBe(400);
    expect((await post(JSON.stringify({ scenario: "normal", count: 500 }))).status).toBe(400);
    expect((await post("x".repeat(300))).status).toBe(413);
    expect(simulate).not.toHaveBeenCalled();
  });

  it("maps missing session and quota errors", async () => {
    simulate.mockResolvedValue("unauthenticated");
    expect((await post(valid)).status).toBe(401);
    simulate.mockResolvedValue("rate_limited");
    const limited = await post(valid);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
  });
});
