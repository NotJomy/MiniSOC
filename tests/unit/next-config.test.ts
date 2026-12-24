import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

describe("next.config", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["", "frame-src 'none'", false],
    ["1x00000000000000000000BB", "frame-src https://challenges.cloudflare.com", true],
  ])("allows Cloudflare in the CSP only with a CAPTCHA key (%j)", async (key, frames, allowed) => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", key);
    vi.resetModules();
    const { default: config } = await import("../../next.config");
    const [rule] = await config.headers!();
    const csp = rule.headers.find((h) => h.key === "Content-Security-Policy")!.value.split("; ");
    expect(csp).toContain(frames);
    const scripts = csp.find((directive) => directive.startsWith("script-src"))!;
    expect(scripts.includes("https://challenges.cloudflare.com")).toBe(allowed);
  });

  it("keeps the Tailwind CSS loader", () => {
    expect(JSON.stringify(nextConfig.turbopack?.rules)).toContain("@tailwindcss/turbopack");
  });

  it("sends a Content-Security-Policy on every route", async () => {
    const [rule] = await nextConfig.headers!();
    expect(rule.source).toBe("/:path*");
    expect(rule.headers.map((h) => h.key)).toContain("Content-Security-Policy");
  });
});
