import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testDir: "./e2e-rehearsal",
  timeout: 120000,
  use: { ...base.use, baseURL: "http://127.0.0.1:4174", trace: "off", actionTimeout: 12000 },
  webServer: {
    command: "pnpm exec vite --mode rehearsal --host 127.0.0.1 --port 4174 --strictPort",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: false,
    env: { VITE_PROXY_TARGET: "http://127.0.0.1:3097" },
  },
});
