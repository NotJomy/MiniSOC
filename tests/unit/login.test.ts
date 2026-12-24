import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/auth/callback/route";
import { requestMagicLink } from "@/data/auth";
import { exchangeLoginCode } from "@/data/supabase/server";
import { toSessionInfo } from "@/lib/login";

const signInWithOtp = vi.hoisted(() => vi.fn());
vi.mock("@/data/supabase/server", () => ({ exchangeLoginCode: vi.fn() }));
vi.mock("@/data/captcha", () => ({ getCaptchaToken: async () => "captcha-token" }));
vi.mock("@/data/supabase/browser", () => ({
  getBrowserClient: () => ({ auth: { signInWithOtp } }),
}));
const exchange = vi.mocked(exchangeLoginCode);

const open = (query: string) => GET(new Request(`https://soc.test/auth/callback${query}`));

describe("GET /auth/callback", () => {
  beforeEach(() => {
    // Braces: Vitest would run a returned mock as a cleanup function.
    exchange.mockReset().mockResolvedValue(true);
  });

  it("exchanges the code and goes to a fixed page, ignoring redirect parameters", async () => {
    const res = await open("?code=34e770dd-9ff9-416c-87fa-43b31d7ef225&next=https://evil.test");
    expect(exchange).toHaveBeenCalledWith("34e770dd-9ff9-416c-87fa-43b31d7ef225");
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/agents");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["", "?code=", "?code=a%20b", `?code=${"a".repeat(129)}`, "?error=access_denied"])(
    "rejects %j without calling Supabase",
    async (query) => {
      expect((await open(query)).headers.get("Location")).toBe("/login?link=invalid");
      expect(exchange).not.toHaveBeenCalled();
    },
  );

  it("sends rejected codes and outages back to the login page", async () => {
    exchange.mockResolvedValue(false);
    expect((await open("?code=abc")).headers.get("Location")).toBe("/login?link=invalid");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    exchange.mockRejectedValue(new Error("network"));
    expect((await open("?code=abc")).headers.get("Location")).toBe("/login?link=invalid");
    log.mockRestore();
  });
});

describe("requestMagicLink", () => {
  const request = () => requestMagicLink("a@soc.test", "https://soc.test/auth/callback");

  it("never asks Supabase to create an account", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    expect(await request()).toBe("sent");
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "a@soc.test",
      options: {
        shouldCreateUser: false,
        emailRedirectTo: "https://soc.test/auth/callback",
        captchaToken: "captcha-token",
      },
    });
  });

  it.each([
    [{ code: "otp_disabled", status: 422 }, "sent"], // unknown account: not revealed
    [{ code: "over_email_send_rate_limit", status: 429 }, "sent"], // only known accounts hit it
    [{ code: "over_request_rate_limit", status: 429 }, "rate_limited"],
    [{ code: "unexpected_failure", status: 500 }, "failed"],
  ])("maps %j to %s", async (error, expected) => {
    signInWithOtp.mockResolvedValue({ error });
    expect(await request()).toBe(expected);
  });
});

describe("toSessionInfo", () => {
  it("is private only for accounts with an email", () => {
    expect(toSessionInfo(null)).toEqual({ mode: "demo" });
    expect(toSessionInfo({ is_anonymous: true, email: "" })).toEqual({ mode: "demo" });
    expect(toSessionInfo({ is_anonymous: false, email: "a@soc.test" })).toEqual({
      mode: "private",
      email: "a@soc.test",
    });
  });
});
