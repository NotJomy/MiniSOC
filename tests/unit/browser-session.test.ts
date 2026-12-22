import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signOut } from "@/data/auth";
import { ensureSession, onUserChange } from "@/data/supabase/browser";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInAnonymously: vi.fn(),
  onAuthStateChange: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({ createBrowserClient: () => ({ auth }) }));
vi.mock("@/lib/env", () => ({ getPublicEnv: () => ({}) }));

const none = (error: unknown = null) => ({ data: { session: null }, error });

describe("ensureSession", () => {
  beforeEach(() => {
    auth.getSession.mockReset();
    auth.signInAnonymously.mockReset().mockResolvedValue({ data: { user: { id: "demo" } }, error: null });
  });

  it("keeps an existing session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "owner" } } }, error: null });
    expect(await ensureSession()).toBe("owner");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("never replaces a session that could not be refreshed for lack of network", async () => {
    auth.getSession.mockResolvedValue(none(new AuthRetryableFetchError("offline", 0)));
    await expect(ensureSession()).rejects.toThrow();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("starts a demo session when there is none or the server rejected it", async () => {
    auth.getSession.mockResolvedValue(none());
    expect(await ensureSession()).toBe("demo");
    auth.getSession.mockResolvedValue(none(new AuthApiError("gone", 400, "refresh_token_not_found")));
    expect(await ensureSession()).toBe("demo");
  });
});

describe("onUserChange", () => {
  it("reports sign-out as null and ignores transient events without a session", () => {
    let emit!: (event: string, session: unknown) => void;
    auth.onAuthStateChange.mockImplementation((callback) => {
      emit = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    const seen: (string | null)[] = [];
    onUserChange((id) => seen.push(id));
    emit("INITIAL_SESSION", null);
    emit("SIGNED_IN", { user: { id: "owner" } });
    emit("SIGNED_OUT", null);
    expect(seen).toEqual(["owner", null]);
  });
});

describe("signOut", () => {
  it("resolves even if the server cannot be reached, so the caller always leaves", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    auth.signOut.mockResolvedValue({ error: new AuthRetryableFetchError("offline", 0) });
    await expect(signOut()).resolves.toBeUndefined();
    auth.signOut.mockRejectedValueOnce(new Error("boom"));
    await expect(signOut()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
