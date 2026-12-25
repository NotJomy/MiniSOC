// Cloudflare Turnstile. The token is worth nothing by itself: Supabase Auth verifies it with the
// secret key, which only exists in its dashboard. Without a site key the CAPTCHA is off.
import { getPublicEnv } from "@/lib/env";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TIMEOUT_MS = 30_000;
/** For a visitor who is asked to click. */
const INTERACTIVE_TIMEOUT_MS = 5 * 60_000;

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string | undefined;
  remove: (widgetId: string) => void;
};

let loading: Promise<Turnstile> | undefined;

function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = undefined; // the next call tries again
      script.remove();
      reject(new Error("Could not load the CAPTCHA"));
    };
    const timer = setTimeout(fail, TIMEOUT_MS);
    script.src = SCRIPT_URL;
    script.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    script.onload = () => {
      clearTimeout(timer);
      const { turnstile } = window as { turnstile?: Turnstile };
      if (turnstile) resolve(turnstile);
      else fail();
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Single-use token for one sign-in, or undefined when the CAPTCHA is not configured. Aborting
 * removes the widget and rejects.
 */
export async function getCaptchaToken(signal?: AbortSignal): Promise<string | undefined> {
  const sitekey = getPublicEnv().NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!sitekey) return undefined;

  const turnstile = await loadTurnstile();
  if (signal?.aborted) throw new Error("CAPTCHA no longer needed");
  // Stays empty unless Cloudflare wants the visitor to click.
  const box = document.createElement("div");
  box.className = "fixed right-4 bottom-4 z-50";
  document.body.append(box);

  let widgetId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error("CAPTCHA failed"));
      signal?.addEventListener("abort", fail, { once: true });
      timer = setTimeout(fail, TIMEOUT_MS);
      widgetId = turnstile.render(box, {
        sitekey,
        appearance: "interaction-only",
        theme: "dark", // the default follows the system, and this site is always dark
        retry: "never", // callers have their own retry
        callback: resolve,
        "before-interactive-callback": () => {
          clearTimeout(timer);
          timer = setTimeout(fail, INTERACTIVE_TIMEOUT_MS);
        },
        "timeout-callback": fail,
        "error-callback": () => {
          fail();
          return true; // handled: keeps Turnstile from logging it as an uncaught error
        },
      });
    });
  } finally {
    clearTimeout(timer);
    if (widgetId) turnstile.remove(widgetId);
    box.remove();
  }
}
