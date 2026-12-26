import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "scripts/*.test.mjs",
      "packages/*/test/**/*.test.ts",
      "tools/*/test/**/*.test.ts",
      "apps/server/test/**/*.test.ts",
    ],
    environment: "node",
    // Keep enough memory for isolated PGlite databases and offline import tests.
    maxWorkers: Math.min(4, availableParallelism()),
    minWorkers: 1,
    testTimeout: 30_000,
  },
});
