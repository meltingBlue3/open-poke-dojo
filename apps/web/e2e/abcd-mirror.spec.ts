import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { registerTrainer } from "./auth";
import { completePreMatchToBattle } from "./board";
import {
  captureBattle,
  checkPlaymats,
  checkTouchFlights,
  expectFx,
  expectNoImpact,
  expectPrizeInPlace,
  setFastMotion,
  watchBattleMotion,
  watchSwap,
} from "./battle-motion";

const era = "era-blacephalon-adpz-abcd";
const god = "阿尔宙斯&帝牙卢卡&帕路奇亚GX";

test.use({ baseURL: "http://127.0.0.1:4176" });

async function submit(page: Page, button: Locator) {
  const command = page.waitForResponse((r) => r.url().includes("/commands?as="));
  await button.click();
  const response = await command;
  expect(response.ok()).toBe(true);
  expect((await response.json()).status).toBe("accepted");
}

async function importList(page: Page, id: string, name: string, presetFile: string) {
  const list = readFileSync(
    new URL(`../../../tools/card-content/test/fixtures/${id}.txt`, import.meta.url),
    "utf8",
  );
  const preset = JSON.parse(
    readFileSync(
      new URL(`../../../content/source/presets/${presetFile}.json`, import.meta.url),
      "utf8",
    ),
  );
  await page.getByTestId("import-deck-open-btn").click();
  const dialog = page.getByTestId("import-deck-modal");
  await dialog.getByPlaceholder("卡组名称").fill(name);
  const picker = dialog.getByTestId("import-format-picker");
  await picker.click();
  await expect(page.getByTestId(`import-format-${era}`)).toBeVisible();
  await page.keyboard.press("Escape");
  await dialog.getByLabel("卡组代码或卡表").fill(list);
  const confirm = dialog.getByRole("button", { name: "确认导入" });
  for (const format of ["standard", "era-csv3c", "era-lugia-mew", "era-tag-team-cde"]) {
    await picker.click();
    await page.getByTestId(`import-format-${format}`).click();
    await expect(confirm).toBeDisabled();
  }
  await picker.click();
  await page.getByTestId(`import-format-${era}`).click();
  await expect(dialog).toContainText("60 张");
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/decks") && r.ok(),
  );
  await confirm.click();
  const result = await (await saved).json();
  expect(result.format).toBe(era);
  expect(result.cards).toEqual(preset.cards);
  expect(result.cards).toHaveLength(25);
  expect(result.cards.reduce((sum: number, card: { count: number }) => sum + card.count, 0)).toBe(
    60,
  );
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  await page.getByTestId("builder-back-btn").click();
  return page.getByTestId("lobby-deck-" + result.id);
}

