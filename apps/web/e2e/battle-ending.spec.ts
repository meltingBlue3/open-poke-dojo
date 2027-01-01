import { checkBlankEnergyDrop } from "./blank-energy-drop";
import { expect, type Page } from "@playwright/test";
import { releaseTest, startSoloMirror, submit, playCard } from "./release-fixture";
import {
  captureBattle,
  checkPromotion,
  expectFx,
  setFastMotion,
  watchBattleMotion,
} from "./battle-motion";

type Closing = { start: number; inert: boolean; label: string | null; elapsed?: number };
type ObservedWindow = Window & { closingFrame?: Closing };

async function watchClosing(page: Page) {
  await page.evaluate(() => {
    const probe = window as ObservedWindow;
    const observer = new MutationObserver(() => {
      const board = document.querySelector<HTMLElement>(
        '[data-testid="battle-screen"][data-closing]',
      );
      if (board && !probe.closingFrame) {
        probe.closingFrame = {
          start: performance.now(),
          inert: board.inert,
          label: board.querySelector('[data-testid="battle-turn-badge"]')?.textContent ?? null,
        };
      }
      if (document.querySelector('[data-testid="result-screen"]')) {
        observer.disconnect();
        if (probe.closingFrame)
          probe.closingFrame.elapsed = performance.now() - probe.closingFrame.start;
      }
    });
    observer.observe(document.body, {
      childList: true,
      attributes: true,
      subtree: true,
      attributeFilter: ["data-closing"],
    });
  });
}

async function checkOpening(page: Page) {
  const hand = page.getByTestId("prematch-hand");
  const revealed = page.getByRole("group", { name: "重抽前已公开的手牌" });
  await expect(revealed.locator("[data-card-print-id]")).toHaveCount(7);
  await expect(hand.locator(".pm-hand-item")).toHaveCount(7);
  await expectFx(page, "mulligan");
  await expectFx(page, "deal", { delay: 710 });
  const placement = page.getByTestId("prematch-placement-panel");
  const bounds = await placement.boundingBox();
  await page.getByRole("button", { name: "上一次重抽" }).click();
  await page.getByRole("button", { name: "下一次重抽" }).click();
  expect(await placement.boundingBox()).toEqual(bounds);
  await expect(page.getByTestId("confirm-placement-btn")).toBeInViewport({ ratio: 1 });
  await captureBattle(page, "mulligan");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

// This deck has one Basic and mills five cards on each of its own end steps.
// Exercise the real result route without injecting a victory or a private view.
releaseTest(23)(
  "live mulligans, rapid turns and deck-out transition",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    await watchBattleMotion(page);
    let checked = false;
    await startSoloMirror(
      page,
      releaseUrl,
      isMobile,
      {
        name: "终局验证",
        format: "standard",
        cards: [
          { printId: "cn:15668", count: 1 },
          { printId: "cn:10", count: 59 },
        ],
      },
      "终局验证",
      async () => {
        await checkOpening(page);
        checked = true;
      },
    );
    expect(checked).toBe(true);
    const board = page.getByTestId("battle-screen");
    const pass = page.getByTestId("pass-turn-btn");
    const result = page.getByTestId("result-screen");
    if (isMobile) await setFastMotion(page);
    await checkBlankEnergyDrop(page, isMobile);
    await watchClosing(page);
    for (let turn = 1; turn <= 16; ++turn) {
      await expect(board).toHaveAttribute("data-battle-turn", String(turn));
      await submit(page, pass);
      // A finished match can unmount the board before the next turn is rendered.
      await page.waitForFunction((previous) => {
        const battle = document.querySelector<HTMLElement>('[data-testid="battle-screen"]');
        return !battle || battle.dataset.closing || battle.dataset.battleTurn !== previous;
      }, String(turn));
      if (turn === 1) {
        await expectFx(page, "discard", { from: "opp:deck", where: "opp:discard" });
        await captureBattle(page, "discard-from-deck");
      }
      if (await page.locator("[data-closing]").count()) {
        await captureBattle(page, "closing");
        break;
      }
      if (await result.isVisible()) break;
    }
    await expect(result).toBeVisible();
    const frame = await page.evaluate(() => (window as ObservedWindow).closingFrame);
    expect(frame).toMatchObject({ inert: true, label: "牌库已空" });
    expect(frame?.elapsed).toBeGreaterThanOrEqual(isMobile ? 195 : 450);
    expect(frame?.elapsed).toBeLessThan(isMobile ? 550 : 750);
    await expect(page.getByTestId("battle-fx")).toHaveCount(0);
    await expect(page.getByTestId("result-title")).toHaveText(/^席位 [AB] · 终局验证 胜出$/);
    await expect(page.getByTestId("result-reason")).toContainText("回合开始时无法抽牌");
    await captureBattle(page, "result");
  },
);

