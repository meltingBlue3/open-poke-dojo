import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "tools/*/test/**/*.test.ts",
      "apps/server/test/**/*.test.ts",
    ],
    environment: "node",
    // PGlite instances and process-based CLI suites compete for memory on large hosts.
    maxWorkers: Math.min(8, availableParallelism()),
    minWorkers: 1,
    testTimeout: 30_000,
  },
});