test("A–D practice imports Blacephalon and ADPZ, resumes Stellar Wish and reveals a prize after GX", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(180_000);
  // The ordinary package server's seed 232262 deals A Blacephalon and Heat
  // Factory, B Jirachi and Escape Board, and Quick Ball among B's top five.
  // A does not shuffle before drawing Fire Energy on its third turn.
  await watchBattleMotion(page);
  await registerTrainer(page, "早期历史试牌");
  await page.getByTestId("nav-decks").click();
  const blacephalon = await importList(
    page,
    "blacephalon-historic",
    "砰头小丑",
    "10-blacephalon-historic",
  );
  const adpz = await importList(page, "adpz-historic", "ADPZ", "11-adpz-historic");
  await page.getByTestId("nav-play").click();
  await page.getByTestId("mode-tab-solo_mirror").click();
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-standard").click();
  await expect(blacephalon).toHaveAttribute("data-deck-legal", "false");
  await expect(adpz).toHaveAttribute("data-deck-legal", "false");
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-" + era).click();
  await expect(blacephalon).toHaveAttribute("data-deck-legal", "true");
  await expect(adpz).toHaveAttribute("data-deck-legal", "true");
  await blacephalon.click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile) await page.getByRole("button", { name: "关闭卡组详情" }).click();
  await adpz.click();
  const launch = page.getByTestId("launch-match-btn");
  await expect(launch).toHaveText("开始双边试牌");
  await launch.click();
  await completePreMatchToBattle(page, true);
  await expectFx(page, "deal");
  await expectFx(page, "opening", { where: "self:0" });
  await expectFx(page, "opening", { where: "opp:0" });
  await captureBattle(page, "opening");

  const battle = page.getByTestId("battle-screen");
  const hand = page.getByTestId("player-hand");
  const handCard = (name: string) => hand.locator(`[data-card-name="${name}"]`);
  const selectHand = (name: string) =>
    hand.locator(`.opd-playable-glow[data-card-name="${name}"]`).first().click();
  const field = (slot: number) => page.locator(`[data-field-slot="${slot}"]`);
  const fieldCard = (slot: number, name: string) =>
    field(slot).locator(`[data-card-name="${name}"]`);
  const target = (slot: number) => submit(page, field(slot).locator(".opd-target-pulse").first());
  const play = async (name: string) => {
    await selectHand(name);
    await submit(
      page,
      page
        .locator('[data-testid^="action-play-"]:visible, [data-testid="frosted-drop-zone"]:visible')
        .first(),
    );
  };
  const search = page.getByTestId("deck-search-modal");
  const searchCard = (name: string) =>
    search.locator(`.search-card-tile [data-card-name="${name}"]`).first();
  const searchConfirm = search.getByTestId("deck-search-confirm-btn");
  const pass = () => submit(page, page.getByTestId("pass-turn-btn"));
  const expectTurn = async (turn: number, seat: "A" | "B") => {
    await expect(battle).toHaveAttribute("data-battle-current", seat);
    await expect(battle).toHaveAttribute("data-battle-turn", String(turn));
  };

  // Seat A puts the Prism Star Stadium into play but has no Fire Energy yet.
  await expectTurn(1, "A");
  await expect(fieldCard(0, "砰头小丑")).toBeVisible();
  await play("火力工厂◇");
  await expectFx(page, "stadium");
  await expect(page.getByRole("button", { name: "查看竞技场 · 火力工厂◇" })).toBeVisible();
  await expect(page.getByTestId("use-stadium-btn")).toHaveCount(0);
  await pass();

  // Seat B uses Stellar Wish with Escape Board already attached. Its pending
  // private search must survive reload, and only the chosen Trainer is taken.
  await expectTurn(2, "B");
  await expectFx(page, "turn");
  await expect(page.locator(".own")).toHaveAttribute("data-turn-owner", "active");
  await expect(page.locator(".opponent")).toHaveAttribute("data-turn-owner", "inactive");
  await expect(fieldCard(0, "基拉祈")).toBeVisible();
  await selectHand("逃脱滑板");
  await target(0);
  await expectFx(page, "tool", { where: "self:0" });
  await expect(page.getByTestId("tool-peek-self-0")).toHaveAttribute(
    "data-card-print-id",
    "cn:229",
  );
  await fieldCard(0, "基拉祈").click();
  const actionRows = page.getByTestId("field-action-popover").locator(".popover-act-btn");
  await expect(actionRows.first()).toContainText("许愿星");
  await submit(page, page.getByTestId("ability-btn-F0825"));
  await expectFx(page, "ability", { where: "self:0" });
  await expect(search).toHaveAttribute("data-filter", "look_trainer");
  await expect(searchCard("先机球")).toBeVisible();
  await page.reload();
  await expectTurn(2, "B");
  await expect(search).toHaveAttribute("data-filter", "look_trainer");
  await searchCard("先机球").click();
  await submit(page, searchConfirm);
  await expect(search).toBeHidden();
  await expect(handCard("先机球")).toHaveCount(1);
  await expect(fieldCard(0, "基拉祈")).toHaveClass(/cond-sleep/);
  await expectFx(page, "status", { where: "self:0" });
  await expect(page.getByTestId("ability-used-badge-self-0")).toBeVisible();

  // Pay Quick Ball with only one card, then search a TAG TEAM Pokémon from
  // the actual deck. Bench it and attach Metal before retreating while asleep.
  await play("先机球");
  const cost = page.getByTestId("hand-discard-tray");
  await expect(cost).toContainText("弃置手牌（费用）");
  await cost.locator('[data-card-name="基本钢能量"]').first().click();
  await submit(page, cost.getByTestId("hand-tray-confirm-btn"));
  await expectFx(page, "trainer", { from: "self:hand", where: "center" });
  await expectFx(page, "discard", { from: "self:hand", where: "self:discard" });
  await expect(searchCard(god)).toBeVisible();
  await searchCard(god).click();
  await submit(page, searchConfirm);
  await expect(handCard(god)).toBeVisible();
  await expectFx(page, "shuffle", { where: "self:deck" });
  await expectFx(page, "discard", { from: "center", where: "self:discard" });
  await captureBattle(page, "shuffle");
  await play(god);
  await expect(fieldCard(1, god)).toBeVisible();
  await expectFx(page, "enter", { where: "self:1" });
  await selectHand("基本钢能量");
  await target(1);
  await expectFx(page, "energy", { where: "self:1" });
  await captureBattle(page, "energy");
  await fieldCard(0, "基拉祈").click();
  await expect(actionRows.first()).toContainText("本回合已用");
  await expect(actionRows.first()).toBeDisabled();
  await expect(page.getByTestId("retreat-btn")).toBeEnabled();
  await expect(page.getByTestId("retreat-btn")).toContainText("免费");
  await page.getByTestId("retreat-btn").click();
  await watchSwap(page);
  await target(1);
  await expect(fieldCard(0, god)).toBeVisible();
  await expectFx(page, "move", { where: "self:0", duration: 420, curved: true });
  await expectFx(page, "move", { where: "self:1", duration: 420, curved: true });
  await captureBattle(page, "retreat");
  await expect(fieldCard(1, "基拉祈")).not.toHaveClass(/cond-sleep/);
  await expect(page.getByTestId("ability-used-badge-self-1")).toBeVisible();
  await expect(page.getByTestId("ability-used-badge-self-0")).toHaveCount(0);
  await fieldCard(0, god).click();
  await submit(page, page.getByTestId("attack-btn-E0783"));
  await expectTurn(3, "A");
  await expectFx(page, "cast", { where: "opp:0" });
  await expectNoImpact(page);
  await captureBattle(page, "cast");
  if (isMobile) {
    const clearance = await page.locator(".mobile-players").evaluate((header) => {
      const bounds = (selector: string) => header.querySelector(selector)!.getBoundingClientRect();
      return bounds(".battle-tool-icon-btn").left - bounds('[data-timer-side="opp"]').right;
    });
    expect(clearance).toBeGreaterThan(0);
  }
  // GX declared with only Metal: it does not damage the opponent immediately.
  await expect(fieldCard(0, "砰头小丑")).toBeVisible();
  await expect(field(0).getByTestId("damage-counter")).toHaveCount(0);
  await pass();
  await expectTurn(4, "B");
  await expect(page.getByTestId("ability-used-badge-self-1")).toHaveCount(0);
  await expect(fieldCard(0, god)).toBeVisible();
  await fieldCard(0, god).click();
  await expect(page.getByTestId("attack-btn-E0783")).not.toBeEnabled();
  await pass();

  // Seat A now has Fire Energy. Blazer exposes a prize rather than taking it.
  // At this seed slot 0 is a non-Energy Dubwool V, so damage is exactly 10.
  await expectTurn(5, "A");
  if (isMobile) await setFastMotion(page);
  await selectHand("基本火能量");
  await target(0);
  await fieldCard(0, "砰头小丑").click();
  await submit(page, page.getByTestId("attack-btn-E3861"));
  const prizes = page.getByTestId("prize-picker-modal");
  await expect(prizes).toContainText("公开一张反面奖赏卡");
  await expect(prizes.locator("[data-card-print-id]")).toHaveCount(0);
  await expectFx(page, "charge", { where: "self:0" });
  await expectNoImpact(page);
  await captureBattle(page, "prize-prompt");
  await page.reload();
  await expect(prizes).toContainText("公开一张反面奖赏卡");
  await expectNoImpact(page);
  await submit(page, page.getByTestId("prize-slot-btn-0"));
  await expectTurn(6, "B");
  await expectFx(page, "opd-attack-lunge-down", { where: "opp:0", duration: isMobile ? 180 : 400 });
  await expectFx(page, "opd-hit-shake", { where: "self:0", delay: isMobile ? 63 : 140 });
  await expectPrizeInPlace(page);
  await captureBattle(page, "impact");
  await expect(field(0).getByTestId("damage-counter")).toHaveText("-10");
  const revealed = page.locator(".opponent .table-prizes .prize-slot [data-card-name='毛毛角羊V']");
  await expect(revealed).toBeVisible();
  await expect(page.locator(".opponent .table-prizes")).toHaveAttribute("data-count", "6");
  await page.reload();
  await expectTurn(6, "B");
  await expect(revealed).toBeVisible();
  await expect(field(0).getByTestId("damage-counter")).toHaveText("-10");
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await checkPlaymats(page);
  if (isMobile) await checkTouchFlights(page, pass);
});
