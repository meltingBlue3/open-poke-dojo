import { readFileSync } from "node:fs";
import { expect, test, type Page, type Locator } from "@playwright/test";
import { registerTrainer } from "./auth";
import { completePreMatchToBattle } from "./board";
import { captureBattle, expectFx, watchBattleMotion } from "./battle-motion";

test.use({ baseURL: "http://127.0.0.1:4175" });
async function submit(page: Page, button: Locator) {
  const command = page.waitForResponse((r) => r.url().includes("/commands?as="));
  await button.click();
  const response = await command;
  expect(response.ok()).toBe(true);
  expect((await response.json()).status).toBe("accepted");
}
async function play(page: Page, name: string) {
  const hand = page.getByTestId("player-hand");
  await hand.locator(`.opd-playable-glow[data-card-name="${name}"]`).first().click();
  const action = page
    .locator('[data-testid^="action-play-"]:visible, [data-testid="frosted-drop-zone"]:visible')
    .first();
  await submit(page, action);
}
async function importList(page: Page, id: string, name: string) {
  const list = readFileSync(
    new URL(`../../../tools/card-content/test/fixtures/${id}.txt`, import.meta.url),
    "utf8",
  );
  await page.getByTestId("import-deck-open-btn").click();
  const dialog = page.getByTestId("import-deck-modal");
  await dialog.getByPlaceholder("卡组名称").fill(name);
  const picker = dialog.getByTestId("import-format-picker");
  await picker.click();
  for (const fmt of ["standard", "era-csv3c", "era-lugia-mew"]) {
    await expect(page.getByTestId(`import-format-${fmt}`)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await dialog.getByLabel("卡组代码或卡表").fill(list);
  const confirm = dialog.getByRole("button", { name: "确认导入" });
  await picker.click();
  await page.getByTestId("import-format-standard").click();
  await expect(confirm).toBeDisabled();
  await picker.click();
  await page.getByTestId("import-format-era-csv3c").click();
  await expect(dialog).toContainText("60 张");
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/decks") && r.ok(),
  );
  await confirm.click();
  const { id: deckId } = await (await saved).json();
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  await page.getByTestId("builder-back-btn").click();
  return page.getByTestId("lobby-deck-" + deckId);
}

test("CSV3C exports play across private choices, a reload and the Lost Zone", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(100_000);
  await watchBattleMotion(page);
  await registerTrainer(page, "放逐区测试员");
  await page.getByTestId("nav-decks").click();
  const lost = await importList(page, "lost-zone-box-csv3c", "Lost Zone Box");
  const gardevoir = await importList(page, "gardevoir-csv3c", "沙奈朵");
  await page.getByTestId("nav-play").click();
  await page.getByTestId("mode-tab-solo_mirror").click();
  // The first imported deck is the default, so the lobby opens in its CSV3C format.
  await expect(lost).toHaveAttribute("data-deck-legal", "true");
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-standard").click();
  await expect(lost).toHaveAttribute("data-deck-legal", "false");
  await expect(gardevoir).toHaveAttribute("data-deck-legal", "false");
  // Desktop always exposes the detail panel; phones show its launch action in a drawer.
  if (isMobile) await lost.click();
  await expect(page.getByTestId("launch-match-btn")).toBeDisabled();
  if (isMobile) await page.getByRole("button", { name: "关闭卡组详情" }).click();
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-era-csv3c").click();
  await expect(lost).toHaveAttribute("data-deck-legal", "true");
  await expect(gardevoir).toHaveAttribute("data-deck-legal", "true");
  await lost.click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile) await page.getByRole("button", { name: "关闭卡组详情" }).click();
  await gardevoir.click();
  await page.getByTestId("launch-match-btn").click();
  await completePreMatchToBattle(page, true);
  const battle = page.getByTestId("battle-screen");
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await play(page, "深钵镇");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  const active = page.locator('[data-field-slot="0"] [data-card-name="花疗环环"]').first();
  await active.click();
  await submit(page, page.getByTestId("ability-btn-F0328"));
  const strip = page.getByTestId("look-top-strip"),
    confirmTop = page.getByTestId("look-top-confirm-btn");
  await expect(strip).toContainText("放入放逐区");
  await strip.locator('[data-card-name="勾魂眼"]').click();
  await submit(page, confirmTop);
  await expect(page.getByText("放逐 1", { exact: true })).toBeVisible();
  await expectFx(page, "lost", { from: "self:deck", where: "self:lost" });
  await captureBattle(page, "lost-from-deck");

  await play(page, "阿克罗玛的实验");
  await expect(strip.locator("[data-card-print-id]")).toHaveCount(5);
  await expect(strip).toContainText("选择 3 张");
  for (const name of ["交替推车", "花疗环环"])
    await strip.locator(`[data-card-name="${name}"]`).click();
  await expect(confirmTop).toBeDisabled();
  await strip.locator('[data-card-name="放逐吸尘器"]').click();
  await expect(confirmTop).toBeEnabled();
  expect(
    await strip.locator(".look-top-panel").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await submit(page, confirmTop);
  await expect(page.getByText("放逐 3", { exact: true })).toBeVisible();

  await play(page, "洗翠的沉重球");
  const prizes = page.getByRole("dialog", { name: "查看奖赏卡" });
  await expect(prizes.locator("[data-card-print-id]")).toHaveCount(6);
  await expect(prizes.getByTestId("deck-search-confirm-btn")).toHaveText("仅重洗");
  await page.reload();
  await expect(prizes.locator("[data-card-print-id]")).toHaveCount(6);
  await prizes.locator('[data-card-name="光辉甲贺忍蛙"]').click();
  await submit(page, prizes.getByRole("button", { name: "互换并重洗" }));
  await expect(prizes).toBeHidden();
  const hand = page.getByTestId("player-hand");
  await expect(hand.locator('[data-card-name="光辉甲贺忍蛙"]')).toBeVisible();

  await hand.locator('[data-card-name="森林封印石"]').click();
  await submit(page, page.locator('[data-field-slot="0"] .opd-target-pulse').first());
  await play(page, "放逐吸尘器");
  const cost = page.getByTestId("hand-discard-tray");
  await expect(cost).toContainText("放逐手牌");
  await cost.locator('[data-card-name="幻象之门"]').first().click();
  await submit(page, cost.getByTestId("hand-tray-confirm-btn"));
  const field = page.getByTestId("deck-search-modal");
  await expect(field).toContainText("对手 · 竞技场");
  await expect(field).toContainText("我方 · 战斗场");
  await field.locator('[data-card-name="森林封印石"]').click();
  await submit(page, field.getByRole("button", { name: "放入放逐区" }));
  await expectFx(page, "lost", { from: "self:0", where: "self:lost" });
  await captureBattle(page, "lost-tool");
  await expect(page.getByText("放逐 5", { exact: true })).toBeVisible();
  const gate = hand.locator('[data-card-name="幻象之门"]');
  await expect(gate).not.toHaveClass(/opd-playable-glow/);
  await play(page, "花疗环环");
  await play(page, "交替推车");
  const guide = page.getByTestId("board-prompt-banner");
  const chooseHost = (slot: number) =>
    submit(page, page.locator(`[data-field-slot="${slot}"] .opd-target-pulse`).first());
  await chooseHost(1);
  for (const count of [6, 7]) {
    await active.click();
    await submit(page, page.getByTestId("ability-btn-F0328"));
    await strip.locator("[data-card-print-id]").first().click();
    await submit(page, confirmTop);
    await expect(page.getByText("放逐 " + count, { exact: true })).toBeVisible();
    if (count === 6) {
      await expect(gate).not.toHaveClass(/opd-playable-glow/);
      await submit(page, page.getByTestId("pass-turn-btn"));
      await expect(battle).toHaveAttribute("data-battle-current", "B");
      await submit(page, page.getByTestId("pass-turn-btn"));
      await expect(battle).toHaveAttribute("data-battle-current", "A");
    }
  }
  await play(page, "幻象之门");
  await expect(field).toContainText("每种属性最多 1 张");
  const energy = (name: string) => field.locator(`.search-card-tile [data-card-name="${name}"]`);
  const activeEnergy = (name: string) =>
    field.locator(`.search-card-tile:not([data-disabled="true"]) [data-card-name="${name}"]`);
  await energy("基本水能量").first().click();
  await expect(activeEnergy("基本水能量")).toHaveCount(1);
  await expect(
    field.locator('.search-card-tile[data-disabled="true"] [data-card-name="基本水能量"]').first(),
  ).toBeVisible();
  await captureBattle(page, "search-bucket-disabled");
  await energy("基本超能量").first().click();
  await submit(page, field.getByTestId("deck-search-confirm-btn"));
  await expect(guide).toContainText("基本水能量");
  await chooseHost(1);
  await expect(guide).toContainText("基本超能量");
  await chooseHost(0);
  await expect(guide).toBeHidden();
  await expectFx(page, "energy", { where: "self:1" });
  await expectFx(page, "energy", { where: "self:0" });
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
