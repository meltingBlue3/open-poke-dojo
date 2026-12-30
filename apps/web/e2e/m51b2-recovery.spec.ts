import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { playCard, releaseTest, startSoloMirror, submit } from "./release-fixture";

const format = "era-csve1c2";
const deck = {
  name: "Recovery integration",
  format,
  cards: [
    { printId: "cn:13103", count: 4 },
    { printId: "cn:13125", count: 4 },
    { printId: "cn:12656", count: 52 },
  ],
};

// Seed 23 gives A two copies of Chuck plus eligible payment cards.
const test = releaseTest(23);

test("discard inspector exposes only available recovery, and private payment survives reload", async ({
  page,
  releaseUrl,
  isMobile,
}, info) => {
  test.setTimeout(120_000);
  await startSoloMirror(page, releaseUrl, isMobile, deck, "Recovery");
  const battle = page.getByTestId("battle-screen");
  await expect(battle).toHaveAttribute("data-battle-current", "A");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "B");
  await submit(page, page.getByTestId("pass-turn-btn"));
  await expect(battle).toHaveAttribute("data-battle-current", "A");

  const hand = page.getByTestId("player-hand");
  const chuck = hand.locator('[data-card-print-id="cn:13125"]');
  await expect(chuck).toHaveCount(2);
  await playCard(page, "cn:13125");
  await expect(chuck).toHaveCount(1);

  const before = await battle.boundingBox();
  await page.getByTestId("self-discard-btn").click();
  const recover = page.getByTestId("discard-recovery-0");
  await expect(recover).toBeVisible();
  expect(await battle.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const shot = (name: string) =>
    process.env.OPD_BATTLE_CAPTURE
      ? process.env.OPD_BATTLE_CAPTURE + "-" + info.project.name + "-" + name + ".png"
      : fileURLToPath(
          new URL(
            "../../../test-results/ui-inspect/m51b2/" + info.project.name + "-" + name + ".png",
            import.meta.url,
          ),
        );
  await page.screenshot({ path: shot("discard-recovery") });
  await submit(page, recover);

  const tray = page.getByTestId("hand-discard-tray");
  await expect(tray).toBeVisible();
  await page.reload();
  await expect(tray).toBeVisible();
  // The other copy remains in the tray but is not selectable.
  const same = tray.locator('[data-card-print-id="cn:13125"]');
  await expect(same).toHaveCount(1);
  const costs = tray.locator('[data-card-print-id="cn:12656"]');
  await costs.first().click();
  await expect(tray.getByTestId("hand-tray-confirm-btn")).toBeDisabled();
  await costs.nth(1).click();
  await expect(tray.getByTestId("hand-tray-confirm-btn")).toBeEnabled();
  await page.screenshot({ path: shot("discard-payment") });
  await submit(page, tray.getByTestId("hand-tray-confirm-btn"));
  await expect(chuck).toHaveCount(2);
  await expect(tray).toBeHidden();
  await expect(hand.locator('.opd-playable-glow[data-card-print-id="cn:13125"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
