import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { prepareSoloMirror, releaseTest, startSoloMirror, submit } from "./release-fixture";
import { registerTrainer } from "./auth";

// Observe the actual signal sent to the browser, including gain and mute.
// The analyser has no output connection and never touches system audio.
async function monitorOutput(page: Page) {
  await page.addInitScript(() => {
    const taps = new Set<AnalyserNode>();
    let loopStarts = 0;
    let effectStarts = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = new Proxy(start, {
      apply(target, source: AudioBufferSourceNode, args) {
        if (source.loop) loopStarts++;
        else effectStarts++;
        return Reflect.apply(target, source, args);
      },
    });
    Object.defineProperty(window, "loopStarts", { get: () => loopStarts });
    Object.defineProperty(window, "effectStarts", { get: () => effectStarts });
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = new Proxy(connect, {
      apply(target, node: AudioNode, args) {
        const result = Reflect.apply(target, node, args);
        if (args[0] instanceof AudioDestinationNode) {
          const tap = node.context.createAnalyser();
          tap.fftSize = 4096;
          Reflect.apply(target, node, [tap]);
          taps.add(tap);
        }
        return result;
      },
    });
    Object.assign(window, {
      audioLevel() {
        let peak = 0;
        for (const tap of taps) {
          if (tap.context.state !== "running") continue;
          const signal = new Float32Array(tap.fftSize);
          tap.getFloatTimeDomainData(signal);
          for (const value of signal) peak = Math.max(peak, Math.abs(value));
        }
        return peak;
      },
    });
  });
  return () => page.evaluate<number>("window.audioLevel()");
}

async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("music starts on opt-in, follows master volume and stops independently of effects", async ({
  page,
}) => {
  const level = await monitorOutput(page);
  const music: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.endsWith(".mp3")) music.push(req.url());
  });
  await registerTrainer(page, "听音测试");
  await page.getByTestId("nav-profile").click();
  await page.getByTestId("profile-tab-settings").click();
  const toggle = page.getByText("背景音乐", { exact: true });
  const volume = page.getByRole("slider", { name: /音量大小/ });
  expect(music).toHaveLength(0);
  await toggle.click();
  await expect.poll(level, { timeout: 5000 }).toBeGreaterThan(0.0005);
  await setHidden(page, true);
  await expect.poll(level).toBe(0);
  await setHidden(page, false);
  await expect.poll(level).toBeGreaterThan(0.0005);
  await volume.fill("0");
  await expect.poll(level).toBe(0);
  await volume.fill("65");
  await expect.poll(level).toBeGreaterThan(0.0005);
  await page.getByText("对局音效", { exact: true }).click();
  await expect.poll(level).toBeGreaterThan(0.0005);
  await toggle.click();
  await expect.poll(level).toBe(0);
  expect(music).toHaveLength(1);
});

const liveTest = releaseTest(23);
const deck = {
  name: "实战声音",
  format: "era-csve1c2" as const,
  cards: [
    { printId: "cn:13103", count: 4 },
    { printId: "cn:13125", count: 4 },
    { printId: "cn:12656", count: 52 },
  ],
};

liveTest(
  "reconnecting in the lobby keeps the first coin of a new match audible",
  async ({ page, releaseUrl, isMobile }) => {
    const level = await monitorOutput(page);
    let socket: WebSocketRoute | undefined;
    await page.routeWebSocket("**/socket.io/**", (connection) => {
      connection.connectToServer();
      socket = connection;
    });
    await prepareSoloMirror(page, releaseUrl, isMobile, deck, "重连试听");
    if (!socket) throw Error("Missing lobby connection");
    await socket.close();
    const badge = page.getByTestId("connection-status-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toBeHidden();

    await page.getByTestId("launch-match-btn").click();
    await expect(page.getByTestId("prematch-order-panel")).toBeVisible();
    await expect.poll(level, { intervals: [20, 40, 60], timeout: 3000 }).toBeGreaterThan(0.0005);
    await expect.poll(level).toBe(0);
    expect(await page.evaluate<number>("window.effectStarts")).toBe(1);
  },
);

liveTest(
  "attachments and turn draws reach the audio output with music disabled",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    const level = await monitorOutput(page);
    const requests = new Set<string>();
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (/\.(mp3|wav)$/.test(path)) requests.add(path);
    });
    await startSoloMirror(page, releaseUrl, isMobile, deck, "实战试听");
    // The order coin, opening deal and first placement precede manual play.
    await expect.poll(() => page.evaluate<number>("window.effectStarts")).toBeGreaterThanOrEqual(3);
    await expect.poll(level).toBe(0);
    await page
      .getByTestId("player-hand")
      .locator('.opd-playable-glow[data-card-print-id="cn:12656"]')
      .first()
      .click();
    await submit(page, page.locator('[data-field-slot="0"] .opd-target-pulse').first());
    await expect.poll(level, { intervals: [20, 40, 60], timeout: 3000 }).toBeGreaterThan(0.0005);
    await expect.poll(level).toBe(0);
    await submit(page, page.getByTestId("pass-turn-btn"));
    await expect.poll(level, { intervals: [20, 40, 60], timeout: 3000 }).toBeGreaterThan(0.0005);
    await expect.poll(level).toBe(0);
    expect([...requests].some((path) => path.endsWith(".mp3"))).toBe(false);
  },
);

liveTest(
  "saved music opt-in changes tracks on match entry without downloading muted effects",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    const level = await monitorOutput(page);
    // startSoloMirror reloads once after provisioning the account and deck.
    await page.addInitScript(() => {
      const key = "open-poke-dojo-client-package";
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw);
      Object.assign(saved.state.account.settings, { bgmEnabled: true, sfxEnabled: false });
      localStorage.setItem(key, JSON.stringify(saved));
    });
    const media: string[] = [];
    page.on("request", (request) => {
      const filename = new URL(request.url()).pathname.split("/").pop() ?? "";
      if (/\.(mp3|wav)$/.test(filename)) media.push(filename);
    });
    // Delay the second download. The match must remain playable and the first
    // track should continue until the replacement has actually decoded.
    const download = Promise.withResolvers<void>();
    await page.route("**/match*.mp3", async (route) => {
      await download.promise;
      await route.continue();
    });
    try {
      await startSoloMirror(page, releaseUrl, isMobile, deck, "音乐切换");
      await expect.poll(level, { timeout: 2000 }).toBeGreaterThan(0.0005);
    } finally {
      download.resolve();
    }
    await expect.poll(() => page.evaluate<number>("window.loopStarts")).toBe(2);
    await expect.poll(level).toBeGreaterThan(0.0005);
    expect(media).toEqual([
      expect.stringMatching(/^lobby.*\.mp3$/),
      expect.stringMatching(/^match.*\.mp3$/),
    ]);
  },
);
