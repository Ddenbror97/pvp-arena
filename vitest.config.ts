import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { watch: null },
  test: {
    // `vitest run` still inherits Vitest's TTY default of watch: true, which
    // leaves the file watcher open after a passing run. A single run must exit.
    watch: false,
    // Database files call testDatabaseUrl() and refuse SUPABASE_DB_URL.
    // Point TEST_DATABASE_URL at an isolated Postgres before running them.
    testTimeout: 15000,
    // The BR tests build the island in `beforeAll`: about 10 s since the island grew
    // (2026-11-23), on the edge of the 10 s default, and they timed out under load.
    hookTimeout: 60_000,
    // Every database file rebuilds the same pvp_test schema. Those files must
    // run one at a time. Frontend and unit tests do not share that schema, so
    // they keep the default worker pool.
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          // The match server's island files (not in git) for the tests that run the Worker.
          globalSetup: ["tests/setup/server-island-bake.ts"],
          include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
          exclude: ["tests/db/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          // These tests make many real round trips to the isolated database. Match
          // the existing test:db:rollout watchdogs; gameplay/performance assertions
          // retain their own budgets. A 10s setup timeout otherwise leaves its
          // still-running cleanup racing the next test on a hosted TEST database.
          hookTimeout: 300_000,
          testTimeout: 300_000,
          fileParallelism: false,
          maxWorkers: 1,
        },
      },
    ],
  },
});
