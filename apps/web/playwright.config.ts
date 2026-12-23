import fs from "node:fs";
import path from "node:path";
import { chromium, defineConfig } from "@playwright/test";

function resolveChromiumExecutable(): string | undefined {
  const defaultPath = chromium.executablePath();
  if (fs.existsSync(defaultPath)) return undefined;
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const cacheDir = path.join(localAppData, "ms-playwright");
  if (!fs.existsSync(cacheDir)) return undefined;
  const dirs = fs
    .readdirSync(cacheDir)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const dir of dirs) {
    const candidate = path.join(cacheDir, dir, "chrome-win64", "chrome.exe");
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 12_000,
  },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    {
      name: "desktop-1280x800",
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
        hasTouch: false,
      },
    },
    {
      name: "mobile-390x844",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: [
    {
      command: "node e2e/lugia-mew-server.mjs",
      url: "http://127.0.0.1:3103/api/health",
      timeout: 60000,
    },
    {
      command: "pnpm exec vite --host 127.0.0.1 --port 4176 --strictPort",
      url: "http://127.0.0.1:4176",
      env: { VITE_PROXY_TARGET: "http://127.0.0.1:3103" },
      timeout: 60000,
    },
    {
      command: "node e2e/csv3c-server.mjs",
      url: "http://127.0.0.1:3102/api/health",
      timeout: 60000,
    },
    {
      command: "pnpm exec vite --host 127.0.0.1 --port 4175 --strictPort",
      url: "http://127.0.0.1:4175",
      env: { VITE_PROXY_TARGET: "http://127.0.0.1:3102" },
      timeout: 60000,
    },
    {
      command: "node ../server/dist/main.js",
      url: "http://127.0.0.1:3002/api/health",
      env: {
        PORT: "3002",
        HOST: "127.0.0.1",
        OPD_CONTENT_MODE: "",
        OPD_CONTENT_PACKAGE: "../../content/packages/sample-1.json",
        DATABASE_URL: "",
        PGLITE_DATA_DIR: "",
      },
      timeout: 60000,
    },
    {
      command: "pnpm exec vite preview --host 127.0.0.1 --port 4174 --strictPort",
      url: "http://127.0.0.1:4174",
      env: { VITE_PROXY_TARGET: "http://127.0.0.1:3002" },
      timeout: 60000,
    },
    {
      command: "node ../server/dist/main.js",
      url: "http://127.0.0.1:3101/api/health",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: "3101",
        DATABASE_URL: "",
        PGLITE_DATA_DIR: "",
        OPD_CONTENT_PACKAGE: "",
        OPD_CONTENT_MODE: "verification",
        HOST: "127.0.0.1",
      },
    },
    {
      command: "pnpm exec vite --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        VITE_PROXY_TARGET: "http://127.0.0.1:3101",
      },
    },
  ],
});
