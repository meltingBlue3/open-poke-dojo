/* global document, requestAnimationFrame, window */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { chromium } from "@playwright/test";

const WEB_DIR = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(WEB_DIR, "../..");
const SERVER_ENTRY = path.join(REPO_ROOT, "apps/server/dist/main.js");
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, "test-results/ui-inspect");

const VIEWPORTS = {
  desktop: {
    label: "desktop-1280x800",
    viewport: { width: 1280, height: 800 },
    hasTouch: false,
    isMobile: false,
  },
  mobile: {
    label: "mobile-390x844",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  },
};

const SUPPORTED_ROUTES = new Set([
  "login",
  "onboard",
  "home",
  "play",
  "battle",
  "decks",
  "builder",
  "gallery",
  "friends",
  "profile",
]);

function printUsage() {
  console.log(`Usage:
  pnpm --filter @open-poke-dojo/web inspect:ui -- <route> [options]

Routes:
  login | onboard | home | play | battle | decks | builder | gallery | friends | profile

  battle replays the field and discard action scenarios (supports --viewports, --name and --out).

Options:
  --click <selector>     Click selector before capture (repeatable; supports testid:<id>)
  --wait <selector>      Wait for selector visibility before capture (repeatable)
  --name <label>         Output filename prefix (default: <route>)
  --out <dir>            Output directory (default: test-results/ui-inspect)
  --viewports <list>     Comma-separated: desktop,mobile (default: desktop,mobile)
  --full-page            Capture full scrollable page instead of viewport
  --no-seed              Skip seeding sample verification decks
  --base-url <url>       Reuse an already-running web URL instead of starting local services
  -h, --help             Show this help message
`);
}

function normalizeSelector(raw) {
  if (raw.startsWith("testid:")) {
    return `[data-testid="${raw.slice("testid:".length)}"]`;
  }
  return raw;
}

function parseArgs(argv) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const opts = {
    route: "",
    clicks: [],
    waits: [],
    name: "",
    outDir: DEFAULT_OUT_DIR,
    viewports: ["desktop", "mobile"],
    fullPage: false,
    seed: true,
    baseUrl: "",
    help: false,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--click") {
      const value = args[++i];
      if (!value) throw new Error("--click requires a selector argument");
      opts.clicks.push(normalizeSelector(value));
    } else if (arg === "--wait") {
      const value = args[++i];
      if (!value) throw new Error("--wait requires a selector argument");
      opts.waits.push(normalizeSelector(value));
    } else if (arg === "--name") {
      const value = args[++i];
      if (!value) throw new Error("--name requires a filename prefix");
      opts.name = value.replace(/[^a-zA-Z0-9._-]+/g, "-");
    } else if (arg === "--out") {
      const value = args[++i];
      if (!value) throw new Error("--out requires a directory path");
      opts.outDir = path.resolve(value);
    } else if (arg === "--viewports") {
      const value = args[++i];
      if (!value) throw new Error("--viewports requires desktop, mobile, or desktop,mobile");
      const list = value
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      for (const item of list) {
        if (!(item in VIEWPORTS)) {
          throw new Error(`Unknown viewport '${item}'. Expected desktop or mobile.`);
        }
      }
      opts.viewports = list;
    } else if (arg === "--full-page") {
      opts.fullPage = true;
    } else if (arg === "--no-seed") {
      opts.seed = false;
    } else if (arg === "--base-url") {
      const value = args[++i];
      if (!value) throw new Error("--base-url requires a URL");
      opts.baseUrl = value;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!opts.route) {
      opts.route = arg.replace(/^\/+/, "").toLowerCase();
    } else {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
  }

  return opts;
}

