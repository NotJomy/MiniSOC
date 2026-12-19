import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("next.config", () => {
  it("keeps the Tailwind CSS loader", () => {
    expect(JSON.stringify(nextConfig.turbopack?.rules)).toContain("@tailwindcss/turbopack");
  });

  it("sends a Content-Security-Policy on every route", async () => {
    const [rule] = await nextConfig.headers!();
    expect(rule.source).toBe("/:path*");
    expect(rule.headers.map((h) => h.key)).toContain("Content-Security-Policy");
  });
});
