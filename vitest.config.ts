import tsconfigPaths from "vite-tsconfig-paths";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    // Public vars plus the service-role key, loaded for integration tests only (test process).
    env: loadEnv(mode, process.cwd(), ["NEXT_PUBLIC_", "SUPABASE_SERVICE_ROLE_KEY"]),
    include: ["tests/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
  },
}));
