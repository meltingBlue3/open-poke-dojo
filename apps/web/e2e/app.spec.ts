import { completePreMatchToBattle } from "./board";
import { expect, test, type Page } from "@playwright/test";

const PROHIBITED_RANK_RE = /排位赛|天梯|段位|ELO|排名|积分/i;

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 2,
  );
  expect(overflow).toBe(false);
}

async function assertZeroRankWording(page: Page) {
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toMatch(PROHIBITED_RANK_RE);
}

async function completeGuestOnboarding(page: Page) {
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("道馆测试员");
  await page.getByTestId("avatar-opt-fire").click();
  await page.getByTestId("onboard-next-btn").click();
  await page.getByTestId("starter-deck-deck-charizard-ex").click();
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
}

test.describe("Open Poke Dojo Dual-Platform Client E2E", () => {
  test("1. Login fan cards hover rule, zero rank wording, and guest onboarding flow", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");
    await assertZeroRankWording(page);

    const isMobile = testInfo.project.name.includes("mobile");
    const expectedFanCount = isMobile ? 3 : 5;

    const fanCards = page.locator("[data-testid^='login-fan-card-']");
    await expect(fanCards).toHaveCount(expectedFanCount);

    // Inspect outer slot transform & z-index before and after hover on inner card
    const targetIdx = isMobile ? 1 : 2;
    const outer = page.getByTestId(`login-fan-card-${targetIdx}`);
    const inner = page.getByTestId(`login-fan-inner-${targetIdx}`);

    const beforeOuter = await outer.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { transform: s.transform, zIndex: s.zIndex };
    });
    const beforeInnerRect = await inner.boundingBox();
    expect(beforeInnerRect).not.toBeNull();
    // Reference slot 3 preserves its scale while the inner image lifts.
    expect(beforeInnerRect!.width).toBeCloseTo(isMobile ? 105 : 195.04, 0);
    expect(beforeOuter.zIndex).toBe("4");

    await outer.hover();
    await page.waitForTimeout(350);

    const afterOuter = await outer.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { transform: s.transform, zIndex: s.zIndex };
    });
    const afterInnerTransform = await inner.evaluate((el) => window.getComputedStyle(el).transform);
    const afterInnerRect = await inner.boundingBox();

    expect(afterOuter.transform).toBe(beforeOuter.transform);
    expect(afterOuter.zIndex).toBe(beforeOuter.zIndex);
    expect(afterInnerTransform).not.toBe("none");
    expect(afterInnerRect!.y).toBeLessThan(beforeInnerRect!.y - 4);

    // Desktop login hero displays all 11 official PTCG attribute energy orbs
    if (!isMobile) {
      await expect(page.getByTestId("login-hero-orbs").locator("svg")).toHaveCount(11);
    }

    // Complete guest onboarding into Home (all 11 attribute avatars selectable)
    await page.getByTestId("guest-entry-btn").click();
    await expect(page.locator("[data-testid^='avatar-opt-']")).toHaveCount(11);
    await page.getByTestId("onboard-nickname-input").fill("道馆测试员");
    await page.getByTestId("avatar-opt-dragon").click();
    await page.getByTestId("onboard-next-btn").click();
    await page.getByTestId("starter-deck-deck-gardevoir-ex").click();
    await page.getByTestId("onboard-finish-btn").click();

    await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("2. Home shortcuts & Play Lobby modes, widescreen centered container, zero rank/ELO, and Standard vs Expanded deck locking", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await completeGuestOnboarding(page);

    // AI Practice button is removed from the Practice Stats card on Home
    await expect(page.getByTestId("home-mode-ai_practice")).toHaveCount(0);

    // On widescreen desktop, main content container stays capped at 1280px and horizontally centered
    if (!isMobile) {
      await page.setViewportSize({ width: 1920, height: 900 });
      const layout = await page.evaluate(() => {
        const main = document.querySelector(".w-main")?.getBoundingClientRect();
        const content = document
          .querySelector('[data-testid="app-main-content"]')
          ?.getBoundingClientRect();
        const bar = document.querySelector(".w-bar")?.getBoundingClientRect();
        return { main, content, bar };
      });
      expect(layout.main).not.toBeNull();
      expect(layout.content).not.toBeNull();
      expect(layout.bar).not.toBeNull();
      expect(layout.content!.width).toBeLessThanOrEqual(1280.5);
      expect(layout.bar!.width).toBeLessThanOrEqual(1280.5);
      const leftGap = layout.content!.left - layout.main!.left;
      const rightGap = layout.main!.right - layout.content!.right;
      expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(8);
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    // Verify all 3 Home mode shortcuts land on the exact matching lobby mode
    const modeChecks = [
      { id: "solo_mirror", label: "双边试牌", expectedDesc: "单人操控 A / B 双方深度测牌" },
      { id: "friend_room", label: "好友房", expectedDesc: "6 位房号约战与好友观战" },
      { id: "online_matchmaking", label: "在线匹配", expectedDesc: "公开实时切磋，纯粹自由练习" },
    ] as const;

    for (const check of modeChecks) {
      await page.getByTestId("nav-home").click();
      await page.getByTestId(`home-mode-${check.id}`).click();
      await expect(page.getByText(check.expectedDesc)).toBeVisible();
    }

    // Verify AI Practice remains available from the Play Lobby mode tabs
    await page.getByTestId("mode-tab-ai_practice").click();
    await expect(page.getByText("与 AI 陪练测试卡组展开")).toBeVisible();
    await page.getByTestId("mode-tab-online_matchmaking").click();
    await expect(page.getByText("公开实时切磋，纯粹自由练习")).toBeVisible();

    await assertZeroRankWording(page);

    // Select Expanded Porygon deck under Standard -> must be locked
    const porygonCard = page.getByTestId("lobby-deck-deck-porygon-reversal");
    await expect(porygonCard).toHaveAttribute("data-deck-legal", "false");
    await porygonCard.click();
    await expect(page.getByTestId("launch-match-btn")).toBeDisabled();

    if (isMobile) {
      await page.getByTestId("lobby-mobile-drawer-backdrop").click({ position: { x: 10, y: 10 } });
    }

    // Switch to Expanded -> Porygon deck unlocks
    await page.getByTestId("format-toggle-expanded").click();
    await expect(porygonCard).toHaveAttribute("data-deck-legal", "true");
    if (isMobile) {
      await porygonCard.click();
    }
    await expect(page.getByTestId("launch-match-btn")).toBeEnabled();
    await assertNoHorizontalOverflow(page);
  });

  test("3. Repeated consecutive deck edits synchronize live count and Test Hand (+1 draw and 6-prize reveal)", async ({
    page,
  }) => {
    await completeGuestOnboarding(page);
    await page.getByTestId("nav-decks").click();
    await page.getByTestId("edit-deck-deck-charizard-ex").click();

    const status = page.getByTestId("builder-legality-status");
    const testHandBtn = page.getByTestId("open-test-hand-btn");
    await expect(status).toContainText("60/60");
    await expect(testHandBtn).toBeEnabled();

    // 4 consecutive quantity edits on printId 2 (基本火能量): -1, -1, +1, +1
    await page.getByTestId("deck-dec-2").click();
    await expect(status).toContainText("59");
    await expect(testHandBtn).toBeDisabled();

    await page.getByTestId("deck-dec-2").click();
    await expect(status).toContainText("58");

    await page.getByTestId("deck-inc-2").click();
    await expect(status).toContainText("59");

    await page.getByTestId("deck-inc-2").click();
    await expect(status).toContainText("60/60");
    await expect(testHandBtn).toBeEnabled();

    // Launch Test Hand simulator
    await testHandBtn.click();
    await expect(page.getByTestId("test-hand-modal")).toBeVisible();
    await expect(page.getByTestId("test-hand-count")).toHaveText("7");
    await expect(page.getByTestId("test-hand-prizes")).toHaveAttribute(
      "data-prizes-revealed",
      "false",
    );

    // + 抽 1 张 draws 8th card
    await page.getByTestId("test-hand-draw-one-btn").click();
    await expect(page.getByTestId("test-hand-count")).toHaveText("8");

    // Toggle 6-prize reveal and assert 6 real CardFace entries appear
    await page.getByTestId("test-hand-prize-toggle-btn").click();
    await expect(page.getByTestId("test-hand-prizes")).toHaveAttribute(
      "data-prizes-revealed",
      "true",
    );
    await expect(page.getByTestId("test-hand-prizes").locator("[data-card-print-id]")).toHaveCount(
      6,
    );
    await assertNoHorizontalOverflow(page);
  });

  test("4. Card Compendium unified filter draft, dynamic Pokemon attributes, and discard-on-close", async ({
    page,
  }) => {
    await completeGuestOnboarding(page);
    await page.getByTestId("nav-decks").click();
    await page.getByTestId("deck-subnav-gallery").click();

    const initialCount = Number(await page.getByTestId("gallery-result-count").innerText());
    expect(initialCount).toBeGreaterThan(10);

    await page.getByTestId("gallery-filter-btn").click();
    await expect(page.getByTestId("filter-pokemon-attributes")).toHaveCount(0);

    await page.getByTestId("filter-cat-pokemon").click();
    await expect(page.getByTestId("filter-pokemon-attributes")).toBeVisible();
    await page.getByTestId("filter-attr-2").click();

    await page.getByTestId("filter-cat-trainer").click();
    await expect(page.getByTestId("filter-pokemon-attributes")).toHaveCount(0);

    await page.getByTestId("filter-close-btn").click();
    await expect(page.getByTestId("filter-active-badge")).toHaveCount(0);
    await expect(page.getByTestId("gallery-result-count")).toHaveText(String(initialCount));

    await page.getByTestId("gallery-filter-btn").click();
    await page.getByTestId("filter-cat-pokemon").click();
    await page.getByTestId("filter-apply-btn").click();

    await expect(page.getByTestId("filter-active-badge")).toHaveText("1");
    const filteredCount = Number(await page.getByTestId("gallery-result-count").innerText());
    expect(filteredCount).toBeGreaterThan(0);
    expect(filteredCount).toBeLessThan(initialCount);
    await assertNoHorizontalOverflow(page);
  });

  test("5. Full server Solo Mirror match flow, mobile hand edge reachability, and active match replacement guard", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const isMobile = testInfo.project.name.includes("mobile");
    await completeGuestOnboarding(page);
    await page.getByTestId("home-mode-solo_mirror").click();
    if (isMobile) {
      await page.getByTestId("lobby-deck-deck-charizard-ex").click();
    }
    await page.getByTestId("launch-match-btn").click();

    await completePreMatchToBattle(page, true);

    const battleScreen = page.getByTestId("battle-screen");
    await expect(battleScreen).toHaveAttribute("data-battle-window", "M");
    const board = await page.getByTestId("battle-board-root").boundingBox();
    expect(board?.width).toBe(isMobile ? 390 : 960);
    expect(board?.height).toBe(isMobile ? 844 : 800);
    const seam = await page.getByTestId("pass-turn-btn").boundingBox();
    expect(seam!.y + seam!.height / 2).toBeCloseTo(isMobile ? 416 : 356, 0);
    if (!isMobile)
      expect((await page.getByTestId("battle-right-sidebar").boundingBox())?.width).toBe(320);
    const turnBefore = Number(await battleScreen.getAttribute("data-battle-turn"));
    const seatBefore = await battleScreen.getAttribute("data-battle-current");
    expect(turnBefore).toBeGreaterThanOrEqual(1);
    const zones = page.getByRole("button", { name: / 放逐区$/ });
    await expect(zones).toHaveCount(2);
    for (const zone of await zones.all()) {
      await zone.click();
      await expect(page.getByRole("dialog", { name: / 放逐区$/ })).toBeVisible();
      await page.getByRole("button", { name: "关闭放逐区" }).click();
    }

    // Verify both first and last hand cards are reachable without clipping (especially on Mobile 390x844)
    const handCards = page.getByTestId("player-hand").locator("[data-card-print-id]");
    const handCount = await handCards.count();
    expect(handCount).toBeGreaterThanOrEqual(1);
    await handCards.first().scrollIntoViewIfNeeded();
    await expect(handCards.first()).toBeVisible();
    await handCards.last().scrollIntoViewIfNeeded();
    await expect(handCards.last()).toBeVisible();

    if (isMobile) {
      // Large bonus draws must leave a reliable tap target even with overlapping art.
      for (const card of await handCards.all()) {
        await card.scrollIntoViewIfNeeded();
        expect(
          await card.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return el.contains(
              document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
            );
          }),
        ).toBe(true);
      }
    }

    // Verify prominent Solo Mirror bar, accurate turn quota strip, and in-board Active context popover
    await expect(page.getByTestId("solo-mirror-bar")).toBeVisible();
    await expect(page.getByTestId("solo-auto-switch-toggle")).toBeChecked();
    await expect(page.getByTestId("quota-attach")).toHaveAttribute(
      "data-quota-status",
      "available",
    );
    await page.locator('[data-field-slot="0"] [data-card-print-id]').click();
    await expect(page.getByTestId("field-action-popover")).toBeVisible();
    await expect(page.getByTestId("retreat-btn")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("field-action-popover")).toHaveCount(0);

    // Try playing a Basic or attaching Energy via board-direct targeting
    const playableHandCard = page.getByTestId("player-hand").locator(".opd-playable-glow").first();
    if ((await playableHandCard.count()) > 0) {
      await playableHandCard.scrollIntoViewIfNeeded();
      await playableHandCard.click();
      const playBasicBtn = page.getByTestId("action-play-basic-btn");
      const activeTarget = page.locator('[data-field-slot="0"] .opd-target-pulse');
      if (await playBasicBtn.isVisible().catch(() => false)) {
        await playBasicBtn.click();
      } else if (await activeTarget.isVisible().catch(() => false)) {
        await activeTarget.click();
      }
      const mobileClose = page.getByTestId("mobile-battle-sheet-close");
      if (await mobileClose.isVisible().catch(() => false)) {
        await mobileClose.click();
      }
    }

    const passBtn = page.getByTestId("pass-turn-btn");
    await expect(passBtn).toBeEnabled();
    await passBtn.click();

    await expect(battleScreen).toHaveAttribute("data-battle-turn", String(turnBefore + 1));
    const seatAfter = await battleScreen.getAttribute("data-battle-current");
    expect(seatAfter).not.toBe(seatBefore);

    // Leave battle temporarily -> verify floating Active Match Pill & replacement guard
    await page.getByTestId("battle-leave-btn").click();
    await expect(page.getByTestId("active-match-pill")).toBeVisible();
    await page.getByTestId("nav-play").click();
    await page.getByTestId("mode-tab-ai_practice").click();
    if (isMobile) {
      await page.getByTestId("lobby-deck-deck-charizard-ex").click();
    }
    await page.getByTestId("launch-match-btn").click();
    await expect(page.getByTestId("replace-match-guard-modal")).toBeVisible();
    await page.getByTestId("guard-return-match-btn").click();
    await expect(page.getByTestId("battle-screen")).toBeVisible();

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("6. Complete server AI Practice flow through turns and real ResultScreen verification", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const isMobile = testInfo.project.name.includes("mobile");
    await completeGuestOnboarding(page);

    // Switch animation speed to fast so AI turns execute swiftly
    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-settings").click();
    await page.getByRole("button", { name: "快速" }).click();

    await page.getByTestId("nav-play").click();
    await page.getByTestId("mode-tab-ai_practice").click();
    if (isMobile) {
      await page.getByTestId("lobby-deck-deck-charizard-ex").click();
    }
    await page.getByTestId("launch-match-btn").click();

    await completePreMatchToBattle(page, false);

    // Verify opponent hand is hidden (only count shown in opp-zone-counts, never Seat B cards)
    await expect(page.getByTestId("opp-zone-counts")).toContainText("手牌");
    await expect(page.getByTestId("battle-seat-switch-btn")).toHaveCount(0);

    const battleScreen = page.getByTestId("battle-screen");
    const passBtn = page.getByTestId("pass-turn-btn");
    await expect(passBtn).toBeEnabled({ timeout: 15_000 });

    // Actively play through turns (play/attach/attack/pass + handle promote/prize/search prompts) until match finishes
    let humanTurnsCompleted = 0;
    for (let cycle = 0; cycle < 40; cycle += 1) {
      if (
        await page
          .getByTestId("result-screen")
          .isVisible()
          .catch(() => false)
      ) {
        break;
      }

      // Resolve any live battle prompts
      const prizeModal = page.getByTestId("prize-picker-modal");
      if (await prizeModal.isVisible().catch(() => false)) {
        const enabledSlot = prizeModal.locator("button:not([disabled])").first();
        if (await enabledSlot.isVisible().catch(() => false)) await enabledSlot.click();
        continue;
      }
      const promoteBanner = page.locator(
        '[data-testid="board-prompt-banner"][data-prompt-kind="promote"]',
      );
      if (await promoteBanner.isVisible().catch(() => false)) {
        await page.locator("[data-field-slot] .opd-target-pulse").first().click();
        continue;
      }

      if (await passBtn.isEnabled().catch(() => false)) {
        const turnBefore = Number((await battleScreen.getAttribute("data-battle-turn")) ?? "0");
        // Try attacking via in-board context popover if an attack is enabled
        if (!isMobile) {
          const activeCard = page.locator('[data-field-slot="0"] [data-card-print-id]');
          if (await activeCard.isVisible().catch(() => false)) {
            await activeCard.click();
            const enabledAttack = page
              .locator("[data-testid^='attack-btn-']:not([disabled])")
              .first();
            if (await enabledAttack.isVisible().catch(() => false)) {
              await enabledAttack.click();
              humanTurnsCompleted += 1;
              await page.waitForTimeout(240);
              continue;
            }
            await page.keyboard.press("Escape");
          }
        }
        await passBtn.click();
        humanTurnsCompleted += 1;
        // Wait for AI turn to advance or match to end
        await expect
          .poll(
            async () => {
              if (
                await page
                  .getByTestId("result-screen")
                  .isVisible()
                  .catch(() => false)
              ) {
                return "ended";
              }
              if (await promoteBanner.isVisible().catch(() => false)) return "prompt";
              if (await prizeModal.isVisible().catch(() => false)) return "prompt";
              // A knockout can unmount the board between the result check and this read.
              // Take both attributes together without waiting for a removed board to reappear.
              const advanced = await battleScreen.evaluateAll(
                ([board], turn) =>
                  Number(board?.getAttribute("data-battle-turn")) >= turn + 2 &&
                  board?.getAttribute("data-battle-current") === "A",
                turnBefore,
              );
              return advanced ? "advanced" : "waiting";
            },
            { timeout: 15_000 },
          )
          .toMatch(/advanced|ended|prompt/);

        // If match already ended naturally (AI victory!), break right to ResultScreen assertions
        if (
          await page
            .getByTestId("result-screen")
            .isVisible()
            .catch(() => false)
        ) {
          break;
        }
        // If a promote or prize prompt appeared, let the next iteration resolve it
        if (
          (await promoteBanner.isVisible().catch(() => false)) ||
          (await prizeModal.isVisible().catch(() => false))
        ) {
          continue;
        }

        // After confirming >= 2 full AI cycles, finish to ResultScreen if match hasn't already ended naturally
        if (humanTurnsCompleted >= 2) {
          if (isMobile) {
            await page.getByTestId("mobile-battle-drawer-btn").click();
            await page.getByRole("button", { name: "结算" }).click();
          } else {
            await page.getByTestId("concede-btn").click();
          }
          await page.getByTestId("confirm-battle-action").click();
          break;
        }
      } else {
        await page.waitForTimeout(200);
      }
    }

    await expect(page.getByTestId("result-screen")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("result-prize-score")).toContainText("奖赏比分");
    await expect(
      page.getByTestId("result-key-cards").locator("[data-card-print-id]").first(),
    ).toBeVisible();
    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("7. Profile 11 attributes, card-only logout button, cosmetics workshop preview and persistence across reload", async ({
    page,
  }) => {
    await completeGuestOnboarding(page);
    await page.getByTestId("nav-profile").click();

    // Card tab shows all 11 attribute avatar buttons and the Logout button
    await expect(page.locator("[data-testid^='profile-avatar-opt-']")).toHaveCount(11);
    await expect(page.getByTestId("profile-logout-btn")).toBeVisible();
    await page.getByTestId("profile-avatar-opt-fairy").click();

    // Logout button is hidden on history, cosmetics, and settings sub-tabs
    await page.getByTestId("profile-tab-history").click();
    await expect(page.getByTestId("profile-logout-btn")).toHaveCount(0);
    await page.getByTestId("profile-tab-settings").click();
    await expect(page.getByTestId("profile-logout-btn")).toHaveCount(0);
    await page.getByTestId("profile-tab-cosmetics").click();
    await expect(page.getByTestId("profile-logout-btn")).toHaveCount(0);

    await page.getByTestId("cosmetic-cardback-obsidian-tera").click();
    await page.getByTestId("cosmetic-playmat-polar-starlight").click();
    await page.getByTestId("cosmetic-coin-ultra-black-gold").click();

    const preview = page.getByTestId("cosmetics-mini-preview");
    await expect(preview).toHaveAttribute("data-preview-cardback", "obsidian-tera");
    await expect(preview).toHaveAttribute("data-preview-playmat", "polar-starlight");
    await expect(preview).toHaveAttribute("data-preview-coin", "ultra-black-gold");

    await page.reload();
    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-cosmetics").click();
    await expect(page.getByTestId("cosmetics-mini-preview")).toHaveAttribute(
      "data-preview-playmat",
      "polar-starlight",
    );
    await expect(page.getByTestId("cosmetics-mini-preview")).toHaveAttribute(
      "data-preview-cardback",
      "obsidian-tera",
    );
    await assertNoHorizontalOverflow(page);
  });
});

