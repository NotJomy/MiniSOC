import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/server-env";

const ok = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k".repeat(30),
};

describe("parseServerEnv", () => {
  it("accepts a valid configuration", () => {
    expect(parseServerEnv(ok).SUPABASE_SERVICE_ROLE_KEY).toBe(ok.SUPABASE_SERVICE_ROLE_KEY);
  });

  it("names the missing variable without echoing values", () => {
    expect(() => parseServerEnv({ ...ok, SUPABASE_SERVICE_ROLE_KEY: undefined })).toThrow(
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
    try {
      parseServerEnv({ ...ok, SUPABASE_SERVICE_ROLE_KEY: "short" });
    } catch (e) {
      expect(String(e)).not.toContain("short");
    }
  });
});