function resolveChromiumExecutable() {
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

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForUrl(url, child, name, logs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${name} exited prematurely with code ${child.exitCode}.\n${logs.join("")}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait and retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${name} at ${url}.\n${logs.join("")}`);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // Process may already have exited
  }
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 600);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  if (!exited && child.exitCode === null) {
    if (process.platform === "win32" && child.pid) {
      await new Promise((resolve) => {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("exit", () => resolve());
        killer.on("error", () => resolve());
      });
    } else {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore already-dead process
      }
    }
  }
}

async function startServices() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    throw new Error(
      `Missing built server bundle at ${SERVER_ENTRY}. Run 'pnpm build' before running inspect:ui.`,
    );
  }
  const req = createRequire(path.join(WEB_DIR, "package.json"));
  const viteBin = path.join(path.dirname(req.resolve("vite/package.json")), "bin", "vite.js");

  const apiPort = await findFreePort();
  const webPort = await findFreePort();
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const webUrl = `http://127.0.0.1:${webPort}`;

  const serverLogs = [];
  const serverProc = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: path.join(REPO_ROOT, "apps/server"),
    env: {
      ...process.env,
      PORT: String(apiPort),
      HOST: "127.0.0.1",
      DATABASE_URL: "",
      PGLITE_DATA_DIR: "",
      OPD_CONTENT_PACKAGE: "",
      OPD_CONTENT_MODE: "verification",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  serverProc.stdout?.on("data", (chunk) => serverLogs.push(String(chunk)));
  serverProc.stderr?.on("data", (chunk) => serverLogs.push(String(chunk)));

  const viteLogs = [];
  const viteProc = spawn(
    process.execPath,
    [viteBin, "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"],
    {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        VITE_PROXY_TARGET: apiUrl,
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  viteProc.stdout?.on("data", (chunk) => viteLogs.push(String(chunk)));
  viteProc.stderr?.on("data", (chunk) => viteLogs.push(String(chunk)));

  try {
    await waitForUrl(`${apiUrl}/api/health`, serverProc, "verification server", serverLogs);
    await waitForUrl(webUrl, viteProc, "vite dev server", viteLogs);
  } catch (err) {
    await Promise.all([stopChild(viteProc), stopChild(serverProc)]);
    throw err;
  }

  return {
    webUrl,
    async stop() {
      await Promise.all([stopChild(viteProc), stopChild(serverProc)]);
    },
  };
}

async function loadPresetDecks() {
  const mod = await import("@open-poke-dojo/test-utils/verification");
  return mod.PRESET_DECKS.slice(0, 2).map((d) => ({
    name: d.name,
    format: d.format,
    cards: d.cards,
  }));
}

async function navigateToRoute(page, baseUrl, route, seedDecks) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const submitBtn = page.getByTestId("auth-submit-btn");
  await submitBtn.waitFor({ state: "visible", timeout: 20_000 });

  if (route === "login") return;

  const email = `inspect-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@dojo.example`;
  await page.getByRole("button", { name: "创建账号", exact: true }).first().click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill("inspect-pass-123");
  await submitBtn.click();
  const nicknameInput = page.getByTestId("onboard-nickname-input");
  await nicknameInput.waitFor({ state: "visible", timeout: 15_000 });

  if (route === "onboard") return;

  await nicknameInput.fill("道馆自查员");
  await page.getByTestId("onboard-finish-btn").click();
  await page.getByTestId("dojo-practice-stats").waitFor({ state: "visible", timeout: 20_000 });

  if (seedDecks.length > 0 && ["home", "play", "decks", "builder"].includes(route)) {
    await page.evaluate(async (decks) => {
      const raw = localStorage.getItem("open-poke-dojo-client-verification");
      const token = raw ? JSON.parse(raw)?.state?.authToken : null;
      if (!token) return;
      for (const deck of decks) {
        const res = await fetch("/api/decks", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(deck),
        });
        if (!res.ok) throw new Error(`Deck seed failed: ${res.status}`);
      }
    }, seedDecks);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("dojo-practice-stats").waitFor({ state: "visible", timeout: 20_000 });
  }

  switch (route) {
    case "home":
      break;
    case "play":
      await page.getByTestId("nav-play").click();
      await page.getByTestId("format-toggle-picker").waitFor({ state: "visible", timeout: 15_000 });
      break;
    case "decks":
      await page.getByTestId("nav-decks").click();
      await page.getByTestId("deck-subnav-decks").waitFor({ state: "visible", timeout: 15_000 });
      break;
    case "builder": {
      await page.getByTestId("nav-decks").click();
      const editBtn = page.locator('[data-testid^="edit-deck-"]').first();
      await editBtn.waitFor({ state: "visible", timeout: 15_000 });
      await editBtn.click();
      await page
        .getByTestId("builder-legality-status")
        .waitFor({ state: "visible", timeout: 15_000 });
      break;
    }
    case "gallery":
      await page.getByTestId("nav-decks").click();
      await page.getByTestId("deck-subnav-gallery").click();
      await page.getByTestId("gallery-result-count").waitFor({ state: "visible", timeout: 15_000 });
      break;
    case "friends":
      await page.getByTestId("nav-friends").click();
      break;
    case "profile":
      await page.getByTestId("nav-profile").click();
      break;
  }
}

async function settleFrame(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const finish = () =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)));
        if (document.fonts?.ready) {
          document.fonts.ready.then(finish, finish);
        } else {
          finish();
        }
      }),
  );
  await page.waitForTimeout(150);
}

