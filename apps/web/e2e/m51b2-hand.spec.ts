import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import { playCard, releaseTest, startSoloMirror, submit } from "./release-fixture";

const format = "era-csve1c2";
const deck = {
  name: "Choice integration",
  format,
  cards: [
    { printId: "cn:13094", count: 4 },
    { printId: "cn:13126", count: 4 },
    { printId: "cn:13100", count: 4 },
    { printId: "cn:12655", count: 48 },
  ],
};

// Seed 23 gives A two Serena and B a V to bench, from a real shuffled deck.
const test = releaseTest(23);

async function fitViewport(page: Page, locator: Locator) {
  const rect = await locator.boundingBox();
  const viewport = page.viewportSize()!;
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(-1);
  expect(rect!.y).toBeGreaterThanOrEqual(-1);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("Serena's real mutually exclusive branches and ranged discard render and resolve", async ({
  page,
  releaseUrl,
  isMobile,
}, info) => {
  test.setTimeout(120_000);
  await startSoloMirror(page, releaseUrl, isMobile, deck, "Choice");
  const battle = page.getByTestId("battle-screen");
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await playCard(page, "cn:13100");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  const before = await battle.boundingBox();
  const shot = (name: string) =>
    fileURLToPath(
      new URL(
        "../../../test-results/ui-inspect/m51b2/" + info.project.name + "-hand-" + name + ".png",
        import.meta.url,
      ),
    );

  await playCard(page, "cn:13126");
  const choice = page.getByTestId("generic-prompt-modal");
  const buttons = choice.locator(".prompt-option-btn");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.nth(0)).toHaveText("选项 1");
  await expect(buttons.nth(1)).toHaveText("选项 2");
  await fitViewport(page, choice.locator(".generic-dialog"));
  expect(await battle.boundingBox()).toEqual(before);
  await page.screenshot({ path: shot("branches") });
  await submit(page, buttons.nth(0));
  const tray = page.getByTestId("hand-discard-tray");
  await expect(tray).toBeVisible();
  const confirm = tray.getByTestId("hand-tray-confirm-btn");
  await expect(confirm).toBeDisabled();
  await tray.locator('[data-card-print-id="cn:12655"]').first().click();
  await expect(confirm).toBeEnabled();
  await fitViewport(page, tray);
  expect(await battle.boundingBox()).toEqual(before);
  await page.screenshot({ path: shot("range") });
  await submit(page, confirm);
  await expect(tray).toBeHidden();

  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await playCard(page, "cn:13126");
  await expect(buttons).toHaveCount(2);
  await submit(page, buttons.nth(1));
  const target = page
    .locator('[data-testid="battle-screen"] [data-card-print-id="cn:13100"].opd-target-pulse')
    .first();
  await expect(target).toBeVisible();
  await submit(page, target);
  await expect(choice).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
