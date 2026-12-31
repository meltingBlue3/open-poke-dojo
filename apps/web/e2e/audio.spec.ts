import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { prepareSoloMirror, releaseTest, startSoloMirror, submit } from "./release-fixture";
import { registerTrainer } from "./auth";
import { completePreMatchToBattle } from "./board";

interface AudioTrace {
  loops: { at: number; offset: number; start: number; end: number; duration: number }[];
  effects: { at: number; rate: number; duration: number }[];
  frequency: number;
  focus: number;
  duck: number;
  limited: boolean;
}

function trace(page: Page) {
  return page.evaluate<AudioTrace>("window.audioTrace()");
}

// Observe the actual signal sent to the browser, including gain and mute.
// The analyser has no output connection and never touches system audio.
async function monitorOutput(page: Page) {
  await page.addInitScript(() => {
    const taps = new Set<AnalyserNode>();
    const music: AudioBufferSourceNode[] = [];
    const loops: AudioTrace["loops"] = [];
    const effects: AudioTrace["effects"] = [];
    let filter: BiquadFilterNode;
    let focus: GainNode;
    let duck: GainNode;
    let limited = false;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = new Proxy(start, {
      apply(target, source: AudioBufferSourceNode, args) {
        const duration = source.buffer!.duration;
        const at = args[0] ?? 0;
        if (source.loop) {
          music.push(source);
          loops.push({
            at,
            offset: args[1] ?? 0,
            start: source.loopStart,
            end: source.loopEnd,
            duration,
          });
        } else {
          effects.push({ at, rate: source.playbackRate.value, duration });
        }
        return Reflect.apply(target, source, args);
      },
    });
    Object.defineProperty(window, "loopStarts", { get: () => loops.length });
    Object.defineProperty(window, "effectStarts", { get: () => effects.length });
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = new Proxy(connect, {
      apply(target, node: AudioNode, args) {
        const result = Reflect.apply(target, node, args);
        if (node instanceof BiquadFilterNode) {
          filter = node;
          focus = args[0];
        }
        if (node === focus) duck = args[0];
        if (node instanceof DynamicsCompressorNode) limited = true;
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
      // Render the app's own decoded buffers and loop points without waiting
      // two minutes or routing this second signal to the output analyser.
      async checkSeams() {
        const checks = [];
        for (const { buffer, loopStart, loopEnd } of music) {
          if (!buffer || buffer.numberOfChannels !== 2) throw Error("Missing stereo track");
          const rate = buffer.sampleRate;
          const mid = Math.round(rate * 0.05);
          const offline = new OfflineAudioContext(2, 2 * mid, rate);
          const copy = offline.createBufferSource();
          Object.assign(copy, { buffer, loop: true, loopStart, loopEnd });
          Reflect.apply(connect, copy, [offline.destination]);
          Reflect.apply(start, copy, [0, loopEnd - mid / rate]);
          const signal = await offline.startRendering();
          for (const channel of [0, 1]) {
            const data = signal.getChannelData(channel);
            const diffs = data.slice(1).map((v, i) => Math.abs(v - data[i]!));
            const jump = diffs[mid - 1]!;
            const p99 = diffs.sort()[Math.floor(0.99 * diffs.length)]!;
            const audible = (part: Float32Array) => part.some((v) => Math.abs(v) > 0.001);
            checks.push(
              jump < 1.5 * p99 &&
                audible(data.slice(mid - 100, mid)) &&
                audible(data.slice(mid, mid + 100)),
            );
          }
        }
        return checks;
      },
      audioTrace: () => ({
        loops,
        effects,
        frequency: filter?.frequency.value,
        focus: focus?.gain.value,
        duck: duck?.gain.value,
        limited,
      }),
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
    const deal = (await trace(page)).effects.filter(
      (cue) => Math.abs(cue.duration - 0.268) < 0.001,
    );
    expect(deal).toHaveLength(4);
    for (let i = 1; i < deal.length; i++) {
      expect(deal[i]!.at - deal[i - 1]!.at).toBeCloseTo(0.055, 2);
      expect(deal[i]!.rate).toBeGreaterThan(deal[i - 1]!.rate);
    }
    await page
      .getByTestId("player-hand")
      .locator('.opd-playable-glow[data-card-print-id="cn:12656"]')
      .first()
      .click();
    await submit(page, page.locator('[data-field-slot="0"] .opd-target-pulse').first());
    await expect.poll(level, { intervals: [20, 40, 60], timeout: 3000 }).toBeGreaterThan(0.0005);
    await expect.poll(level).toBe(0);
    const beforePass = (await trace(page)).effects.length;
    await submit(page, page.getByTestId("pass-turn-btn"));
    await expect.poll(level, { intervals: [20, 40, 60], timeout: 3000 }).toBeGreaterThan(0.0005);
    await expect.poll(level).toBe(0);
    const turn = (await trace(page)).effects.slice(beforePass);
    expect(turn.filter((cue) => Math.abs(cue.duration - 0.485) < 0.001)).toHaveLength(1);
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
    // Force a fast launch before the first track can decode. The lobby should
    // still fill the wait for the slower second download.
    const entered = Promise.withResolvers<void>();
    const download = Promise.withResolvers<void>();
    await page.route("**/lobby*.mp3", async (route) => {
      await entered.promise;
      await route.continue();
    });
    await page.route("**/match*.mp3", async (route) => {
      entered.resolve();
      await download.promise;
      await route.continue();
    });
    try {
      await startSoloMirror(page, releaseUrl, isMobile, deck, "音乐切换");
      await expect.poll(level, { timeout: 2000 }).toBeGreaterThan(0.0005);
    } finally {
      entered.resolve();
      download.resolve();
    }
    await expect.poll(() => page.evaluate<number>("window.loopStarts")).toBe(2);
    await expect.poll(level).toBeGreaterThan(0.0005);
    const mix = await trace(page);
    expect(mix.limited).toBe(true);
    for (const loop of mix.loops) {
      expect(loop.start).toBeGreaterThan(0);
      expect(loop.offset).toBe(loop.start);
      expect(loop.end).toBeLessThan(loop.duration);
      expect(loop.end - loop.start).toBeGreaterThan(100);
    }
    expect(await page.evaluate("window.checkSeams()")).toEqual([true, true, true, true]);
    expect(media).toEqual([
      expect.stringMatching(/^lobby.*\.mp3$/),
      expect.stringMatching(/^match.*\.mp3$/),
    ]);
  },
);

async function zoomActive(page: Page, isMobile: boolean) {
  const active = page
    .locator(
      '[data-board-owner="self"][data-board-slot="0"] > [data-card-print-id]:not(.tool-peek)',
    )
    .first();
  await expect(active).toBeVisible();
  if (isMobile) {
    const box = (await active.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await active.click({ button: "right" });
    await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
  }
}

liveTest(
  "card zoom softens just the music, and the live result plays once before lobby resume",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    const level = await monitorOutput(page);
    await page.addInitScript(() => {
      const key = "open-poke-dojo-client-package";
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw);
      saved.state.account.settings.bgmEnabled = true;
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await prepareSoloMirror(page, releaseUrl, isMobile, deck, "结算试听");
    await expect.poll(async () => (await trace(page)).loops.length).toBe(1);
    await page.getByTestId("launch-match-btn").click();
    await completePreMatchToBattle(page, true, false);
    await expect.poll(async () => (await trace(page)).loops.length).toBe(2);
    const initial = await trace(page);
    expect(initial.duck).toBe(1);
    await zoomActive(page, isMobile);
    await expect.poll(async () => (await trace(page)).frequency).toBeLessThan(2400);
    const focused = await trace(page);
    expect(focused.frequency).toBeGreaterThan(2000);
    expect(focused.focus).toBeCloseTo(10 ** (-3 / 20), 2);
    expect(focused.duck).toBe(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("card-zoom-modal")).toHaveCount(0);
    await expect.poll(async () => (await trace(page)).frequency).toBeGreaterThan(19000);
    await expect.poll(async () => (await trace(page)).focus).toBeCloseTo(1, 2);
    await page.getByTestId("concede-btn").click();
    await page.getByRole("button", { name: "确认投降" }).click();
    await expect(page.getByTestId("result-screen")).toBeVisible();
    await expect.poll(async () => (await trace(page)).duck).toBeCloseTo(10 ** (-4.5 / 20), 2);
    const ending = await trace(page);
    expect(ending.loops).toHaveLength(2);
    const phrase = ending.effects.filter((cue) => cue.duration >= 3);
    expect(phrase).toHaveLength(1);
    await expect.poll(async () => (await trace(page)).loops.length).toBe(3);
    const resumed = (await trace(page)).loops[2]!;
    expect(resumed.at).toBeGreaterThanOrEqual(phrase[0]!.at + phrase[0]!.duration - 0.03);
    expect(resumed.offset - resumed.start).toBeCloseTo(
      initial.loops[1]!.at - initial.loops[0]!.at + 1.75,
      1,
    );
    await expect.poll(async () => (await trace(page)).duck).toBeCloseTo(1, 2);
    await expect.poll(level).toBeGreaterThan(0.0005);
    expect((await trace(page)).effects.filter((cue) => cue.duration >= 3)).toHaveLength(1);
  },
);
