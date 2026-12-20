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
    // Each rehearsal worker can run PGlite and spawn evidence replays.
    // Leave capacity for those children within the original test deadlines.
    maxWorkers: Math.min(4, availableParallelism()),
    minWorkers: 1,
    testTimeout: 30_000,
  },
});
