import { describe, expect, it } from "vitest";
import { PRODUCTION_HOST, resolveTestEnv } from "../test-env";

const ok = {
  NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-key",
  SUPABASE_SERVICE_ROLE_KEY: "secret-value",
};

describe("resolveTestEnv", () => {
  it("accepts a complete configuration and drops unrelated variables", () => {
    expect(resolveTestEnv({ ...ok, OTHER: "x" })).toEqual(ok);
  });

  it("returns empty values, not undefined, when nothing is configured", () => {
    expect(Object.values(resolveTestEnv({}))).toEqual(["", "", ""]);
  });

  it("rejects a partial configuration without leaking values", () => {
    const partial = () => resolveTestEnv({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "" });
    expect(partial).toThrow(/missing NEXT_PUBLIC_SUPABASE_URL$/);
    expect(partial).not.toThrow(/secret-value/);
  });

  it.each([
    `https://${PRODUCTION_HOST}`,
    `https://${PRODUCTION_HOST.toUpperCase()}/`,
    `https://${PRODUCTION_HOST}.:443/rest`,
  ])("refuses production: %s", (url) => {
    expect(() => resolveTestEnv({ ...ok, NEXT_PUBLIC_SUPABASE_URL: url })).toThrow(/refusing/);
  });

  it("rejects an invalid URL", () => {
    expect(() => resolveTestEnv({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "nope" })).toThrow(/not a URL/);
  });
});
