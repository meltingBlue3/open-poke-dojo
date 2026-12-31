import { expect, type Page } from "@playwright/test";
export async function completePreMatchToBattle(
  page: Page,
  soloMirror: boolean,
  declineBonus = false,
  inspectOpening?: () => Promise<void>,
) {
  for (let step = 0; step < 30; step += 1) {
    const battleVisible = await page
      .getByTestId("battle-screen")
      .isVisible()
      .catch(() => false);
    if (battleVisible) return;

    const rpsVisible = await page
      .getByTestId("rps-rock-btn")
      .isVisible()
      .catch(() => false);
    if (rpsVisible) {
      await page
        .getByTestId("rps-rock-btn")
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await page.waitForTimeout(180);
      continue;
    }

    const orderVisible = await page
      .getByTestId("choose-first-btn")
      .isVisible()
      .catch(() => false);
    if (orderVisible) {
      await page
        .getByTestId("choose-first-btn")
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await page.waitForTimeout(180);
      continue;
    }

    const bonusVisible = await page
      .getByTestId("confirm-bonus-btn")
      .isVisible()
      .catch(() => false);
    if (bonusVisible) {
      if (declineBonus) await page.getByRole("button", { name: "0", exact: true }).click();
      await page
        .getByTestId("confirm-bonus-btn")
        .click({ timeout: 2000 })
        .catch(() => undefined);
      await page.waitForTimeout(180);
      continue;
    }

    const placementVisible = await page
      .getByTestId("prematch-placement-panel")
      .isVisible()
      .catch(() => false);
    if (placementVisible) {
      if (
        inspectOpening &&
        (await page.getByRole("group", { name: "重抽前已公开的手牌" }).isVisible())
      ) {
        await inspectOpening();
        inspectOpening = undefined;
      }
      const confirmBtn = page.getByTestId("confirm-placement-btn");
      if (await confirmBtn.isDisabled().catch(() => false)) {
        const playableCard = page
          .getByTestId("prematch-hand")
          .locator(".opd-playable-glow")
          .first();
        await playableCard.click({ timeout: 2000 }).catch(() => undefined);
      }
      if (await confirmBtn.isEnabled().catch(() => false)) {
        await confirmBtn.click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(180);
      }
      continue;
    }

    if (soloMirror) {
      const switchBtn = page.getByTestId("switch-to-pending-seat-btn");
      if (await switchBtn.isVisible().catch(() => false)) {
        await switchBtn.click();
        continue;
      }
    }

    await page.waitForTimeout(180);
  }
  await expect(page.getByTestId("battle-screen")).toBeVisible();
}