test("Client shortcuts, gallery actions and solo side selection", async ({ page }, info) => {
  const mobile = info.project.name.includes("mobile");
  await completeGuestOnboarding(page);
  await page.getByRole("button", { name: "通知", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "通知" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("duel-invite-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "系统设置" }).click();
  await expect(page.getByRole("button", { name: "快速" })).toBeVisible();
  await page.getByTestId("nav-home").click();
  await page.getByText("全部战绩").click();
  await expect(page.getByTestId("match-history-list")).toBeVisible();
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  await page.getByTestId("gallery-card-grid").locator("[data-card-print-id]").first().click();
  await expect(page.getByTestId("gallery-add")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("nav-home").click();
  await page.getByTestId("home-mode-solo_mirror").click();
  await expect(page.locator(".solo-pick")).toHaveCount(0);
  if (!mobile) {
    await expect(page.getByRole("button", { name: /收起/ })).toHaveCount(0);
  }
  await page.getByTestId("lobby-deck-deck-charizard-ex").click();
  if (mobile) {
    const drawer = page.getByTestId("lobby-mobile-drawer");
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("solo-focus-B").click();
    await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(300);
    await page.mouse.move(95, 26);
    await page.mouse.down();
    await page.mouse.move(215, 27, { steps: 8 });
    expect((await drawer.boundingBox())!.x).toBeGreaterThan(100);
    await page.mouse.up();
    await expect(drawer).toHaveCount(0);
    await page.getByTestId("lobby-deck-deck-gardevoir-ex").click();
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("solo-focus-A").click();
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("solo-focus-B").click();
    await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("lobby-deck-deck-gardevoir-ex").click();
    await page.getByTestId("solo-focus-A").click();
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
  }
});

test("Battle preview, pointer drag cancellation and settings", async ({ page }, info) => {
  const mobile = info.project.name.includes("mobile");
  await completeGuestOnboarding(page);
  await page.getByTestId("home-mode-solo_mirror").click();
  if (mobile) await page.getByTestId("lobby-deck-deck-charizard-ex").click();
  await page.getByTestId("launch-match-btn").click();
  await completePreMatchToBattle(page, true);
  const hand = page.getByTestId("player-hand").locator("[data-card-print-id]");
  const count = await hand.count();
  const card = hand.first();
  const rect = (await card.boundingBox())!;
  if (mobile) {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: rect.x + 12, y: rect.y + 25 }],
    });
    await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else await card.click({ button: "right" });
  await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.move(rect.x + 12, rect.y + 25);
  await page.mouse.down();
  await page.mouse.move(rect.x + 12, rect.y - 115, { steps: 10 });
  await expect(page.getByTestId("drag-preview")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByTestId("drag-preview")).toHaveCount(0);
  await expect(hand).toHaveCount(count);
  await page.getByRole("button", { name: "对战设置" }).click();
  await page.getByLabel("招式二次确认").check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "对战设置" }).click();
  await expect(page.getByLabel("招式二次确认")).toBeChecked();
  await page.keyboard.press("Escape");
  const energy = page
    .getByTestId("player-hand")
    .locator('.opd-playable-glow[data-card-name^="基本"][data-card-name$="能量"]')
    .first();
  if (await energy.count()) {
    await energy.scrollIntoViewIfNeeded();
    const box = (await energy.boundingBox())!;
    const target = (await page.locator('[data-field-slot="0"]').boundingBox())!;
    const x = box.x + 18,
      y = box.y + 25;
    const tx = target.x + target.width / 2,
      ty = target.y + target.height / 2;
    if (mobile) {
      const touch = await page.context().newCDPSession(page);
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + ((tx - x) * i) / 8, y: y + ((ty - y) * i) / 8 }],
        });
      await expect(page.locator('[data-field-slot="0"]')).toHaveAttribute("data-aiming", "true");
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(tx, ty, { steps: 10 });
      await expect(page.locator('[data-field-slot="0"]')).toHaveAttribute("data-aiming", "true");
      await page.mouse.up();
    }
    await expect(hand).toHaveCount(count - 1);
  }
});
