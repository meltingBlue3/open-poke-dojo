import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { completePreMatchToBattle } from "./board";

const era = "era-tag-team-cde";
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
  for (const format of ["standard", "era-csv3c"]) {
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
  expect(result.cards.reduce((sum: number, card: { count: number }) => sum + card.count, 0)).toBe(
    60,
  );
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  await page.getByTestId("builder-back-btn").click();
  return page.getByTestId("lobby-deck-" + result.id);
}

test("historic TAG TEAM decks import, search, refresh a pending choice, and pay additional supporter cost", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(120_000);
  // The package-server seed 232262 also deals Tag Call to Dark Mewtwo and
  // Fog Crystal to Shadow Rider's first draw. We use the unmodified saved lists.
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("联手练习");
  await page.getByTestId("onboard-finish-btn").click();
  await page.getByTestId("nav-decks").click();
  const dark = await importList(page, "dark-mewtwo-historic", "恶超梦", "08-dark-mewtwo-historic");
  const shadow = await importList(
    page,
    "shadow-rider-historic",
    "黑马",
    "09-shadow-rider-historic",
  );
  await page.getByTestId("nav-play").click();
  await page.getByTestId("mode-tab-solo_mirror").click();
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-" + era).click();
  await expect(dark).toHaveAttribute("data-deck-legal", "true");
  await expect(shadow).toHaveAttribute("data-deck-legal", "true");
  await dark.click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile) await page.getByRole("button", { name: "关闭卡组详情" }).click();
  await shadow.click();
  const launch = page.getByTestId("launch-match-btn");
  await expect(launch).toHaveText("开始双边试牌");
  await launch.click();
  await completePreMatchToBattle(page, true);

  const battle = page.getByTestId("battle-screen");
  const hand = page.getByTestId("player-hand");
  const handCard = (name: string) => hand.locator(`[data-card-name="${name}"]`);
  const search = page.getByTestId("deck-search-modal");
  const searchConfirm = search.getByTestId("deck-search-confirm-btn");
  const searchCard = (name: string) =>
    search.locator(`.search-card-tile [data-card-name="${name}"]`).first();
  const activeCard = () => page.locator('[data-field-slot="0"] [data-card-name]').first();
  const pass = () => submit(page, page.getByTestId("pass-turn-btn"));
  const play = async (name: string) => {
    await hand.locator(`.opd-playable-glow[data-card-name="${name}"]`).first().click();
    await submit(
      page,
      page
        .locator('[data-testid^="action-play-"]:visible, [data-testid="frosted-drop-zone"]:visible')
        .first(),
    );
  };

  // Seat A searches both kinds of TAG TEAM card. Refresh from the committed
  // outstanding private prompt, then choose a Pokémon and a Supporter.
  await expect(battle).toHaveAttribute("data-battle-turn", "1");
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await expect(activeCard()).toHaveAttribute("data-card-name", "超级勾魂眼&班基拉斯GX");
  await play("联手呼唤");
  await expect(search).toHaveAttribute("data-filter", "tag_team");
  await expect(search).toContainText("联手宝可梦或联手支援者");
  await expect(searchCard("甲贺忍蛙&索罗亚克GX")).toBeVisible();
  await expect(searchCard("竹兰&嘉德丽雅")).toBeVisible();
  await expect(
    search.locator('.prompt-readonly-section [data-card-name="基本恶能量"]').first(),
  ).toBeAttached();
  await page.reload();
  await expect(search).toHaveAttribute("data-filter", "tag_team");
  await expect(battle).toHaveAttribute("data-battle-turn", "1");
  await searchCard("甲贺忍蛙&索罗亚克GX").click();
  await searchCard("竹兰&嘉德丽雅").click();
  await expect(search).toContainText("已选 2 张");
  await submit(page, searchConfirm);
  await expect(search).toBeHidden();
  await expect(handCard("甲贺忍蛙&索罗亚克GX")).toHaveCount(1);
  await expect(handCard("竹兰&嘉德丽雅")).toHaveCount(1);
  await pass();

  // Seat B uses Fog Crystal to retrieve a basic Psychic Pokémon: an independent
  // historical effect and correct swapped solo-mirror player perspective.
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await expect(battle).toHaveAttribute("data-battle-turn", "2");
  await expect(activeCard()).toHaveAttribute("data-card-name", "苍响V");
  await play("雾之水晶");
  await expect(search).toHaveAttribute("data-filter", "basic_pokemon_or_energy");
  await expect(search).toContainText("选择基础宝可梦或基本能量");
  await searchCard("黑马蕾冠王V").click();
  await submit(page, searchConfirm);
  await expect(handCard("黑马蕾冠王V")).toHaveCount(1);
  await pass();

  // No Supporter is in A's discard. Cynthia & Caitlin is playable only by paying
  // the optional fee; option value 1 must therefore read as pay even at index 0.
  await expect(battle).toHaveAttribute("data-battle-turn", "3");
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await play("竹兰&嘉德丽雅");
  const optional = page.getByTestId("generic-prompt-modal");
  await expect(optional).toContainText("当前只能执行追加效果");
  await expect(optional.getByRole("button", { name: "不支付额外费用", exact: true })).toHaveCount(
    0,
  );
  await submit(page, optional.getByRole("button", { name: "支付额外费用", exact: true }));
  const cost = page.getByTestId("hand-discard-tray");
  await expect(cost).toContainText("弃置手牌（费用）");
  await page.reload();
  await expect(cost).toContainText("弃置手牌（费用）");
  await cost.locator('[data-card-name="玛奥&水莲"]').click();
  await submit(page, cost.getByTestId("hand-tray-confirm-btn"));
  await expect(cost).toBeHidden();
  await expect(search).toBeHidden();
  await expect(handCard("玛奥&水莲")).toHaveCount(0);
  await expect(handCard("竹兰&嘉德丽雅")).toHaveCount(0);
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
