import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { completePreMatchToBattle } from "./board";

test.use({ baseURL: "http://127.0.0.1:4176" });

async function submit(page: Page, button: Locator) {
  const command = page.waitForResponse((r) => r.url().includes("/commands?as="));
  await button.click();
  const response = await command;
  expect(response.ok()).toBe(true);
  expect((await response.json()).status).toBe("accepted");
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
  for (const fmt of [
    "standard",
    "era-csv3c",
    "era-lugia-mew",
    "era-tag-team-cde",
    "era-blacephalon-adpz-abcd",
  ]) {
    await expect(page.getByTestId(`import-format-${fmt}`)).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await dialog.getByLabel("卡组代码或卡表").fill(list);
  const confirm = dialog.getByRole("button", { name: "确认导入" });
  for (const format of ["standard", "era-csv3c"]) {
    await picker.click();
    await page.getByTestId(`import-format-${format}`).click();
    await expect(confirm).toBeDisabled();
  }
  await picker.click();
  await page.getByTestId("import-format-era-lugia-mew").click();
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

test("historic Lugia and Fusion Mew imports summon Archeops and copy a bench attack after reload", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("历史试牌员");
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  await page.getByTestId("nav-decks").click();
  const lugia = await importList(page, "lugia-vstar-historic", "洛奇亚");
  const mew = await importList(page, "fusion-mew-historic", "汇流梦幻");
  await page.getByTestId("nav-play").click();
  await page.getByTestId("mode-tab-solo_mirror").click();
  for (const format of ["standard", "era-csv3c"]) {
    await page.getByTestId("format-toggle-picker").click();
    await page.getByTestId(`format-toggle-${format}`).click();
    await expect(lugia).toHaveAttribute("data-deck-legal", "false");
    await expect(mew).toHaveAttribute("data-deck-legal", "false");
  }
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-era-lugia-mew").click();
  await expect(lugia).toHaveAttribute("data-deck-legal", "true");
  await expect(mew).toHaveAttribute("data-deck-legal", "true");
  await lugia.click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile) await page.getByRole("button", { name: "关闭卡组详情" }).click();
  await mew.click();
  const launch = page.getByTestId("launch-match-btn");
  await expect(launch).toHaveText("开始双边试牌");
  await launch.click();
  await completePreMatchToBattle(page, true);

  const battle = page.getByTestId("battle-screen");
  const hand = page.getByTestId("player-hand");
  const search = page.getByTestId("deck-search-modal");
  const searchConfirm = search.getByTestId("deck-search-confirm-btn");
  const selectHand = (name: string) =>
    hand.locator(`.opd-playable-glow[data-card-name="${name}"]`).first().click();
  const field = (slot: number) => page.locator(`[data-field-slot="${slot}"]`);
  const fieldCard = (slot: number) => field(slot).locator("[data-card-name]").first();
  const target = (slot: number) => submit(page, field(slot).locator(".opd-target-pulse").first());
  const useAbility = async (slot: number, ability: string) => {
    await fieldCard(slot).click();
    await submit(page, page.getByTestId(`ability-btn-${ability}`));
  };
  const play = async (name: string) => {
    await selectHand(name);
    await submit(
      page,
      page
        .locator('[data-testid^="action-play-"]:visible, [data-testid="frosted-drop-zone"]:visible')
        .first(),
    );
  };
  const searchCard = (name: string) =>
    search.locator(`.search-card-tile [data-card-name="${name}"]`).first();
  const pass = () => submit(page, page.getByTestId("pass-turn-btn"));

  // Turn 1, Lugia discards exactly two Archeops to pay Ultra Ball, then reloads
  // while the private search is outstanding.
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await expect(fieldCard(0)).toHaveAttribute("data-card-name", "洛奇亚V");
  await play("高级球");
  const cost = page.getByTestId("hand-discard-tray");
  await expect(cost).toContainText("弃置手牌（费用）");
  const birds = cost.locator('[data-card-name="始祖大鸟"]');
  await expect(birds).toHaveCount(2);
  const pay = cost.getByTestId("hand-tray-confirm-btn");
  await birds.first().click();
  await expect(pay).toBeDisabled();
  await birds.last().click();
  await submit(page, pay);
  await expect(search).toBeVisible();
  await page.reload();
  await expect(search).toBeVisible();
  await searchCard("洛奇亚V").click();
  await submit(page, searchConfirm);
  await expect(search).toBeHidden();
  await expect(hand.locator('[data-card-name="洛奇亚V"]')).toHaveCount(2);
  await pass();

  // Turn 2, Fusion Mew puts two distinct Fusion Pokémon on the bench and attaches
  // the first Fusion Energy to the active Mew.
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await expect(fieldCard(0)).toHaveAttribute("data-card-name", "梦幻V");
  await play("对战会员通行证");
  await searchCard("盖诺赛克特V").click();
  await searchCard("美洛耶塔").click();
  await submit(page, searchConfirm);
  await expect(fieldCard(1)).toHaveAttribute("data-card-name", "盖诺赛克特V");
  await expect(fieldCard(2)).toHaveAttribute("data-card-name", "美洛耶塔");
  await selectHand("汇流能量");
  await target(0);
  await pass();

  // Turn 3, Lugia's VSTAR power brings evolution Pokémon directly from discard.
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await selectHand("洛奇亚VSTAR");
  await target(0);
  await expect(fieldCard(0)).toHaveAttribute("data-card-name", "洛奇亚VSTAR");
  await useAbility(0, "V0032");
  await expect(search).toHaveAttribute("data-filter", "bench_from_discard");
  await search.locator('.search-card-tile [data-card-name="始祖大鸟"]').first().click();
  await search.locator('.search-card-tile [data-card-name="始祖大鸟"]').last().click();
  await submit(page, searchConfirm);
  await expect(fieldCard(1)).toHaveAttribute("data-card-name", "始祖大鸟");
  await expect(fieldCard(2)).toHaveAttribute("data-card-name", "始祖大鸟");
  await useAbility(1, "F0368");
  await expect(search).toHaveAttribute("data-filter", "attach_special_energy");
  await searchCard("强力【无】能量").click();
  await searchCard("捕获能量").click();
  await submit(page, searchConfirm);
  await target(0);
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
  await pass();

  // Turn 4, Mew VMAX learns its attack from the own bench, not the opponent.
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await selectHand("梦幻VMAX");
  await target(0);
  await expect(fieldCard(0)).toHaveAttribute("data-card-name", "梦幻VMAX");
  await selectHand("汇流能量");
  await target(0);
  await fieldCard(0).click();
  await submit(page, page.getByTestId("attack-btn-E0565"));
  const copy = page.getByTestId("copy-attack-modal");
  await expect(copy).toContainText("盖诺赛克特V");
  await expect(copy).toContainText("美洛耶塔");
  await page.reload();
  await expect(copy).toContainText("盖诺赛克特V");
  await expect(copy).toContainText("美洛耶塔");
  await submit(page, copy.getByRole("button", { name: /高科技光炮/ }));
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await expect(battle).toHaveAttribute("data-battle-turn", "5");
  await expect(field(0).getByTestId("damage-counter")).toHaveText("-210");
  await expect(
    page
      .locator('[data-board-owner="opp"][data-board-slot="0"]')
      .getByTestId("status-cannot-attack"),
  ).toBeVisible();
  // Verify distinct solo-mirror seat labels, preserved historical turn numbers, and copied attack log
  if (isMobile) {
    await page.getByTestId("mobile-battle-drawer-btn").click();
  }
  const battleLog = page.locator(isMobile ? ".mobile-sheet-log" : ".table-log").first();
  await expect(battleLog).toContainText("A·洛奇亚");
  await expect(battleLog).toContainText("B·汇流梦幻");
  await expect(battleLog).toContainText("第 1 回合");
  await expect(battleLog).toContainText("第 4 回合");
  await expect(battleLog).toContainText("高科技光炮");
  await expect(battleLog).not.toContainText("E0565");
  await expect(battleLog).not.toContainText("E1401");
  if (isMobile) {
    await page.getByTestId("mobile-battle-sheet-close").click();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  // Concede Seat A to verify canonical solo-mirror ResultScreen and server replay attack name resolution
  await page.getByTestId("concede-btn").click();
  await page.getByRole("button", { name: "确认投降" }).click();
  await expect(page.getByTestId("result-screen")).toBeVisible();
  await expect(page.getByTestId("result-title")).toContainText("汇流梦幻 胜出");
  await expect(page.getByTestId("result-screen")).toContainText("双边试牌");
  await expect(page.getByTestId("result-screen")).toContainText("A · 洛奇亚");
  await expect(page.getByTestId("result-screen")).toContainText("B · 汇流梦幻");
  await page.getByTestId("result-timeline-btn").click();
  const replayPanel = page.getByTestId("result-timeline-panel");
  await expect(replayPanel).toContainText("交错汇流");
  await expect(replayPanel).toContainText("高科技光炮");
  await expect(replayPanel).not.toContainText("E0565");
  await expect(replayPanel).not.toContainText("E1401");
});
