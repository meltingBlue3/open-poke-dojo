import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/database/test/**/*.pg.ts", "tests/**/*.pg.ts"],
    environment: "node",
    hookTimeout: 90_000,
    testTimeout: 90_000,
  },
});
