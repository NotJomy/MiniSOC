// Integration tests create and delete users and rows, so they only run against a dedicated
// Supabase project. Vite's loadEnv would merge .env.local (production) into the test variables:
// this reads .env.test.local alone.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/** Public value: the deployed site sends it in its CSP header. */
export const PRODUCTION_HOST = "sitohzimefxceqsgpcmj.supabase.co";

const NAMES = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

export type TestEnv = Record<(typeof NAMES)[number], string>;

/**
 * With no values at all, returns empty strings: they override any variable of the shell, and the
 * integration tests are skipped. Errors never include values.
 */
export function resolveTestEnv(source: Record<string, string | undefined>): TestEnv {
  const env = Object.fromEntries(NAMES.map((name) => [name, source[name]?.trim() ?? ""])) as TestEnv;
  const missing = NAMES.filter((name) => !env[name]);
  if (missing.length === NAMES.length) return env;
  if (missing.length > 0) throw new Error(`.env.test.local: missing ${missing.join(", ")}`);

  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!URL.canParse(url)) throw new Error(".env.test.local: NEXT_PUBLIC_SUPABASE_URL is not a URL");
  // A trailing dot names the same host.
  if (new URL(url).hostname.replace(/\.$/, "") === PRODUCTION_HOST) {
    throw new Error(".env.test.local points to the production Supabase project: refusing to run tests");
  }
  return env;
}

export function loadTestEnv(file = ".env.test.local"): TestEnv {
  if (!existsSync(file)) {
    console.warn(`${file} not found: integration tests will be SKIPPED (see docs/DEPLOYMENT.md)`);
    return resolveTestEnv({});
  }
  return resolveTestEnv(parseEnv(readFileSync(file, "utf8")));
}