async function checkLandscapePicker(page: Page) {
  const modal = page.getByTestId("prize-picker-modal");
  for (const [width, height] of [
    [844, 390],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId("battle-screen")).toHaveAttribute(
      "data-board-layout",
      "landscape",
    );
    const layout = await modal.locator(".prompt-card").evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      const active = document.querySelector(".opponent .table-active")!.getBoundingClientRect();
      return { overflow: el.scrollHeight - el.clientHeight, gap: bounds.left - active.right };
    });
    await captureBattle(page, "prize-landscape-" + width);
    expect(layout.overflow).toBe(0);
    expect(layout.gap).toBeGreaterThanOrEqual(0);
    await expect(page.getByTestId("confirm-prize-btn")).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("battle-screen")).toHaveAttribute("data-board-layout", "portrait");
}

async function takePair(page: Page, first: number, mobile: boolean) {
  const modal = page.getByTestId("prize-picker-modal");
  await expect(modal).toContainText("需选择 2 张");
  const slot = (i: number) => page.getByTestId("prize-slot-btn-" + i);
  const confirm = page.getByTestId("confirm-prize-btn");
  await slot(first).click();
  await expect(confirm).toBeDisabled();
  await expect(slot(first).locator("[data-prize-flip]")).toHaveCSS("transform", /matrix3d\(-1,/);
  await expect(modal.locator("[data-card-print-id]")).toHaveCount(0);
  if (first === 0) {
    await page.getByTestId("peek-board").click();
    await expect(modal).toBeHidden();
    await page.getByTestId("peek-restore-btn").click();
    await expect(slot(first)).toHaveAttribute("aria-pressed", "true");
  }
  if (first === 2 && mobile) await checkLandscapePicker(page);
  await slot(first + 1).click();
  await expect(confirm).toBeEnabled();
  if (!first) await captureBattle(page, "prize-pair");
  const response = page.waitForResponse((r) => r.url().includes("/commands?as="));
  await submit(page, confirm);
  const { finalView } = await (await response).json();
  if (first !== 4) {
    expect(finalView).toBeUndefined();
    return;
  }
  expect(finalView.envelope).toMatchObject({
    observerRole: { role: "player", seat: "A" },
    prompt: null,
    legalActions: [],
    view: { result: { winner: "A" }, players: { B: { hand: null } } },
  });
  expect(finalView.result.winner).toBe("A");
  expect(JSON.stringify(finalView)).not.toMatch(/commitVersion|openingSnapshot|actionToken/);
}

// Seed 399 deals A one Basic and B three. Each knockout yields two prizes.
releaseTest(399)(
  "claims the final pair after three live knockouts",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    await watchBattleMotion(page);
    await startSoloMirror(
      page,
      releaseUrl,
      isMobile,
      {
        name: "奖赏验证",
        format: "standard",
        cards: [
          { printId: "cn:11910", count: 4 },
          { printId: "cn:12656", count: 56 },
        ],
      },
      "奖赏验证",
    );
    const board = page.getByTestId("battle-screen");
    const pass = page.getByTestId("pass-turn-btn");
    const active = page.locator('[data-field-slot="0"]');
    const target = page.locator("[data-field-slot] .opd-target-pulse").first();
    const result = page.getByTestId("result-screen");
    await watchClosing(page);
    for (let turn = 1; turn <= 9; turn++) {
      await expect(board).toHaveAttribute("data-battle-turn", String(turn));
      if (turn === 2) {
        await playCard(page, "cn:11910");
        await playCard(page, "cn:11910");
      }
      if (turn <= 5 && turn % 2) {
        await page
          .getByTestId("player-hand")
          .locator('.opd-playable-glow[data-card-print-id="cn:12656"]')
          .first()
          .click();
        await submit(page, active.locator(".opd-target-pulse"));
      }
      if (turn < 5 || !(turn % 2)) {
        await submit(page, pass);
        continue;
      }
      await active.locator("[data-card-print-id]").first().click();
      await submit(page, page.getByTestId("attack-btn-E1887"));
      await expectFx(page, "knockout", { from: "opp:0", where: "opp:discard" });
      await takePair(page, turn - 5, isMobile);
      if (turn === 9) break;
      await expect(page.locator('[data-prompt-kind="promote"]')).toBeVisible();
      await expectFx(page, "prize", { from: "opp:prize" + (turn - 5), flips: false });
      if (isMobile) {
        const size = turn === 5 ? { width: 844, height: 390 } : { width: 667, height: 375 };
        await page.setViewportSize(size);
        await expect(board).toHaveAttribute("data-board-layout", "landscape");
        await expect(board).toHaveAttribute("data-touch", "true");
      }
      await checkPromotion(page, () => submit(page, target));
      if (isMobile) {
        await captureBattle(page, "promote-landscape-" + page.viewportSize()!.width);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(board).toHaveAttribute("data-board-layout", "portrait");
      }
    }
    await expect(board).toHaveAttribute("data-closing", "true");
    await captureBattle(page, "final-prize");
    await expectFx(page, "prize", { from: "self:prize4", flips: true, duration: 440 });
    await expectFx(page, "prize", { from: "self:prize5", flips: true, duration: 380, delay: 60 });
    await expect(result).toBeVisible();
    const frame = await page.evaluate(() => (window as ObservedWindow).closingFrame);
    expect(frame).toMatchObject({ inert: true, label: "奖赏卡已取完" });
    expect(frame?.elapsed).toBeGreaterThanOrEqual(450);
    await expect(page.getByTestId("battle-fx")).toHaveCount(0);
  },
);