// Reuse the same seeded real matches and interaction assertions as the browser suite.
async function inspectBattle(opts, prefix) {
  if (opts.clicks.length || opts.waits.length || opts.baseUrl || !opts.seed || opts.fullPage)
    throw Error("Battle inspection uses the seeded interaction sequence and viewport captures.");
  const require = createRequire(path.join(WEB_DIR, "package.json"));
  const cli = require.resolve("@playwright/test/cli");
  const args = [
    cli,
    "test",
    "app.spec.ts",
    "abcd-mirror.spec.ts",
    "battle-ending.spec.ts",
    "csv3c.spec.ts",
    "m51b2-recovery.spec.ts",
    "m720-prompts.spec.ts",
    "--grep",
    "A–D practice imports|live mulligans|claims the final pair|CSV3C exports play|Gardevoir ex: Embrace and counters|discard inspector exposes|opponent bench selection|turn-end order|optional ability prompt",
    ...opts.viewports.map((key) => "--project=" + VIEWPORTS[key].label),
  ];
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: WEB_DIR,
      stdio: "inherit",
      windowsHide: true,
      env: { ...process.env, OPD_BATTLE_CAPTURE: path.resolve(opts.outDir, prefix) },
    });
    child.once("error", reject);
    child.once("exit", resolve);
  });
  if (result !== 0) throw Error("Battle inspection failed");
  console.log("Battle screenshots saved in " + opts.outDir);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }
  if (!opts.route) {
    printUsage();
    throw new Error("Missing <route> argument.");
  }
  if (!SUPPORTED_ROUTES.has(opts.route)) {
    throw new Error(
      `Unsupported route '${opts.route}'. Supported routes: ${[...SUPPORTED_ROUTES].join(", ")}`,
    );
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  const prefix = opts.name || opts.route;
  if (opts.route === "battle") return inspectBattle(opts, prefix);
  const seedDecks = opts.seed ? await loadPresetDecks() : [];

  let services = null;
  let browser = null;
  let cleaned = false;

  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    await browser?.close().catch(() => undefined);
    await services?.stop().catch(() => undefined);
  };

  const onSignal = (signal) => {
    void cleanup().finally(() => process.exit(signal === "SIGINT" ? 130 : 143));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    let targetUrl = opts.baseUrl;
    if (!targetUrl) {
      services = await startServices();
      targetUrl = services.webUrl;
    }

    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const outputs = [];
    for (const vpKey of opts.viewports) {
      const cfg = VIEWPORTS[vpKey];
      const context = await browser.newContext({
        viewport: cfg.viewport,
        hasTouch: cfg.hasTouch,
        isMobile: cfg.isMobile,
      });
      const page = await context.newPage();

      try {
        await navigateToRoute(page, targetUrl, opts.route, seedDecks);

        for (const selector of opts.clicks) {
          const loc = page.locator(selector).first();
          await loc.waitFor({ state: "visible", timeout: 15_000 });
          await loc.click();
          await settleFrame(page);
        }

        for (const selector of opts.waits) {
          await page.locator(selector).first().waitFor({ state: "visible", timeout: 15_000 });
        }

        await settleFrame(page);

        const metrics = await page.evaluate(() => {
          const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          const popovers = Array.from(document.querySelectorAll(".opd-popover")).map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              testId: el.getAttribute("data-testid") || el.getAttribute("aria-label") || "popover",
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              inViewport:
                rect.x >= 0 &&
                rect.y >= 0 &&
                rect.right <= window.innerWidth + 0.5 &&
                rect.bottom <= window.innerHeight + 0.5,
            };
          });
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            overflowX,
            popovers,
          };
        });

        const filePath = path.join(opts.outDir, `${prefix}-${cfg.label}.png`);
        await page.screenshot({ path: filePath, fullPage: opts.fullPage });
        outputs.push({ viewport: cfg.label, filePath, metrics });
      } finally {
        await context.close();
      }
    }

    for (const item of outputs) {
      const rel = path.relative(REPO_ROOT, item.filePath).replaceAll("\\", "/");
      console.log(
        `[inspect:ui] ${item.viewport} -> ${rel} | overflowX=${item.metrics.overflowX} (${item.metrics.scrollWidth}/${item.metrics.innerWidth})`,
      );
      for (const pop of item.metrics.popovers) {
        console.log(
          `  popover(${pop.testId}): (${pop.x}, ${pop.y}) ${pop.width}x${pop.height} inViewport=${pop.inViewport}`,
        );
      }
    }
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    await cleanup();
  }
}

main().catch((err) => {
  console.error(`[inspect:ui] FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
