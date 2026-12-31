import { expect, test, type Page } from "@playwright/test";

type Playback = {
  name: string;
  where: string;
  from?: string;
  delay: number;
  duration: number;
  flips?: boolean;
  curved?: boolean;
  origin?: number[];
  end?: number[];
  viewport?: number;
  input?: string;
  targetHidden?: boolean;
  targetPending?: boolean;
};
type Probe = Window & { battlePlayback?: Playback[] };

// CSS events survive a short animation finishing between Playwright assertions.
// A navigation starts a new log, so reloading a prompt cannot hide a replay.
export async function watchBattleMotion(page: Page) {
  await page.addInitScript(() => {
    const log: Playback[] = [];
    (window as Probe).battlePlayback = log;
    document.addEventListener("animationstart", (event) => {
      const element = event.target;
      if (!(element instanceof HTMLElement)) return;
      const { fx, anchor, to, from, boardSlot, boardOwner } = element.dataset;
      const name = fx ?? event.animationName;
      if (!fx && !/^(opd-attack-|opd-hit-)/.test(name)) return;
      const css = getComputedStyle(element, event.pseudoElement || null);
      const start = from && new DOMMatrixReadOnly(css.getPropertyValue("--start"));
      const end = from && new DOMMatrixReadOnly(css.getPropertyValue("--end"));
      const handMatch = to ? /^(self|opp):hand(\d+)$/.exec(to) : null;
      let targetHidden: boolean | undefined;
      let targetPending: boolean | undefined;
      if (handMatch) {
        const half = document.querySelector(handMatch[1] === "self" ? ".own" : ".opponent");
        const handNode = half?.querySelectorAll<HTMLElement>(
          ".hand-item, .opponent-hand-cards > *, .mobile-opp-hand-cards > *",
        )[Number(handMatch[2])];
        if (handNode) {
          targetHidden = parseFloat(getComputedStyle(handNode).opacity) < 0.05;
          targetPending = handNode.dataset.fxPending === "true";
        }
      }
      log.push({
        name,
        where: anchor ?? to ?? (boardSlot ? boardOwner + ":" + boardSlot : ""),
        ...(from ? { from } : {}),
        ...(from
          ? { flips: Boolean(element.querySelector("[data-flip-face] [data-card-print-id]")) }
          : {}),
        ...(start ? { origin: [start.m41, start.m42] } : {}),
        ...(end ? { end: [end.m41, end.m42], viewport: innerWidth, input: css.pointerEvents } : {}),
        ...(targetHidden !== undefined && targetPending !== undefined
          ? { targetHidden, targetPending }
          : {}),
        delay: Math.round(parseFloat(css.animationDelay) * 1000),
        duration: Math.round(parseFloat(css.animationDuration) * 1000),
      });
    });
  });
}

export async function watchSwap(page: Page) {
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const moves = document.getAnimations().flatMap((animation) => {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof HTMLElement))
          return [];
        const { boardSlot, boardOwner } = effect.target.dataset;
        const frames = effect.getKeyframes();
        if (!boardSlot || boardOwner !== "self" || !frames[0]?.translate) return [];
        const midpoint = frames.find((frame) => frame.computedOffset === 0.5);
        const offset = (value: unknown) => String(value).split(" ").map(parseFloat);
        const [x = 0, y = 0] = offset(frames[0].translate);
        const [mx = 0, my = 0] = midpoint ? offset(midpoint.translate) : [x / 2, y / 2];
        // The mutation observer runs before the first paint. Measure the moving
        // card itself so that a doubled or missing CSS zoom is observable.
        const rect = effect.target.getBoundingClientRect();
        return [
          {
            name: "move",
            where: boardOwner + ":" + boardSlot,
            origin: [rect.x + rect.width / 2, rect.y + rect.height / 2],
            curved: Math.hypot(mx - x / 2, my - y / 2) > effect.target.offsetWidth * 0.38,
            viewport: innerWidth,
            delay: 0,
            duration: Number(effect.getTiming().duration),
          },
        ];
      });
      if (moves.length) {
        (window as Probe).battlePlayback!.push(...moves);
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector(".mat")!, {
      childList: true,
      attributes: true,
      subtree: true,
    });
  });
}

