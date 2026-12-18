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

async function completePreMatchToBattle(page: Page, soloMirror: boolean) {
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

    // Complete guest onboarding into Home
    await page.getByTestId("guest-entry-btn").click();
    await page.getByTestId("onboard-nickname-input").fill("道馆测试员");
    await page.getByTestId("avatar-opt-lightning").click();
    await page.getByTestId("onboard-next-btn").click();
    await page.getByTestId("starter-deck-deck-gardevoir-ex").click();
    await page.getByTestId("onboard-finish-btn").click();

    await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("2. All 4 Home shortcuts carry exact lobby mode, zero rank/ELO, and Standard vs Expanded deck locking", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await completeGuestOnboarding(page);

    // Verify all 4 Home mode shortcuts land on the exact matching lobby mode
    const modeChecks = [
      { id: "solo_mirror", label: "双边试牌", expectedDesc: "单人操控 A / B 双方深度测牌" },
      { id: "ai_practice", label: "AI 练习", expectedDesc: "本地 AI 陪练测试卡组展开" },
      { id: "friend_room", label: "好友房", expectedDesc: "6 位房号约战与好友观战" },
      { id: "online_matchmaking", label: "在线匹配", expectedDesc: "公开实时切磋，纯粹自由练习" },
    ] as const;

    for (const check of modeChecks) {
      await page.getByTestId("nav-home").click();
      await page.getByTestId(`home-mode-${check.id}`).click();
      await expect(page.getByText(check.expectedDesc)).toBeVisible();
    }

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

  test("5. Full local Solo Mirror match flow, mobile hand edge reachability, and active match replacement guard", async ({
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

    // Try playing a Basic or attaching Energy
    const playableHandCard = page.getByTestId("player-hand").locator(".opd-playable-glow").first();
    if ((await playableHandCard.count()) > 0) {
      await playableHandCard.scrollIntoViewIfNeeded();
      await playableHandCard.click();
      const playBasicBtn = page.getByTestId("action-play-basic-btn");
      const attachActiveBtn = page.getByTestId("action-target-attach-0");
      if (await playBasicBtn.isVisible().catch(() => false)) {
        await playBasicBtn.click();
      } else if (await attachActiveBtn.isVisible().catch(() => false)) {
        await attachActiveBtn.click();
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
    await page.getByTestId("home-mode-ai_practice").click();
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

  test("6. Complete local AI Practice flow through turns and real ResultScreen verification", async ({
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

    await page.getByTestId("nav-home").click();
    await page.getByTestId("home-mode-ai_practice").click();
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
      const promoteModal = page.getByTestId("promote-modal");
      if (await promoteModal.isVisible().catch(() => false)) {
        await promoteModal.locator("[data-card-print-id]").first().click();
        continue;
      }

      if (await passBtn.isEnabled().catch(() => false)) {
        const turnBefore = Number((await battleScreen.getAttribute("data-battle-turn")) ?? "0");
        // Try attacking first if an attack is enabled (desktop sidebar or mobile drawer)
        if (!isMobile) {
          const enabledAttack = page
            .locator("[data-testid^='attack-btn-']:not([disabled])")
            .first();
          if (await enabledAttack.isVisible().catch(() => false)) {
            await enabledAttack.click();
            humanTurnsCompleted += 1;
            await page.waitForTimeout(240);
            continue;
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
              if (await promoteModal.isVisible().catch(() => false)) return "prompt";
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
        // If a promote or prize modal appeared, let the next iteration resolve it
        if (
          (await promoteModal.isVisible().catch(() => false)) ||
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

  test("7. Cosmetics workshop live preview and persistence across reload", async ({ page }) => {
    await completeGuestOnboarding(page);
    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-cosmetics").click();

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
  await page.getByTestId("lobby-deck-deck-charizard-ex").click();
  if (mobile) {
    const drawer = page.getByTestId("lobby-mobile-drawer");
    await expect(drawer).toBeVisible();
    await page.waitForTimeout(300);
    await page.mouse.move(95, 26);
    await page.mouse.down();
    await page.mouse.move(215, 27, { steps: 8 });
    expect((await drawer.boundingBox())!.x).toBeGreaterThan(100);
    await page.mouse.up();
    await expect(drawer).toHaveCount(0);
  }
  await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("lobby-deck-deck-gardevoir-ex").click();
  if (mobile) await page.keyboard.press("Escape");
  await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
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
