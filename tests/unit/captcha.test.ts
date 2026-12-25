import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined as string | undefined }));
vi.mock("@/lib/env", () => ({ getPublicEnv: () => env }));

type Options = Record<string, (...args: unknown[]) => unknown>;
const turnstile = { render: vi.fn(), remove: vi.fn() };
let boxes: number;
let scriptLoads: boolean;

function fakeElement() {
  return { remove: () => void boxes--, onload: () => {}, onerror: () => {} };
}

describe("getCaptchaToken", () => {
  let getCaptchaToken: (signal?: AbortSignal) => Promise<string | undefined>;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules(); // the script promise is module state
    ({ getCaptchaToken } = await import("@/data/captcha"));
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000BB";
    boxes = 0;
    scriptLoads = true;
    turnstile.render.mockReset();
    turnstile.remove.mockReset();
    vi.stubGlobal("window", { turnstile });
    vi.stubGlobal("document", {
      createElement: fakeElement,
      body: { append: () => void boxes++ },
      head: {
        append: (script: ReturnType<typeof fakeElement>) => {
          boxes++; // so that remove() balances
          queueMicrotask(() => (scriptLoads ? script.onload() : script.onerror()));
        },
      },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("does nothing without a site key", async () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = undefined;
    vi.stubGlobal("document", undefined);
    expect(await getCaptchaToken()).toBeUndefined();
  });

  it("returns the token and removes the widget", async () => {
    turnstile.render.mockImplementation((_box, options: Options) => {
      queueMicrotask(() => options.callback("token"));
      return "w1";
    });
    expect(await getCaptchaToken()).toBe("token");
    expect(turnstile.remove).toHaveBeenCalledWith("w1");
    expect(boxes).toBe(1); // only the script stays
  });

  it("rejects when the challenge fails, and cleans up", async () => {
    turnstile.render.mockImplementation((_box, options: Options) => {
      queueMicrotask(() => options["error-callback"]("300010"));
      return "w1";
    });
    await expect(getCaptchaToken()).rejects.toThrow("CAPTCHA failed");
    expect(turnstile.remove).toHaveBeenCalledWith("w1");
  });

  it("removes the widget when it is no longer needed", async () => {
    turnstile.render.mockReturnValue("w1");
    const controller = new AbortController();
    const waiting = expect(getCaptchaToken(controller.signal)).rejects.toThrow("CAPTCHA failed");
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await waiting;
    expect(turnstile.remove).toHaveBeenCalledWith("w1");
    await expect(getCaptchaToken(controller.signal)).rejects.toThrow("no longer needed");
  });

  it("can be tried again after the script could not be loaded", async () => {
    scriptLoads = false;
    await expect(getCaptchaToken()).rejects.toThrow("Could not load");
    scriptLoads = true;
    turnstile.render.mockImplementation((_box, options: Options) => {
      queueMicrotask(() => options.callback("token"));
      return "w1";
    });
    expect(await getCaptchaToken()).toBe("token");
  });

  it("gives up without an answer, later if the visitor has to click", async () => {
    turnstile.render.mockReturnValue("w1");
    const silent = expect(getCaptchaToken()).rejects.toThrow("CAPTCHA failed");
    await vi.advanceTimersByTimeAsync(30_000);
    await silent;

    let options!: Options;
    turnstile.render.mockImplementation((_box, given: Options) => {
      options = given;
      return "w2";
    });
    const interactive = getCaptchaToken();
    await vi.advanceTimersByTimeAsync(0);
    options["before-interactive-callback"]();
    await vi.advanceTimersByTimeAsync(120_000);
    options.callback("clicked");
    expect(await interactive).toBe("clicked");

    const abandoned = expect(getCaptchaToken()).rejects.toThrow("CAPTCHA failed");
    await vi.advanceTimersByTimeAsync(0);
    options["before-interactive-callback"]();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await abandoned;
  });
});
