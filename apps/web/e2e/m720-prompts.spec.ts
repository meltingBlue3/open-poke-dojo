import { expect, type Page, type TestInfo } from "@playwright/test";
import { playCard, releaseTest, startSoloMirror, submit } from "./release-fixture";

async function applyToActive(page: Page, print: string) {
  await page
    .getByTestId("player-hand")
    .locator('.opd-playable-glow[data-card-print-id="' + print + '"]')
    .first()
    .click();
  await submit(page, page.locator('[data-field-slot="0"] .opd-target-pulse').first());
}

async function inspect(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const prefix = process.env.OPD_BATTLE_CAPTURE;
  if (prefix)
    await page.screenshot({ path: prefix + "-" + info.project.name + "-" + name + ".png" });
}

// A opens with Seedot, both evolutions and Grass. Only B plays to the Bench.
releaseTest(21971)(
  "opponent bench selection keeps three in play",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    await startSoloMirror(
      page,
      releaseUrl,
      isMobile,
      {
        name: "Bench selection",
        format: "standard",
        cards: [
          ...["cn:16176", "cn:16177", "cn:16178", "cn:11203", "cn:11220"].map((printId) => ({
            printId,
            count: 4,
          })),
          { printId: "cn:10", count: 40 },
        ],
      },
      "Bench",
    );
    const battle = page.getByTestId("battle-screen");
    const pass = async (next: string) => {
      await submit(page, page.getByTestId("pass-turn-btn"));
      await expect(battle).toHaveAttribute("data-battle-current", next);
    };
    await applyToActive(page, "cn:10");
    await pass("B");
    for (const print of ["cn:11203", "cn:11220", "cn:16176", "cn:16176"])
      await playCard(page, print);
    await pass("A");
    await applyToActive(page, "cn:16177");
    await pass("B");
    await pass("A");
    await applyToActive(page, "cn:16178");
    await page.locator('[data-field-slot="0"] [data-card-print-id="cn:16178"]').click();
    await submit(page, page.getByTestId("attack-btn-E1405"));
    const banner = page.getByTestId("board-prompt-banner");
    await expect(banner).toContainText("保留对手 3 只备战");
    const before = await battle.boundingBox();
    const confirm = banner.getByRole("button", { name: "确认目标" });
    const click = (slot: number) =>
      page
        .locator('[data-board-owner="opp"][data-board-slot="' + slot + '"] [data-card-print-id]')
        .first()
        .click();
    await click(2);
    await click(1);
    await expect(confirm).toBeDisabled();
    await click(3);
    await expect(confirm).toBeEnabled();
    await click(1);
    await expect(confirm).toBeDisabled();
    await click(4);
    await expect(page.getByTestId("field-tag-opp-4")).toContainText("#3");
    expect(await battle.boundingBox()).toEqual(before);
    await inspect(page, info, "bench");
    await submit(page, confirm);
    await expect(banner).toBeHidden();
    await expect(battle).toHaveAttribute("data-battle-current", "B");
    await expect(page.locator('[data-field-slot]:not([data-field-slot="0"])')).toHaveCount(3);
    await expect(
      page.locator('[data-field-slot="1"] [data-card-print-id="cn:11220"]'),
    ).toBeVisible();
  },
);

releaseTest(14)(
  "turn-end order labels follow their effects after moving",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    await startSoloMirror(
      page,
      releaseUrl,
      isMobile,
      {
        name: "End order",
        format: "standard",
        cards: [
          { printId: "cn:15668", count: 4 },
          { printId: "cn:17565", count: 4 },
          { printId: "cn:10", count: 52 },
        ],
      },
      "Order",
    );
    await applyToActive(page, "cn:17565");
    const battle = page.getByTestId("battle-screen");
    const before = await battle.boundingBox();
    await submit(page, page.getByTestId("pass-turn-btn"));
    const modal = page.getByTestId("generic-prompt-modal");
    const rows = modal.locator(".prompt-order-row");
    await expect(rows.first()).toContainText("雄伟牙ex");
    await expect(rows.first()).toContainText("摇晃击溃");
    await rows.first().getByRole("button", { name: "下移" }).click();
    await expect(rows.first()).toContainText("力之沙漏");
    await expect(rows.last()).toContainText("摇晃击溃");
    await expect(modal).not.toContainText("效果分支");
    expect(await battle.boundingBox()).toEqual(before);
    expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await inspect(page, info, "order");
    await submit(page, modal.getByRole("button", { name: "确认结算顺序" }));
    await expect(battle).toHaveAttribute("data-battle-current", "B");
  },
);

releaseTest(70)(
  "optional ability prompt and danger concede dialog enforce action hierarchy",
  async ({ page, releaseUrl, isMobile }, info) => {
    info.setTimeout(120_000);
    await startSoloMirror(
      page,
      releaseUrl,
      isMobile,
      {
        name: "Optional ability",
        format: "standard",
        cards: [
          { printId: "cn:11203", count: 4 },
          { printId: "cn:16285", count: 4 },
          { printId: "cn:10", count: 52 },
        ],
      },
      "Ability",
    );
    const battle = page.getByTestId("battle-screen");
    const before = await battle.boundingBox();
    await playCard(page, "cn:16285");

    const modal = page.getByTestId("generic-prompt-modal");
    await expect(modal).toBeVisible();
    await expect(modal).not.toContainText("选择结算选项");
    const source = modal.getByTestId("prompt-source-card");
    await expect(source).toBeVisible();
    await expect(source).toContainText("螺钉地鼠");
    await expect(source).toContainText("特性 · 拼命挖");

    const decisionGroup = modal.locator('[data-decision-mode="confirm"]');
    await expect(decisionGroup).toBeVisible();
    const decisionBtns = decisionGroup.getByRole("button");
    await expect(decisionBtns).toHaveCount(2);
    await expect(decisionBtns.nth(0)).toHaveAttribute("data-action-intent", "primary");
    await expect(decisionBtns.nth(1)).toHaveAttribute("data-action-intent", "ghost");
    expect(await battle.boundingBox()).toEqual(before);
    expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await inspect(page, info, "optional-ability");

    await submit(page, decisionBtns.nth(1));
    await expect(modal).toBeHidden();
    await expect(
      page.locator('[data-field-slot="1"] [data-card-print-id="cn:16285"]'),
    ).toBeVisible();

    await page.getByTestId("concede-btn").click();
    const concedeDialog = page.getByRole("dialog", { name: "确认投降？" });
    await expect(concedeDialog).toBeVisible();
    const confirmBtn = concedeDialog.getByTestId("confirm-battle-action");
    const cancelBtn = concedeDialog.getByRole("button", { name: "取消", exact: true });
    await expect(confirmBtn).toHaveAttribute("data-intent", "danger");
    await expect(cancelBtn).toHaveAttribute("data-intent", "secondary");
    expect(await battle.boundingBox()).toEqual(before);
    expect(await concedeDialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await inspect(page, info, "concede-danger");

    await cancelBtn.click();
    await expect(concedeDialog).toBeHidden();
    await expect(battle).toHaveAttribute("data-battle-current", "A");
  },
);
