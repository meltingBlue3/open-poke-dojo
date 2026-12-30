import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { releaseTest, startSoloMirror, submit } from "./release-fixture";

const deck = {
  name: "Deck reorder integration",
  format: "era-cs1.5c",
  cards: [
    { printId: "cn:5186", count: 4 },
    { printId: "cn:5187", count: 4 },
    { printId: "cn:5188", count: 4 },
    { printId: "cn:14", count: 48 },
  ],
};
// Both players have a basic; A starts with the first and second evolutions.
// B's three visible top cards are distinct after the first two draws.
const test = releaseTest(41);

test("private deck reorder displays cards, permits zoom and submits a new deck order", async ({
  page,
  releaseUrl,
  isMobile,
}, info) => {
  test.setTimeout(120_000);
  await startSoloMirror(page, releaseUrl, isMobile, deck, "Reorder");
  const battle = page.getByTestId("battle-screen");
  const hand = page.getByTestId("player-hand");
  const field = page.locator('[data-field-slot="0"]');
  const pass = () => submit(page, page.getByTestId("pass-turn-btn"));
  const round = async () => {
    await expect(battle).toHaveAttribute("data-battle-current", "A");
    await pass();
    await expect(battle).toHaveAttribute("data-battle-current", "B");
    await pass();
  };
  const evolve = async (print: string) => {
    await hand
      .locator('.opd-playable-glow[data-card-print-id="' + print + '"]')
      .first()
      .click();
    await submit(page, field.locator(".opd-target-pulse").first());
    await expect(field.locator('[data-card-print-id="' + print + '"]')).toBeVisible();
  };
  await round();
  await evolve("cn:5187");
  await round();
  await evolve("cn:5188");
  const before = await battle.boundingBox();
  await field.locator('[data-card-print-id="cn:5188"]').click();
  await submit(page, page.getByTestId("ability-btn-F0453"));
  const modal = page.getByTestId("generic-prompt-modal");
  await expect(modal).toContainText("重排牌库顶");
  const cards = modal.locator("[data-card-print-id]");
  await expect(cards).toHaveCount(3);
  const first = await cards.first().getAttribute("data-card-print-id");
  const second = await cards.nth(1).getAttribute("data-card-print-id");
  expect(first).not.toBe(second);
  await modal.getByRole("button", { name: "下移" }).first().click();
  await expect(cards.first()).toHaveAttribute("data-card-print-id", second!);
  await expect(cards.nth(1)).toHaveAttribute("data-card-print-id", first!);
  const panel = modal.locator(".generic-dialog");
  const rect = await panel.boundingBox();
  expect(rect).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(rect!.x).toBeGreaterThanOrEqual(0);
  expect(rect!.y).toBeGreaterThanOrEqual(0);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await battle.boundingBox()).toEqual(before);
  const shot = (name: string) =>
    fileURLToPath(
      new URL(
        "../../../test-results/ui-inspect/m52c2/" + info.project.name + "-" + name + ".png",
        import.meta.url,
      ),
    );
  await page.screenshot({ path: shot("reorder") });
  await modal.getByRole("button", { name: "放大概览" }).first().click();
  await expect(page.getByRole("button", { name: "关闭卡图预览" })).toBeVisible();
  await page.getByRole("button", { name: "关闭卡图预览" }).click();
  await expect(cards.first()).toHaveAttribute("data-card-print-id", second!);
  await page.screenshot({ path: shot("reorder-after-zoom") });
  await submit(page, modal.getByRole("button", { name: "确认牌库顺序" }));
  await expect(modal).toBeHidden();
  await pass();
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  // The second card was moved to the top: after passing, B draws it.
  await expect(hand.locator('[data-card-print-id="' + second + '"]').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
