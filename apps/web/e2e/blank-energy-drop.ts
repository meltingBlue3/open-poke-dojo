import { expect, type Page } from "@playwright/test";
import { captureBattle } from "./battle-motion";

// Seed 23: each player has exactly one Pokémon in play; every remaining hand card is Basic Energy.
export async function checkBlankEnergyDrop(page: Page, mobile: boolean) {
  const hand = page.getByTestId("player-hand").locator("[data-card-print-id]");
  const source = hand.filter({ visible: true }).first();
  const ref = await source.getAttribute("data-card-print-id");
  await expect(source).toHaveClass(/opd-playable-glow/);
  const count = await hand.count(),
    rect = (await source.boundingBox())!;
  const origin = { x: rect.x + 8, y: rect.y + 22 };
  const target = await page.locator(".table-half.own").evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let y = r.top + 5; y < r.bottom - 6; y += 8)
      for (let x = r.left + 5; x < r.right - 6; x += 8) {
        const hit = document.elementFromPoint(x, y);
        if (hit === el) return { x, y };
      }
    throw Error("No blank board point");
  });
  let commands = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/commands")) commands++;
  });
  if (mobile) {
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [origin] });
    for (let i = 1; i <= 8; i++)
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: origin.x + ((target.x - origin.x) * i) / 8,
            y: origin.y + ((target.y - origin.y) * i) / 8,
          },
        ],
      });
    await expect(page.getByTestId("drag-preview")).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 10 });
    await expect(page.getByTestId("drag-preview")).toBeVisible();
    await page.mouse.up();
  }
  await expect(page.getByTestId("drag-preview")).toHaveCount(0);
  await expect(hand).toHaveCount(count);
  await expect(source).toHaveAttribute("data-card-print-id", ref!);
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
  expect(commands).toBe(0);
  await captureBattle(page, "blank-energy-drop");
}
