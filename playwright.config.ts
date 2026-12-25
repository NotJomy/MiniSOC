// End-to-end tests: the production build in a real browser, against the TEST Supabase project only.
import { defineConfig } from "@playwright/test";
import { loadTestEnv } from "./tests/test-env";

const PORT = 3210;
const env = loadTestEnv(); // refuses the production project
if (!env.NEXT_PUBLIC_SUPABASE_URL) throw new Error("E2E tests need .env.test.local (docs/DEPLOYMENT.md)");
Object.assign(process.env, env); // for the helpers that create users; the workers load this file too

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 3,
  // No retries: an intermittent failure has to be seen.
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "chrome",
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 120_000,
    // A server that is already running could be using production.
    reuseExistingServer: false,
    // Every variable is set here, so that nothing is taken from .env.local. No CAPTCHA.
    env: { ...env, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "" },
  },
});