function playback(page: Page) {
  return page.evaluate(() => (window as Probe).battlePlayback ?? []);
}

export async function expectFx(page: Page, name: string, details: Partial<Playback> = {}) {
  await expect
    .poll(() => playback(page))
    .toContainEqual(expect.objectContaining({ name, ...details }));
}

export async function expectPrizeInPlace(page: Page) {
  await expectFx(page, "reveal", { flips: true });
  const reveal = (await playback(page)).find((fx) => fx.name === "reveal")!;
  expect(reveal.origin).toEqual(reveal.end);
}

export async function expectNoImpact(page: Page) {
  const log = await playback(page);
  expect(log.filter((item) => /^opd-(attack|hit)-/.test(item.name))).toEqual([]);
}

async function checkCompactCounts(page: Page) {
  const counts = page.getByTestId("collapsed-match-hud").locator(".collapsed-player-meta small");
  await expect(counts).toHaveCount(2);
  const clipped = await counts.evaluateAll((els) =>
    els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
  );
  expect(clipped).toEqual([]);
}

export async function checkPromotion(page: Page, promote: () => Promise<void>) {
  const cursor = (await playback(page)).length;
  const bench = page.locator('[data-field-slot="1"]');
  const before = await bench.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, viewport: innerWidth };
  });
  await watchSwap(page);
  await promote();
  const move = async () =>
    (await playback(page)).slice(cursor).find((f) => f.name === "move" && f.where === "self:0");
  await expect
    .poll(move)
    .toMatchObject({ viewport: before.viewport, duration: 420, curved: false });
  const [x, y] = (await move())!.origin!;
  expect(Math.hypot(x! - before.x, y! - before.y)).toBeLessThan(1);
  if (before.viewport < 960) await checkCompactCounts(page);
}

export async function captureBattle(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label).toBe(
    true,
  );
  const prefix = process.env.OPD_BATTLE_CAPTURE;
  if (prefix)
    await page.screenshot({ path: prefix + "-" + test.info().project.name + "-" + label + ".png" });
}

export async function checkPrizeTake(
  page: Page,
  submit: (click: () => Promise<void>) => Promise<void>,
) {
  await expectFx(page, "opd-attack-lunge-up", { where: "self:0", duration: 180 });
  await expectFx(page, "counter", { from: "self:0", where: "opp:1" });
  await expectFx(page, "knockout", { from: "opp:0", where: "opp:discard" });
  const modal = page.getByTestId("prize-picker-modal");
  await expect(modal).toBeVisible();
  await expect(modal.locator("[data-card-print-id]")).toHaveCount(0);
  const pick = page.getByTestId("prize-slot-btn-0");
  const center = await pick.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x + width / 2, y + height / 2];
  });
  await captureBattle(page, "knockout");
  await submit(() => pick.click());
  await expectFx(page, "prize", {
    from: "self:prize0",
    flips: true,
    duration: 396,
    targetHidden: true,
    targetPending: true,
  });
  await captureBattle(page, "prize-take");
  await expect(page.locator(".own .hand-item[data-fx-pending]")).toHaveCount(0);
  const start = (await playback(page)).find((fx) => fx.name === "prize")?.origin;
  expect(start?.[0]).toBeCloseTo(center[0]!, 0);
  expect(start?.[1]).toBeCloseTo(center[1]!, 0);
}

export async function setFastMotion(page: Page) {
  await page.getByRole("button", { name: "对战设置", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/profile") && r.request().method() === "PATCH" && r.ok(),
  );
  await dialog.getByLabel("快速动画").check();
  await saved;
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByTestId("battle-screen")).toHaveAttribute("data-anim", "fast");
}

