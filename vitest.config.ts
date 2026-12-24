import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";
import { loadTestEnv } from "./tests/test-env";

export default defineConfig(() => ({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    env: loadTestEnv(), // never .env.local: that is production
    include: ["tests/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
  },
}));
