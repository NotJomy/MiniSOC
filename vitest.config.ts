import tsconfigPaths from "vite-tsconfig-paths";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    // Public vars only (NEXT_PUBLIC_*), loaded for integration tests.
    env: loadEnv(mode, process.cwd(), "NEXT_PUBLIC_"),
    include: ["tests/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
  },
}));