export async function checkPlaymats(page: Page) {
  const battle = page.getByTestId("battle-screen");
  for (const [id, tone] of [
    ["sunny-meadow", "light"],
    ["polar-starlight", "dark"],
    ["blazing-dojo", "light"],
    ["dawn-minimal", "light"],
  ] as const) {
    if (id !== "sunny-meadow") {
      await page.getByTestId("battle-leave-btn").click();
      await page.getByTestId("nav-profile").click();
      await page.getByTestId("profile-tab-cosmetics").click();
      const saved = page.waitForResponse(
        (r) => r.url().endsWith("/profile") && r.request().method() === "PATCH" && r.ok(),
      );
      await page.getByTestId("cosmetic-playmat-" + id).click();
      await saved;
      const pill = page.getByTestId("active-match-pill");
      await pill.locator(".shell-match-pill-toggle").click();
      await pill.getByRole("button", { name: "返回对局" }).click();
    }
    await expect(battle).toHaveAttribute("data-playmat-tone", tone);
    const masks = await battle.locator(".table-half").evaluateAll((elements) =>
      elements.map((el) => {
        const mask = getComputedStyle(el, "::before");
        return {
          shade: mask.backgroundColor,
          input: mask.pointerEvents,
          filter: getComputedStyle(el).filter,
        };
      }),
    );
    expect(masks).toHaveLength(2);
    expect(masks[0]!.shade).not.toEqual(masks[1]!.shade);
    expect(masks.every((m) => m.input === "none" && m.filter === "none")).toBe(true);
    await expect(page.getByTestId("battle-fx")).toHaveCount(0);
    await captureBattle(page, id);
  }
}

export async function checkTouchFlights(page: Page, pass: () => Promise<void>) {
  const battle = page.getByTestId("battle-screen");
  for (const [width, height] of [
    [844, 390],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(battle).toHaveAttribute("data-touch", "true");
    await expect(battle).toHaveAttribute("data-board-layout", "landscape");
    await expect(battle).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect
      .poll(() =>
        battle
          .locator(".mat")
          .evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--battle-scale"))),
      )
      .toBeCloseTo(height / 800, 3);
    const overlapped = await battle.evaluate((root) => {
      const controls = Array.from(
        root.querySelectorAll(
          ".collapsed-match-hud, .collapsed-battle-dock, .collapsed-quota-wrap",
        ),
      );
      const zones = Array.from(root.querySelectorAll(".table-piles, .table-prizes, .lost-zone"));
      return controls.flatMap((control) =>
        zones.flatMap((zone) => {
          const a = control.getBoundingClientRect();
          const b = zone.getBoundingClientRect();
          return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
            ? [control.className + " / " + zone.className]
            : [];
        }),
      );
    });
    expect(overlapped).toEqual([]);
    await pass();
    await expectFx(page, "draw", {
      from: "self:deck",
      flips: true,
      viewport: width,
      input: "none",
      targetHidden: true,
      targetPending: true,
    });
    const draw = (await playback(page)).findLast((f) => f.name === "draw" && f.viewport === width)!;
    const error = await page.evaluate((draw) => {
      const deck = document
        .querySelector(".own .pile-stack:not(.discard-stack)")!
        .getBoundingClientRect();
      const hand = document.querySelector(".own .table-hand")!.getBoundingClientRect();
      const target = document.querySelector(".own .hand-item:last-child")!.getBoundingClientRect();
      const x = Math.min(hand.right - target.width / 2, target.left + target.width / 2);
      return {
        offset: Math.hypot(
          draw.origin![0]! - deck.x - deck.width / 2,
          draw.origin![1]! - deck.y - deck.height / 2,
        ),
        landing: Math.hypot(draw.end![0]! - x, draw.end![1]! - target.y - target.height / 2),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    }, draw);
    expect(error.overflow).toBe(false);
    expect(error.offset).toBeLessThan(1);
    expect(error.landing).toBeLessThan(1);
    await captureBattle(page, "landscape-" + width);
    await expect(page.locator(".own .hand-item[data-fx-pending]")).toHaveCount(0);
    await checkCompactCounts(page);
    await expect(battle.locator(".collapsed-player-name-row .seat-gx-used")).toBeVisible();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await pass();
  await expect(page.locator('[data-fx="draw"]').first()).toHaveCSS("display", "none");
  await expect(page.locator('[data-fx="turn"]')).toHaveCSS("display", "none");
  await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
}
