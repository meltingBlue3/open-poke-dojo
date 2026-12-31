import { fork, type ChildProcess } from "node:child_process";
import { createServer as netServer } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { createServer } from "vite";
import type { DeckRecord } from "@open-poke-dojo/protocol";
import { registerTrainer } from "./auth";
import { completePreMatchToBattle } from "./board";

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const releaseServer = fileURLToPath(new URL("./release-server.mjs", import.meta.url));

// Reserve a loopback-only port before starting the API so its allowlist is
// exactly the browser origin. Vite must bind that port or fail, never silently move.
function webPort(): Promise<number> {
  const socket = netServer();
  return new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      socket.close((error) => {
        if (error) reject(error);
        else if (!address || typeof address === "string") reject(Error("Missing loopback port"));
        else resolve(address.port);
      });
    });
  });
}

function apiAddress(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => failed(Error("Release API did not start")), 30_000);
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", ready);
      child.off("error", failed);
      child.off("exit", exited);
    };
    function ready(message: unknown) {
      cleanup();
      const address = typeof message === "string" ? URL.parse(message) : null;
      if (
        typeof message !== "string" ||
        !address ||
        address.origin !== message ||
        address.protocol !== "http:" ||
        address.hostname !== "127.0.0.1" ||
        !address.port
      )
        reject(Error("Missing release API loopback address"));
      else resolve(message);
    }
    function failed(error: Error) {
      cleanup();
      reject(error);
    }
    function exited(code: number | null) {
      failed(Error("Release API exited during startup: " + code));
    }
    child.once("message", ready);
    child.once("error", failed);
    child.once("exit", exited);
  });
}

async function closeApi(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve, reject) => {
    // Like Playwright webServer, the disposable API owns an entirely isolated
    // in-memory DB. Request orderly shutdown, then terminate only this child
    // if remaining browser/server handles prevent it from exiting.
    let forced = false;
    const grace = setTimeout(() => {
      forced = child.kill("SIGTERM");
    }, 5_000);
    const deadline = setTimeout(() => {
      clearTimeout(grace);
      reject(Error("Release API process did not exit"));
    }, 15_000);
    child.once("exit", (code, signal) => {
      clearTimeout(grace);
      clearTimeout(deadline);
      if (code === 0 || (forced && signal === "SIGTERM")) resolve();
      else reject(Error("Release API shutdown failed: " + code + "/" + signal));
    });
    if (child.connected) child.send("close");
  });
}

async function assertCors(target: string, origin: string) {
  const allowed = await fetch(target + "/api/health", {
    headers: { Origin: origin, Connection: "close" },
  });
  await allowed.arrayBuffer();
  expect(allowed.headers.get("access-control-allow-origin")).toBe(origin);
  const denied = await fetch(target + "/api/health", {
    headers: { Origin: "http://127.0.0.1:1", Connection: "close" },
  });
  await denied.arrayBuffer();
  expect(denied.headers.get("access-control-allow-origin")).toBeNull();
}

/** Exercise the reviewed source package through a real isolated API and Web client. */
export function releaseTest(seed: number) {
  return base.extend<{ releaseUrl: string }>({
    releaseUrl: async ({ page }, use, info) => {
      const port = await webPort();
      const origin = "http://127.0.0.1:" + port;
      // Vite and other specs may set NODE_ENV in the Playwright worker. Never
      // mutate it or the worker CORS env; the API has its own explicit policy.
      const api = fork(releaseServer, [String(seed)], {
        env: { ...process.env, CORS_ORIGIN: origin },
        execArgv: [],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
        windowsHide: true,
      });
      try {
        const target = await apiAddress(api);
        await assertCors(target, origin);
        const web = await createServer({
          root: webRoot,
          cacheDir: "node_modules/.vite/release-" + process.pid + "-" + info.workerIndex,
          server: {
            host: "127.0.0.1",
            port,
            strictPort: true,
            proxy: { "/api": { target }, "/socket.io": { target, ws: true } },
          },
        });
        try {
          await web.listen();
          const address = web.httpServer?.address();
          if (!address || typeof address === "string" || address.port !== port)
            throw Error("Release Web origin differs from allowed origin");
          await use(origin);
        } finally {
          try {
            if (!page.isClosed()) await page.close();
          } finally {
            await web.close();
          }
        }
      } finally {
        await closeApi(api);
      }
    },
  });
}

export async function submit(page: Page, button: Locator) {
  const command = page.waitForResponse((r) => r.url().includes("/commands?as="));
  await button.click();
  expect((await (await command).json()).status).toBe("accepted");
}

export async function prepareSoloMirror(
  page: Page,
  url: string,
  isMobile: boolean,
  deck: Pick<DeckRecord, "name" | "format" | "cards">,
  nickname: string,
) {
  await registerTrainer(page, nickname, url);
  const deckId = await page.evaluate(async (body) => {
    const raw = localStorage.getItem("open-poke-dojo-client-package");
    const token = raw
      ? (JSON.parse(raw) as { state?: { authToken?: string } }).state?.authToken
      : null;
    if (!token) throw Error("Missing package authToken");
    const response = await fetch("/api/decks", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error("Unable to seed accepted release deck: " + response.status);
    return ((await response.json()) as { id: string }).id;
  }, deck);
  await page.reload();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  await page.getByTestId("home-mode-solo_mirror").click();
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-" + deck.format).click();
  await page.getByTestId("lobby-deck-" + deckId).click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile && (await page.getByTestId("lobby-mobile-drawer").isVisible()))
    await page.keyboard.press("Escape");
  await page.getByTestId("lobby-deck-" + deckId).click();
}

export async function startSoloMirror(
  page: Page,
  url: string,
  isMobile: boolean,
  deck: Pick<DeckRecord, "name" | "format" | "cards">,
  nickname: string,
  inspectOpening?: () => Promise<void>,
) {
  await prepareSoloMirror(page, url, isMobile, deck, nickname);
  await page.getByTestId("launch-match-btn").click();
  await completePreMatchToBattle(page, true, false, inspectOpening);
}

export async function playCard(page: Page, print: string) {
  const hand = page.getByTestId("player-hand");
  await hand
    .locator('.opd-playable-glow[data-card-print-id="' + print + '"]')
    .first()
    .click();
  await submit(
    page,
    page
      .locator('[data-testid^="action-play-"]:visible, [data-testid="frosted-drop-zone"]:visible')
      .first(),
  );
}
