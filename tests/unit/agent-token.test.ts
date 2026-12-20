import { describe, expect, it } from "vitest";
import {
  generateToken,
  hashToken,
  isTokenFormat,
  parseBearer,
  tokenPrefix,
} from "@/lib/agent-token";

describe("agent token", () => {
  it("generates unique, well-formed tokens", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(isTokenFormat(a)).toBe(true);
    expect(a).toHaveLength(48);
  });

  it("hashes to a stable 64-char hex digest that is not the token", () => {
    const t = generateToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).not.toBe(hashToken(generateToken()));
  });

  it("builds a short non-secret prefix", () => {
    const t = generateToken();
    expect(tokenPrefix(t)).toBe(t.slice(0, 9));
  });

  it("parses a valid Bearer header", () => {
    const t = generateToken();
    expect(parseBearer(`Bearer ${t}`)).toBe(t);
  });

  it.each([
    null,
    "",
    "Bearer",
    "Bearer ",
    "Basic abc",
    "bearer msoc_" + "a".repeat(43),
    "Bearer msoc_short",
    "Bearer msoc_" + "a".repeat(44),
    "Bearer msoc_" + "a".repeat(42) + "!",
    "Bearer  msoc_" + "a".repeat(43),
    "Bearer msoc_" + "a".repeat(43) + " extra",
  ])("rejects malformed header %j", (header) => {
    expect(parseBearer(header)).toBeNull();
  });
});
