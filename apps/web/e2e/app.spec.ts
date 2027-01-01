import { encodeDeckShare } from "@open-poke-dojo/protocol/client";
import { PRESET_DECKS } from "@open-poke-dojo/test-utils/verification";
import { registerAccountOnLogin, registerTrainer } from "./auth";
import { completePreMatchToBattle } from "./board";
import { gardevoirTest } from "./gardevoir-fixture";
import { checkPrizeTake, expectFx, watchBattleMotion } from "./battle-motion";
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

async function assertMobileFormFontSizes(page: Page, context: string) {
  const collectControls = () =>
    page.evaluate(() => {
      const nonTextTypes = new Set([
        "checkbox",
        "radio",
        "range",
        "button",
        "submit",
        "reset",
        "hidden",
        "file",
        "color",
      ]);
      const list: Array<{
        tag: string;
        type: string;
        label: string;
        fontSize: number;
      }> = [];
      for (const el of document.querySelectorAll("input, textarea, select")) {
        const tag = el.tagName.toLowerCase();
        const type =
          tag === "input" ? ((el as HTMLInputElement).type || "text").toLowerCase() : tag;
        if (tag === "input" && nonTextTypes.has(type)) continue;
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          el.getClientRects().length === 0 ||
          rect.width <= 0 ||
          rect.height <= 0
        ) {
          continue;
        }
        const label =
          el.getAttribute("aria-label") ||
          el.getAttribute("placeholder") ||
          el.getAttribute("data-testid") ||
          el.id ||
          tag;
        list.push({
          tag,
          type,
          label,
          fontSize: Number.parseFloat(style.fontSize),
        });
      }
      return list;
    });

  await expect
    .poll(async () => (await collectControls()).length, {
      message: `[${context}] expected at least one visible form control`,
    })
    .toBeGreaterThan(0);

  const controls = await collectControls();
  const offenders = controls.filter((c) => !Number.isFinite(c.fontSize) || c.fontSize < 16);
  expect(offenders, `[${context}] found form controls smaller than 16px on mobile/touch`).toEqual(
    [],
  );
}

async function loginAsGuest(page: Page, nickname = "道馆测试员", url = "/") {
  return registerTrainer(page, nickname, url, { pickFireAvatar: true });
}

async function seedVerificationDecks(
  page: Page,
  presetIds: string[] = ["deck-charizard-ex", "deck-gardevoir-ex", "deck-porygon-reversal"],
): Promise<Record<string, string>> {
  const targets = presetIds.map((id) => {
    const preset = PRESET_DECKS.find((p) => p.id === id);
    if (!preset) throw Error(`Missing preset ${id}`);
    return { key: id, name: preset.name, format: preset.format, cards: preset.cards };
  });
  const created = await page.evaluate(async (items) => {
    const raw = localStorage.getItem("open-poke-dojo-client-verification");
    const token = raw
      ? (JSON.parse(raw) as { state?: { authToken?: string } }).state?.authToken
      : null;
    if (!token) throw Error("Missing authToken in storage");
    const ids: Record<string, string> = {};
    for (const item of items) {
      const res = await fetch("/api/decks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: item.name, format: item.format, cards: item.cards }),
      });
      if (!res.ok) throw Error(`Failed to seed deck ${item.key}: ${res.status}`);
      const data = (await res.json()) as { id: string };
      ids[item.key] = data.id;
    }
    return ids;
  }, targets);
  const decksReloaded = page.waitForResponse(
    (r) =>
      r.request().method() === "GET" && new URL(r.url()).pathname.endsWith("/api/decks") && r.ok(),
  );
  await page.reload();
  await decksReloaded;
  if (new URL(page.url()).pathname === "/home") {
    await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  } else {
    await expect(page.getByTestId("nav-play")).toBeVisible();
  }
  return created;
}

test.describe("Open Poke Dojo Dual-Platform Client E2E", () => {
  test("1. Login fan cards hover rule, zero rank wording, direct guest entry and full dual-platform empty states", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    let allowExpected400 = false;
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        if (allowExpected400 && msg.text().includes("400")) return;
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/");
    await assertZeroRankWording(page);
    await expect(page.locator(".m-status, .m-home")).toHaveCount(0);

    const isMobile = testInfo.project.name.includes("mobile");
    const expectedFanCount = isMobile ? 3 : 5;

    const fanCards = page.locator("[data-testid^='login-fan-card-']");
    await expect(fanCards).toHaveCount(expectedFanCount);

    if (isMobile) {
      await assertMobileFormFontSizes(page, "login-portrait");
      // Landscape touch viewport (>=768px wide, coarse pointer) must still keep >=16px inputs
      await page.setViewportSize({ width: 844, height: 390 });
      await assertMobileFormFontSizes(page, "login-landscape-touch");
      await page.setViewportSize({ width: 390, height: 844 });
    }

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

    // GitHub & Google entries remain visible without silently logging in, and guest entry is removed
    await expect(page.getByTestId("guest-entry-btn")).toHaveCount(0);
    await expect(page.getByTestId("oauth-github-btn")).toBeVisible();
    await expect(page.getByTestId("oauth-google-btn")).toBeVisible();
    await page.getByTestId("oauth-github-btn").click();
    await expect(page.getByTestId("auth-submit-btn")).toBeVisible();

    // Email registration enters single-step avatar + nickname onboarding (all 11 attributes selectable, no deck preset step)
    await registerAccountOnLogin(page);
    await expect(page.locator(".m-status, .m-home")).toHaveCount(0);
    await expect(page.locator("[data-testid^='avatar-opt-']")).toHaveCount(11);
    await expect(page.getByTestId("onboard-next-btn")).toHaveCount(0);
    if (isMobile) {
      await assertMobileFormFontSizes(page, "onboard");
    }
    await page.getByTestId("onboard-nickname-input").fill("初来训练家");
    await page.getByTestId("avatar-opt-dragon").click();
    await page.getByTestId("onboard-finish-btn").click();

    await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
    await expect(page.locator(".m-status, .m-home")).toHaveCount(0);
    await expect(page.getByTestId("home-empty-decks-card")).toBeVisible();
    await expect(page.getByTestId("practice-win-rate")).toHaveText("—");
    await expect(page.getByTestId("practice-deck-bars")).toHaveCount(0);
    await expect(page.getByTestId("home-recent-create-deck-btn")).toBeVisible();
    await expect(page.getByTestId("home-add-friend-btn")).toBeVisible();
    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);

    // Decks empty state (2-tab subnav: 我的卡组 / 卡牌图鉴; Builder is an independent workbench)
    await page.getByTestId("nav-decks").click();
    await expect(page.getByTestId("decks-empty-state")).toBeVisible();
    await expect(page.getByTestId("deck-subnav-decks")).toBeVisible();
    await expect(page.getByTestId("deck-subnav-gallery")).toBeVisible();
    await expect(page.getByTestId("deck-subnav-builder")).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Friends empty state (list + requests)
    await page.getByTestId("nav-friends").click();
    await expect(page.getByTestId("friends-empty-state")).toBeVisible();
    if (isMobile) {
      await assertMobileFormFontSizes(page, "friends");
    }
    await page.getByRole("button", { name: /好友申请/ }).click();
    await expect(page.getByTestId("friend-requests-empty-state")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Profile inline nickname + 11 attribute avatars + empty history
    await page.getByTestId("nav-profile").click();
    await expect(page.locator("[data-testid^='profile-avatar-opt-']")).toHaveCount(11);
    await page.getByTestId("profile-nickname-edit-btn").click();
    if (isMobile) {
      await assertMobileFormFontSizes(page, "profile-nickname-edit");
    }
    await page.getByTestId("profile-nickname-input").fill("道馆测试员");
    await page.getByTestId("profile-nickname-save-btn").click();
    await expect(page.getByTestId("profile-nickname-edit-btn")).toContainText("道馆测试员");
    await page.getByTestId("profile-tab-history").click();
    await expect(page.getByTestId("history-empty-state")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Play Lobby 0-deck empty state (all 4 tabs stay visible; Friend Room spectate stays enabled; 新建卡组 opens unsaved draft)
    await page.getByTestId("nav-play").click();
    await expect(page.getByTestId("mode-tab-online_matchmaking")).toBeVisible();
    await expect(page.getByTestId("mode-tab-friend_room")).toBeVisible();
    await expect(page.getByTestId("lobby-empty-state")).toBeVisible();
    await page.getByTestId("lobby-empty-create-btn").click();
    await expect(page.getByTestId("builder-draft-empty-state")).toBeVisible();
    await expect(page.getByTestId("builder-save-btn")).toBeDisabled();
    await page.getByTestId("nav-play").click();
    await expect(page.getByTestId("lobby-empty-state")).toBeVisible();
    await page.getByTestId("mode-tab-friend_room").click();
    if (isMobile) {
      await assertMobileFormFontSizes(page, "play-lobby-friend-room");
    }
    await expect(page.getByTestId("create-room-btn")).toBeDisabled();
    await expect(page.getByTestId("join-room-btn")).toBeDisabled();
    await page.getByTestId("join-room-code-input").fill("123-456");
    await expect(page.getByTestId("join-room-btn")).toBeDisabled();
    await expect(page.getByTestId("spectate-room-btn")).toBeEnabled();
    await assertNoHorizontalOverflow(page);

    // From Home empty stage, clicking "新建卡组" opens a deferred unsaved draft workbench without persisting an empty deck
    await page.getByTestId("nav-home").click();
    await page.getByTestId("home-create-deck-btn").click();
    await expect(page.getByTestId("builder-draft-empty-state")).toBeVisible();
    await expect(page.getByTestId("builder-save-btn")).toBeDisabled();
    if (isMobile) {
      await assertMobileFormFontSizes(page, "deck-builder-header");
      await expect(page.getByTestId("builder-mobile-goto-catalog-btn")).toBeVisible();
      await page.getByTestId("builder-mobile-goto-catalog-btn").click();
      await assertMobileFormFontSizes(page, "deck-builder-catalog");
    }

    // Leaving without adding a card or editing the name does not leave an empty ghost deck
    await page.getByTestId("builder-back-btn").click();
    await expect(page.getByTestId("decks-empty-state")).toBeVisible();

    // Starting a new draft and committing a custom name persists the draft deck
    await page.getByTestId("decks-empty-create-btn").click();
    const createDraftResp = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/decks") && r.ok(),
    );
    const nameInput = page.getByTestId("builder-deck-name-input");
    await nameInput.fill("自定义草稿卡组");
    await nameInput.press("Enter");
    await page.getByTestId("builder-save-btn").click();
    await createDraftResp;
    await expect(page.getByTestId("builder-save-btn")).toBeDisabled();

    // Returning to Home with only a 0/60 draft must show "继续构筑" (no "开始对战" / "切换" / "开始第一局练牌")
    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("home-continue-builder-btn")).toBeVisible();
    await expect(page.getByTestId("home-goto-play-btn")).toHaveCount(0);
    await expect(page.getByTestId("home-switch-deck-btn")).toHaveCount(0);
    await expect(page.getByTestId("home-recent-continue-deck-btn")).toBeVisible();

    // First deck is automatically marked as active ("出战中") on DecksScreen
    await page.getByTestId("nav-decks").click();
    await expect(page.getByText("出战中", { exact: true })).toBeVisible();

    // Import modal guards: disabled when empty, preserves error on invalid code, falls back when name is blank
    await page.getByTestId("nav-home").click();
    const importCode = encodeDeckShare({
      catalogNamespace: "verification",
      contentVersion: "verification",
      format: "standard",
      cards: PRESET_DECKS[0]!.cards,
    });
    await page.getByTestId("home-import-deck-btn").click();
    if (isMobile) {
      await assertMobileFormFontSizes(page, "import-deck-modal");
    }
    const confirmImportBtn = page.getByRole("button", { name: "确认导入" });
    await expect(confirmImportBtn).toBeDisabled();
    await page.getByPlaceholder("卡组名称").fill("   ");
    await page.getByPlaceholder("粘贴 OPD3-... 卡组代码").fill("OPD3-invalid-code");
    await expect(confirmImportBtn).toBeEnabled();
    allowExpected400 = true;
    await confirmImportBtn.click();
    await expect(page.getByText(/卡组代码无效/)).toBeVisible();
    allowExpected400 = false;
    await page.getByPlaceholder("粘贴 OPD3-... 卡组代码").fill(importCode);
    const createImportedResp = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/decks") && r.ok(),
    );
    await confirmImportBtn.click();
    await createImportedResp;
    await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");

    // Mixed state (1 legal deck + 1 incomplete 0/60 draft): selecting the draft in Play Lobby still offers "继续构筑这套卡组"
    await page.getByTestId("nav-play").click();
    await page.getByTestId("mode-tab-solo_mirror").click();
    await page
      .getByTestId("lobby-deck-grid")
      .getByRole("button", { name: /自定义草稿卡组/ })
      .click();
    await expect(page.getByTestId("lobby-continue-builder-btn")).toBeVisible();
    if (isMobile) {
      await page.getByRole("button", { name: "关闭卡组详情" }).click();
    }
    await page
      .getByTestId("lobby-deck-grid")
      .getByRole("button", { name: /导入卡组/ })
      .click();
    await expect(page.getByTestId("lobby-mirror-badge")).toContainText("镜像内战");
    if (isMobile) {
      await page.getByRole("button", { name: "关闭卡组详情" }).click();
    }

    // Export modal & confirmed delete down to 0 -> verify clean return to empty state
    await page.getByTestId("nav-decks").click();
    if (isMobile) {
      await page.locator("[data-testid^='deck-more-']").first().click();
      await page.locator("[data-testid^='export-deck-']").first().click();
      await assertMobileFormFontSizes(page, "decks-export-modal");
      await page.getByRole("button", { name: "关闭导出" }).click();
    }
    for (let i = 0; i < 2; i += 1) {
      await page.locator("[data-testid^='deck-more-']").first().click();
      await page.locator("[data-testid^='delete-deck-']").first().click();
      await expect(page.getByTestId("confirm-delete-deck-modal")).toBeVisible();
      const deleteResp = page.waitForResponse(
        (r) => r.request().method() === "DELETE" && r.url().includes("/api/decks/") && r.ok(),
      );
      await page.getByTestId("confirm-delete-deck-btn").click();
      await deleteResp;
    }
    await expect(page.getByTestId("decks-empty-state")).toBeVisible();

    await page.getByTestId("nav-home").click();
    await expect(page.getByTestId("home-empty-decks-card")).toBeVisible();
    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("2. Home shortcuts & Play Lobby modes, widescreen centered container, zero rank/ELO, and Standard vs Expanded deck locking", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await loginAsGuest(page);
    const deckIds = await seedVerificationDecks(page);

    // All 4 core mode shortcuts are visible on Home, and online matchmaking omits internal formats
    await expect(page.getByTestId("home-mode-ai_practice")).toBeVisible();
    await expect(page.getByTestId("home-mode-online_matchmaking")).not.toContainText(/验金|试金/);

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

    // Verify all 4 Home mode shortcuts land on the exact matching lobby mode
    const modeChecks = [
      { id: "solo_mirror", label: "双边试牌", expectedDesc: "单人操控 A / B 双方深度测牌" },
      { id: "ai_practice", label: "AI 练习", expectedDesc: "与 AI 陪练测试卡组展开" },
      { id: "friend_room", label: "好友房", expectedDesc: "6 位房号约战与好友观战" },
      { id: "online_matchmaking", label: "在线匹配", expectedDesc: "公开实时切磋，纯粹自由练习" },
    ] as const;

    for (const check of modeChecks) {
      await page.getByTestId("nav-home").click();
      await page.getByTestId(`home-mode-${check.id}`).click();
      await expect(page.getByText(check.expectedDesc)).toBeVisible();
    }

    // Verify AI Practice uses AnchoredPopover custom deck picker (zero native <select>) and Mobile persistent quick bar
    await page.getByTestId("mode-tab-ai_practice").click();
    await expect(page.getByText("与 AI 陪练测试卡组展开")).toBeVisible();
    if (isMobile) {
      await expect(page.getByTestId("lobby-mobile-quick-bar")).toBeVisible();
      await expect(page.getByTestId("lobby-mobile-quick-launch-btn")).toBeEnabled();
      await page.getByTestId("lobby-mobile-config-btn").click();
      const drawerBackdrop = page.getByTestId("lobby-mobile-drawer-backdrop");
      await expect(drawerBackdrop).toBeVisible();
      expect(await drawerBackdrop.evaluate((el) => el.parentElement === document.body)).toBe(true);
    }
    await expect(page.locator("select")).toHaveCount(0);
    await page.getByTestId("ai-deck-picker-trigger").click();
    const aiPanel = page.getByTestId("ai-deck-picker-panel");
    await expect(aiPanel).toBeVisible();
    expect(await aiPanel.evaluate((el) => el.parentElement === document.body)).toBe(true);
    await page.getByTestId(`ai-deck-option-${deckIds["deck-gardevoir-ex"]}`).click();
    await expect(aiPanel).toHaveCount(0);
    if (isMobile) {
      await page.getByTestId("lobby-mobile-drawer-backdrop").click({ position: { x: 10, y: 10 } });
    }
    await page.getByTestId("mode-tab-online_matchmaking").click();
    await expect(page.getByText("公开实时切磋，纯粹自由练习")).toBeVisible();

    await assertZeroRankWording(page);

    // Select Expanded Porygon deck under Standard -> must be locked
    const porygonCard = page.getByTestId(`lobby-deck-${deckIds["deck-porygon-reversal"]}`);
    await expect(porygonCard).toHaveAttribute("data-deck-legal", "false");
    await porygonCard.click();
    await expect(page.getByTestId("launch-match-btn")).toBeDisabled();

    if (isMobile) {
      await page.getByTestId("lobby-mobile-drawer-backdrop").click({ position: { x: 10, y: 10 } });
    }

    // Switch to Expanded -> Porygon deck unlocks
    await page.getByTestId("format-toggle-picker").click();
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
    await loginAsGuest(page);
    const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex"]);
    await page.getByTestId("nav-decks").click();
    await page.getByTestId(`edit-deck-${deckIds["deck-charizard-ex"]}`).click();

    const status = page.getByTestId("builder-legality-status");
    const testHandBtn = page.getByTestId("open-test-hand-btn");
    await expect(status).toContainText("60/60");
    await expect(testHandBtn).toBeEnabled();

    // 4 consecutive quantity edits on printId 2 (基本火能量): -1, -1, +1, +1
    // Card order in its section must stay stable (no teleporting on +/-)
    const energySlots = page
      .getByTestId("builder-section-energy")
      .locator("[data-testid^='deck-card-slot-']");
    const orderBefore = await energySlots.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-testid")),
    );
    await page.getByTestId("deck-dec-cn:2").click();
    await expect(status).toContainText("59");
    await expect(testHandBtn).toBeDisabled();
    const orderAfter = await energySlots.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-testid")),
    );
    expect(orderAfter).toEqual(orderBefore);

    await page.getByTestId("deck-dec-cn:2").click();
    await expect(status).toContainText("58");

    await page.getByTestId("deck-inc-cn:2").click();
    await expect(status).toContainText("59");

    await page.getByTestId("deck-inc-cn:2").click();
    await expect(status).toContainText("60/60");
    await expect(testHandBtn).toBeEnabled();
    await page.getByTestId("deck-inc-cn:2").click();
    await expect(status).toContainText("61/60");
    await expect(page.getByTestId("builder-save-btn")).toBeDisabled();
    await expect(testHandBtn).toBeDisabled();
    await page.getByTestId("builder-back-btn").click();
    await expect(page.getByRole("button", { name: "保存并离开" })).toBeDisabled();
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await page.getByTestId("deck-dec-cn:2").click();
    await expect(status).toContainText("60/60");
    await expect(page.getByTestId("builder-save-btn")).toBeDisabled();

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
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("test-hand-modal")).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
  });

  test("4. Card Compendium unified filter draft, dynamic Pokemon attributes, and discard-on-close", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await loginAsGuest(page);
    await page.getByTestId("nav-decks").click();
    await page.getByTestId("deck-subnav-gallery").click();

    if (isMobile) {
      await assertMobileFormFontSizes(page, "gallery");
    }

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
    await loginAsGuest(page);
    const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex"]);
    await page.getByTestId("home-mode-solo_mirror").click();
    if (isMobile) {
      await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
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
      await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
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
    await loginAsGuest(page);
    const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex"]);

    // Switch animation speed to fast so AI turns execute swiftly
    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-settings").click();
    await page.getByRole("button", { name: "快速" }).click();

    await page.getByTestId("nav-play").click();
    await page.getByTestId("mode-tab-ai_practice").click();
    if (isMobile) {
      await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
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
          await page.getByTestId("concede-btn").click();
          await page.getByTestId("confirm-battle-action").click();
          break;
        }
      } else {
        await page.waitForTimeout(200);
      }
    }

    await expect(page.getByTestId("result-screen")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("result-prize-score")).toContainText("奖赏比分");
    const firstKeyCard = page
      .getByTestId("result-key-cards")
      .locator("[data-card-print-id]")
      .first();
    await expect(firstKeyCard).toBeVisible();
    const keyCardBox = await firstKeyCard.boundingBox();
    expect(keyCardBox).not.toBeNull();
    expect(keyCardBox!.width).toBeGreaterThanOrEqual(isMobile ? 78 : 96);
    if (process.env.OPD_RESULT_CAPTURE) {
      await page.screenshot({
        path: `${process.env.OPD_RESULT_CAPTURE}-default-${testInfo.project.name}.png`,
        animations: "disabled",
      });
    }

    // Result timeline opens out of document flow (portaled to document.body) with zero layout shift
    const resultCard = page.locator(".res-card");
    const cardBoxBefore = await resultCard.boundingBox();
    expect(cardBoxBefore).not.toBeNull();
    await page.getByTestId("result-timeline-btn").click();
    const timelineDialog = page.getByTestId("result-timeline-panel");
    await expect(timelineDialog).toBeVisible();
    if (process.env.OPD_RESULT_CAPTURE) {
      await page.screenshot({
        path: `${process.env.OPD_RESULT_CAPTURE}-timeline-${testInfo.project.name}.png`,
        animations: "disabled",
      });
    }
    expect(
      await timelineDialog.evaluate((el) => el.parentElement?.parentElement === document.body),
    ).toBe(true);
    const cardBoxAfter = await resultCard.boundingBox();
    expect(cardBoxAfter).not.toBeNull();
    expect(Math.abs(cardBoxAfter!.y - cardBoxBefore!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(cardBoxAfter!.height - cardBoxBefore!.height)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(timelineDialog).toHaveCount(0);

    await assertZeroRankWording(page);
    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
  });

  test("7. Profile 11 attributes, settings-only logout, cosmetics workshop preview and persistence across reload", async ({
    page,
  }) => {
    await loginAsGuest(page);
    await page.getByTestId("nav-profile").click();

    // Card tab shows all 11 attribute avatar buttons.
    await expect(page.locator("[data-testid^='profile-avatar-opt-']")).toHaveCount(11);
    await expect(page.getByTestId("profile-logout-btn")).toHaveCount(0);
    await page.getByTestId("profile-avatar-opt-fairy").click();

    // Logout is available only in settings.
    await page.getByTestId("profile-tab-history").click();
    await expect(page.getByTestId("profile-logout-btn")).toHaveCount(0);
    await page.getByTestId("profile-tab-settings").click();
    await expect(page.getByTestId("profile-logout-btn")).toBeVisible();
    await page.getByTestId("profile-logout-btn").click();
    const logoutDialog = page.getByRole("dialog", { name: "确认退出登录？" });
    await expect(logoutDialog.getByRole("button", { name: "取消" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(logoutDialog).toBeHidden();
    await expect(page.getByTestId("profile-logout-btn")).toBeFocused();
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
  await loginAsGuest(page);
  const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex", "deck-gardevoir-ex"]);
  const noticeBtn = page.getByRole("button", { name: "通知", exact: true });
  await expect(noticeBtn).toHaveAttribute("aria-expanded", "false");
  await noticeBtn.click();
  await expect(noticeBtn).toHaveAttribute("aria-expanded", "true");
  const noticeDialog = page.getByRole("dialog", { name: "通知" });
  await expect(noticeDialog).toBeVisible();
  expect(await noticeDialog.evaluate((el) => el.parentElement === document.body)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(noticeDialog).toHaveCount(0);
  await expect(noticeBtn).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("duel-invite-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "系统设置" }).click();
  await expect(page.getByRole("button", { name: "快速" })).toBeVisible();
  await page.getByTestId("nav-home").click();
  await page.getByText("全部战绩").click();
  await expect(page.getByTestId("match-history-list")).toBeVisible();
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  await page
    .getByTestId("gallery-card-grid")
    .locator('[data-availability="playable"]')
    .first()
    .click();
  await expect(page.getByText("生效规则", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /加入卡组/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId("nav-home").click();
  await page.getByTestId("home-mode-solo_mirror").click();
  await expect(page.locator(".solo-pick")).toHaveCount(0);
  if (!mobile) {
    await expect(page.getByRole("button", { name: /收起/ })).toHaveCount(0);
  }
  await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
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
    await page.getByTestId(`lobby-deck-${deckIds["deck-gardevoir-ex"]}`).click();
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("solo-focus-A").click();
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("solo-focus-B").click();
    await expect(page.getByTestId("solo-focus-B")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId(`lobby-deck-${deckIds["deck-gardevoir-ex"]}`).click();
    await page.getByTestId("solo-focus-A").click();
    await expect(page.getByTestId("solo-focus-A")).toHaveAttribute("aria-pressed", "true");
  }
});

test("Battle preview, pointer drag cancellation and settings", async ({ page }, info) => {
  const mobile = info.project.name.includes("mobile");
  await loginAsGuest(page);
  const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex"]);
  await page.getByTestId("home-mode-solo_mirror").click();
  if (mobile) await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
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
      // Start with a shallow ~22-deg diagonal swipe (|dx| > lift) to verify wide-angle mobile drag never drops selection
      const shallowX = x + (tx >= x ? 44 : -44);
      const shallowY = y - 18;
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 4; i++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x + ((shallowX - x) * i) / 4, y: y + ((shallowY - y) * i) / 4 }],
        });
      await expect(page.getByTestId("drag-preview")).toBeVisible();
      for (let i = 1; i <= 6; i++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: shallowX + ((tx - shallowX) * i) / 6, y: shallowY + ((ty - shallowY) * i) / 6 },
          ],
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

gardevoirTest("8. Gardevoir ex: Embrace and counters", async ({ page, dealURL }, testInfo) => {
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  const isMobile = testInfo.project.name.includes("mobile");
  await watchBattleMotion(page);
  await loginAsGuest(page, undefined, dealURL);

  const capture = async (stage: string) => {
    const prefix = process.env.OPD_BATTLE_CAPTURE;
    if (!prefix) return;
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: prefix + "-" + testInfo.project.name + "-" + stage + ".png",
      animations: "disabled",
    });
  };
  // Switch animation speed to fast for deterministic E2E timing
  await page.getByTestId("nav-profile").click();
  await page.getByTestId("profile-tab-settings").click();
  await page.getByRole("button", { name: "快速" }).click();

  // Import two deterministic verification standard decks via DecksScreen UI
  const scope = {
    catalogNamespace: "verification" as const,
    contentVersion: "verification",
    format: "standard" as const,
  };
  const gardevoirCode = encodeDeckShare({
    ...scope,
    cards: [
      { printId: "cn:32004", count: 4 }, // 拉鲁拉丝 (only Basic -> guaranteed start)
      { printId: "cn:31029", count: 4 }, // 奇鲁莉安
      { printId: "cn:12713", count: 4 }, // 沙奈朵ex
      { printId: "cn:30008", count: 4 }, // 神奇糖果
      { printId: "cn:32007", count: 4 }, // 巢穴球
      { printId: "cn:881", count: 4 }, // 高级球
      { printId: "cn:9001", count: 4 }, // 博士的研究
      { printId: "cn:5", count: 32 }, // 基本超能量
    ],
  });
  const flutterCode = encodeDeckShare({
    ...scope,
    cards: [
      { printId: "cn:16275", count: 4 }, // 振翼发 (only Basic -> guaranteed start)
      { printId: "cn:32007", count: 4 }, // 巢穴球
      { printId: "cn:5", count: 52 }, // 基本超能量
    ],
  });

  await page.getByTestId("nav-decks").click();
  for (const [name, code] of [
    ["沙奈朵测试A", gardevoirCode],
    ["振翼发测试B", flutterCode],
  ] as const) {
    await page.getByTestId("import-deck-open-btn").click();
    const importDialog = page.getByTestId("import-deck-modal");
    await importDialog.getByPlaceholder("卡组名称").fill(name);
    await importDialog.getByPlaceholder("粘贴 OPD3-... 卡组代码").fill(code);
    const saveDeckResp = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith("/decks") && r.request().method() === "POST" && r.ok(),
    );
    await page.getByRole("button", { name: "确认导入" }).click();
    await saveDeckResp;
    await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
    await page.getByTestId("builder-back-btn").click();
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }

  // Launch Solo Mirror with Seat A = 沙奈朵测试A and Seat B = 振翼发测试B
  await page.getByTestId("nav-play").click();
  await page.getByTestId("mode-tab-solo_mirror").click();
  const deckGrid = page.getByTestId("lobby-deck-grid");
  await deckGrid.getByRole("button", { name: /沙奈朵测试A/ }).click();
  await page.getByTestId("solo-focus-B").click();
  if (isMobile) {
    await page.getByRole("button", { name: "关闭卡组详情" }).click();
  }
  await deckGrid.getByRole("button", { name: /振翼发测试B/ }).click();
  await page.getByTestId("launch-match-btn").click();

  await completePreMatchToBattle(page, true);
  const battleScreen = page.getByTestId("battle-screen");
  await expect(battleScreen).toHaveAttribute("data-battle-window", "M");

  const waitCmd = async (trigger: () => Promise<void>) => {
    const cmdPromise = page.waitForResponse(
      (r) => r.url().includes("/commands?as=") && r.status() === 200,
    );
    const viewPromise = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith("/view") &&
        r.request().method() === "GET" &&
        r.status() === 200,
    );
    await trigger();
    await cmdPromise;
    await viewPromise;
    await page.waitForTimeout(60);
  };

  const dismissMobileSheet = async () => {
    const closeBtn = page.getByTestId("mobile-battle-sheet-close");
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    }
  };

  const playNonTargetedCard = async (cardName: string): Promise<boolean> => {
    const handCard = page
      .getByTestId("player-hand")
      .locator(`.opd-playable-glow[data-card-name="${cardName}"]`)
      .first();
    if ((await handCard.count()) === 0) return false;
    await handCard.scrollIntoViewIfNeeded();
    await handCard.click();
    const actionBtn = page
      .locator('[data-testid="action-play-basic-btn"], [data-testid="action-play-trainer-btn"]')
      .first();
    const frosted = page.getByTestId("frosted-drop-zone");
    if (await actionBtn.isVisible().catch(() => false)) {
      await waitCmd(() => actionBtn.click());
      return true;
    }
    if (await frosted.isVisible().catch(() => false)) {
      await waitCmd(() => frosted.click());
      return true;
    }
    await dismissMobileSheet();
    return false;
  };

  const resolveSearchModal = async (preferredNames: string[]) => {
    const modal = page.getByTestId("deck-search-modal");
    if (!(await modal.isVisible().catch(() => false))) return;
    await expect(modal.locator("input")).toHaveCount(0);
    const confirm = page.getByTestId("deck-search-confirm-btn");
    const selectableLabel = modal.locator(".prompt-section-label.mint");
    const beforeLabelBox = await selectableLabel.boundingBox();
    if (await confirm.isEnabled()) {
      await expect(confirm).toHaveText("不选择");
      await expect(confirm).toHaveAttribute("data-intent", "secondary");
      await capture("empty-search");
    }
    const sortBtn = modal.getByTestId("search-sort-name-btn");
    if ((await sortBtn.count()) > 0) {
      await expect(sortBtn).toHaveAttribute("aria-pressed", "false");
    }
    let picked = false;
    for (const name of preferredNames) {
      const cand = modal.locator(`.search-card-tile [data-card-name="${name}"]`).first();
      if ((await cand.count()) > 0) {
        await cand.click();
        picked = true;
        break;
      }
    }
    if (!picked) {
      const firstCand = modal.locator(".search-card-tile [data-card-print-id]").first();
      if ((await firstCand.count()) > 0) await firstCand.click();
    }
    const afterLabelBox = await selectableLabel.boundingBox();
    if (beforeLabelBox && afterLabelBox) {
      expect(Math.abs(afterLabelBox.y - beforeLabelBox.y)).toBeLessThanOrEqual(2);
    }
    await capture("picked-search");
    await waitCmd(() => page.getByTestId("deck-search-confirm-btn").click());
  };

  const playUltraBall = async (preferredSearch: string[]): Promise<boolean> => {
    if (!(await playNonTargetedCard("高级球"))) return false;
    const tray = page.getByTestId("hand-discard-tray");
    if (!(await tray.isVisible().catch(() => false))) return false;
    // Prefer discarding 基本超能量 so Seat A builds discard Psychic energy for Embrace
    const energies = tray.locator(
      '.prompt-hand-tray-item:has(.pzoom) [data-card-name="基本超能量"]',
    );
    let picked = 0;
    const energyCount = await energies.count();
    for (let i = 0; i < Math.min(2, energyCount); i++) {
      await energies.nth(i).click();
      picked++;
    }
    if (picked < 2) {
      const others = tray.locator(
        '.prompt-hand-tray-item:has(.pzoom) [data-card-print-id]:not([data-card-name="基本超能量"])',
      );
      const otherCount = await others.count();
      for (let i = 0; i < otherCount && picked < 2; i++) {
        await others.nth(i).click();
        picked++;
      }
    }
    const confirmBtn = page.getByTestId("hand-tray-confirm-btn");
    await expect(confirmBtn).toBeEnabled();
    await waitCmd(() => confirmBtn.click());
    await resolveSearchModal(preferredSearch);
    return true;
  };

  const assertMobileInlineSeamBannerNoOverlap = async (bannerTestId: string) => {
    if (!isMobile) return;
    await expect(page.locator(".opd-lunge-up")).toHaveCount(0);
    const banner = page.locator(`.table-mid [data-testid="${bannerTestId}"]`);
    await expect(banner).toBeVisible();
    const bannerBox = (await banner.boundingBox())!;
    const oppActiveBox = (await page
      .locator('[data-board-owner="opp"][data-board-slot="0"]')
      .boundingBox())!;
    const selfActiveBox = (await page
      .locator('[data-board-owner="self"][data-board-slot="0"]')
      .boundingBox())!;
    expect(bannerBox.y).toBeGreaterThanOrEqual(oppActiveBox.y + oppActiveBox.height - 2);
    expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(selfActiveBox.y + 2);
    await assertNoHorizontalOverflow(page);
  };

  let embraceVerified = false;
  let allocateVerified = false;
  let mobileBannerVerified = !isMobile;
  let seatBAttached = 0;

  for (let step = 0; step < 24 && (!embraceVerified || !allocateVerified); step++) {
    const currentSeat = await battleScreen.getAttribute("data-battle-current");
    const turnNum = Number(await battleScreen.getAttribute("data-battle-turn"));

    if (currentSeat === "A") {
      // 1. Ensure Seat A has a Bench Pokemon (slot 1) so Gardevoir ex avoids Flutter Mane Active lock AND Seat B has a Bench target
      const benchSlot1 = page.locator('[data-board-owner="self"][data-board-slot="1"]');
      if ((await benchSlot1.count()) === 0) {
        if (!(await playNonTargetedCard("拉鲁拉丝"))) {
          if (await playNonTargetedCard("巢穴球")) {
            await resolveSearchModal(["拉鲁拉丝"]);
          }
        }
      }

      // 2. Evolve Bench slot 1 if pieces are already in hand, then build discard >= 2 Psychic energies
      const tryEvolveBench1 = async () => {
        const currentBenchName = (await benchSlot1.count())
          ? await benchSlot1.locator("[data-card-name]").first().getAttribute("data-card-name")
          : null;
        if (currentBenchName === "拉鲁拉丝") {
          const candy = page
            .getByTestId("player-hand")
            .locator('.opd-playable-glow[data-card-name="神奇糖果"]')
            .first();
          const gardInHand = page
            .getByTestId("player-hand")
            .locator('[data-card-name="沙奈朵ex"]')
            .first();
          if ((await candy.count()) > 0 && (await gardInHand.count()) > 0) {
            await candy.scrollIntoViewIfNeeded();
            await candy.click();
            if (!mobileBannerVerified) {
              await assertMobileInlineSeamBannerNoOverlap("board-mode-banner");
              mobileBannerVerified = true;
            }
            const benchTarget = benchSlot1.locator(".opd-target-pulse").first();
            if ((await benchTarget.count()) > 0) {
              await benchTarget.click();
              await gardInHand.scrollIntoViewIfNeeded();
              await waitCmd(() => gardInHand.click());
            } else {
              await page.keyboard.press("Escape");
            }
          } else {
            const kirlia = page
              .getByTestId("player-hand")
              .locator('.opd-playable-glow[data-card-name="奇鲁莉安"]')
              .first();
            if ((await kirlia.count()) > 0) {
              await kirlia.scrollIntoViewIfNeeded();
              await kirlia.click();
              const benchTarget = benchSlot1.locator(".opd-target-pulse").first();
              if ((await benchTarget.count()) > 0) {
                await waitCmd(() => benchTarget.click());
              } else {
                await page.keyboard.press("Escape");
              }
            }
          }
        } else if (currentBenchName === "奇鲁莉安") {
          const gard = page
            .getByTestId("player-hand")
            .locator('.opd-playable-glow[data-card-name="沙奈朵ex"]')
            .first();
          if ((await gard.count()) > 0) {
            await gard.scrollIntoViewIfNeeded();
            await gard.click();
            const benchTarget = benchSlot1.locator(".opd-target-pulse").first();
            if ((await benchTarget.count()) > 0) {
              await waitCmd(() => benchTarget.click());
            } else {
              await page.keyboard.press("Escape");
            }
          }
        }
      };

      await tryEvolveBench1();

      const benchCardName = (await benchSlot1.count())
        ? await benchSlot1.locator("[data-card-name]").first().getAttribute("data-card-name")
        : null;

      if (!embraceVerified) {
        const searchOrder =
          benchCardName === "奇鲁莉安"
            ? ["沙奈朵ex", "拉鲁拉丝"]
            : ["沙奈朵ex", "奇鲁莉安", "拉鲁拉丝"];
        await playUltraBall(searchOrder);
        await tryEvolveBench1();
        const afterUltraName = (await benchSlot1.count())
          ? await benchSlot1.locator("[data-card-name]").first().getAttribute("data-card-name")
          : null;
        if (turnNum >= 2 && (afterUltraName !== "沙奈朵ex" || !embraceVerified)) {
          await playNonTargetedCard("博士的研究");
          await tryEvolveBench1();
        }
      }

      // 4. D1-1: Verify continuous Gardevoir ex Embrace >= 2 times WITHOUT exiting embrace mode!
      const benchNowName = (await benchSlot1.count())
        ? await benchSlot1.locator("[data-card-name]").first().getAttribute("data-card-name")
        : null;
      if (!embraceVerified && benchNowName === "沙奈朵ex") {
        const boardBounds = await battleScreen.boundingBox();
        await benchSlot1.locator("[data-card-print-id]").first().click();
        const embraceBtn = page.getByTestId("ability-btn-script");
        const embraceText = (await embraceBtn.isVisible().catch(() => false))
          ? ((await embraceBtn.textContent()) ?? "")
          : "";
        const psychicMatch = /可选×(\d+)/.exec(embraceText);
        const discardPsychic = psychicMatch ? Number(psychicMatch[1]) : 0;
        if (discardPsychic >= 2) {
          expect(await battleScreen.boundingBox()).toEqual(boardBounds);
          await capture("action-menu");
          if (isMobile) {
            await page.getByRole("button", { name: "查看详情与附着" }).click();
            const sheet = page.getByTestId("mobile-battle-sheet");
            await expect(sheet).toContainText("备战");
            await expect(sheet.locator('[data-card-name="沙奈朵ex"]').first()).toBeVisible();
            await capture("bench-detail");
            await dismissMobileSheet();
            await benchSlot1.locator("[data-card-print-id]").first().click();
          } else {
            await expect(page.locator(".inspector-stack").first()).toContainText("备战");
            await capture("bench-detail");
          }
          await embraceBtn.click();
          const embraceBanner = page.locator(
            '[data-testid="board-mode-banner"][data-mode="card_action"]',
          );
          await expect(embraceBanner).toBeVisible();
          await assertMobileInlineSeamBannerNoOverlap("board-mode-banner");
          mobileBannerVerified = true;

          expect(await battleScreen.boundingBox()).toEqual(boardBounds);
          await expect(page.getByTestId("pass-turn-btn")).toBeDisabled();
          await capture("choose-target");
          // Charge #1 on Bench Gardevoir ex (310 HP -> 290 HP)
          await waitCmd(() => benchSlot1.locator("[data-card-print-id]").first().click());
          // Must remain in continuous embrace mode after commandPending transitions true -> false!
          await expect(embraceBanner).toBeVisible();
          await expectFx(page, "evolve", { where: "self:1" });
          await expectFx(page, "ability", { where: "self:1" });
          await expectFx(page, "energy", { from: "self:discard", where: "self:1" });

          // The target ring remains visible without a tag over the damage badge.
          await expect(benchSlot1.locator(".opd-target-pulse")).toBeVisible();
          await expect(page.getByTestId("field-tag-self-1")).toHaveCount(0);
          await capture("repeat-target");
          // Charge #2 on Bench Gardevoir ex (290 HP -> 270 HP) without re-opening ability popover
          await waitCmd(() => benchSlot1.locator("[data-card-print-id]").first().click());
          embraceVerified = true;

          const doneBtn = page.getByTestId("card-action-done-btn");
          if (await doneBtn.isVisible().catch(() => false)) {
            await doneBtn.click();
          }
        } else {
          await page.keyboard.press("Escape");
        }
      }
    } else if (currentSeat === "B") {
      // Attach 1 Basic Psychic Energy to Active Flutter Mane per turn (up to 3)
      if (seatBAttached < 3) {
        const energy = page
          .getByTestId("player-hand")
          .locator('.opd-playable-glow[data-card-name="基本超能量"]')
          .first();
        if ((await energy.count()) > 0) {
          await energy.scrollIntoViewIfNeeded();
          await energy.click();
          const selfActive = page.locator('[data-field-slot="0"] .opd-target-pulse').first();
          if ((await selfActive.count()) > 0) {
            await waitCmd(() => selfActive.click());
            seatBAttached++;
          } else {
            await page.keyboard.press("Escape");
          }
        }
      }

      // Once Embrace is verified, Seat B has 3 energies, and Seat A has a bench Pokemon -> declare E0030 飞来横祸!
      const oppBench1 = page.locator('[data-board-owner="opp"][data-board-slot="1"]');
      if (
        embraceVerified &&
        !allocateVerified &&
        seatBAttached >= 3 &&
        (await oppBench1.count()) > 0
      ) {
        // Keep B's perspective for the authorized prize face and flight to B's hand.
        await page.getByTestId("solo-auto-switch-toggle").uncheck();
        await page.locator('[data-field-slot="0"] [data-card-print-id]').first().click();
        const atkBtn = page.getByTestId("attack-btn-E0030");
        if (
          (await atkBtn.isVisible().catch(() => false)) &&
          (await atkBtn.isEnabled().catch(() => false))
        ) {
          await waitCmd(() => atkBtn.click());
          const allocBanner = page.locator(
            '[data-testid="board-prompt-banner"][data-prompt-kind="allocate_counters"]',
          );
          await expect(allocBanner).toBeVisible();
          await assertMobileInlineSeamBannerNoOverlap("board-prompt-banner");
          await assertNoHorizontalOverflow(page);

          if (isMobile) {
            // D1-3: Mobile narrow-screen tap-card +1 & independent >= 24x24px - button
            await expect(page.getByTestId("alloc-inc-1")).toHaveCount(0);
            await expect(page.getByTestId("alloc-mobile-pill-1")).toContainText("0");
            const oppBenchCard = oppBench1.locator("[data-card-print-id]").first();
            await oppBenchCard.click();
            await oppBenchCard.click();
            await expect(page.getByTestId("alloc-mobile-pill-1")).toContainText("2 个");

            const decBtn = page.getByTestId("alloc-dec-1");
            await expect(decBtn).toBeVisible();
            const decBox = (await decBtn.boundingBox())!;
            expect(decBox.width).toBeGreaterThanOrEqual(24);
            expect(decBox.height).toBeGreaterThanOrEqual(24);
            await decBtn.click();
            await expect(page.getByTestId("alloc-mobile-pill-1")).toContainText("1 个");

            await oppBenchCard.click();
            await expect(page.getByTestId("alloc-mobile-pill-1")).toContainText("2 个");
          } else {
            // Desktop: +/- stepper pill
            await page.getByTestId("alloc-inc-1").click();
            await page.getByTestId("alloc-inc-1").click();
            await expect(page.getByTestId("alloc-count-1")).toHaveText("2");
            await page.getByTestId("alloc-dec-1").click();
            await expect(page.getByTestId("alloc-count-1")).toHaveText("1");
            await page.getByTestId("alloc-inc-1").click();
            await expect(page.getByTestId("alloc-count-1")).toHaveText("2");
          }

          await capture("allocation-preview");
          await waitCmd(() => page.getByTestId("allocate-confirm-btn").click());
          allocateVerified = true;
          break;
        } else {
          await page.keyboard.press("Escape");
        }
      }
    }

    // Pass turn cleanly if still in main phase
    const passBtn = page.getByTestId("pass-turn-btn");
    if (await passBtn.isEnabled().catch(() => false)) {
      await waitCmd(() => passBtn.click());
    }
  }

  expect(embraceVerified).toBe(true);
  expect(allocateVerified).toBe(true);
  expect(mobileBannerVerified).toBe(true);

  await checkPrizeTake(page, waitCmd);

  // D2-3: Clickable .log-card chip opens card-zoom-modal on both Desktop & Mobile
  if (isMobile) {
    await page.getByTestId("mobile-battle-drawer-btn").click();
    const chip = page
      .getByTestId("mobile-battle-sheet")
      .locator('[data-testid^="log-card-chip-"]')
      .first();
    await expect(chip).toBeVisible();
    await chip.click();
  } else {
    const chip = page
      .getByTestId("battle-right-sidebar")
      .locator('[data-testid^="log-card-chip-"]')
      .first();
    await expect(chip).toBeVisible();
    await chip.click();
  }
  await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-zoom-modal")).toHaveCount(0);

  await assertNoHorizontalOverflow(page);
  expect(consoleErrors).toEqual([]);
});

test("9. Dark playmat contrast, entity zoom collection, pure battle arena, mobile touch HUD, and battle settings persistence", async ({
  page,
}, testInfo) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  const isMobile = testInfo.project.name.includes("mobile");
  await loginAsGuest(page);
  const deckIds = await seedVerificationDecks(page, ["deck-charizard-ex"]);

  // Select the dark playmat ("极夜星海") under Profile -> Cosmetics and wait for server sync
  await page.getByTestId("nav-profile").click();
  await page.getByTestId("profile-tab-cosmetics").click();
  const saveCosmeticsResp = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith("/profile") && r.request().method() === "PATCH" && r.ok(),
  );
  await page.getByTestId("cosmetic-playmat-polar-starlight").click();
  await saveCosmeticsResp;
  await expect(page.getByTestId("cosmetics-mini-preview")).toHaveAttribute(
    "data-preview-playmat",
    "polar-starlight",
  );

  // Launch Solo Mirror into live battle
  await page.getByTestId("nav-home").click();
  await page.getByTestId("home-mode-solo_mirror").click();
  if (isMobile) {
    await page.getByTestId(`lobby-deck-${deckIds["deck-charizard-ex"]}`).click();
  }
  await page.getByTestId("launch-match-btn").click();
  await completePreMatchToBattle(page, true);

  const battleScreen = page.getByTestId("battle-screen");
  await expect(battleScreen).toHaveAttribute("data-battle-window", "M");
  await expect(battleScreen).toHaveAttribute("data-playmat-tone", "dark");
  await assertNoHorizontalOverflow(page);

  const oppHandBadge = page.getByTestId("opp-hand-count-badge");
  await expect(oppHandBadge).toBeVisible();
  await expect(oppHandBadge).toContainText("手牌 ");

  const waitCmd = async (trigger: () => Promise<void>) => {
    const cmdPromise = page.waitForResponse(
      (r) => r.url().includes("/commands?as=") && r.status() === 200,
    );
    const viewPromise = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith("/view") &&
        r.request().method() === "GET" &&
        r.status() === 200,
    );
    await trigger();
    await cmdPromise;
    await viewPromise;
    await page.waitForTimeout(80);
  };

  // Attach 1 hand energy or tool to own Active Pokémon (advance turn if opening hand lacks one)
  let attachedToActive = false;
  for (let attempt = 0; attempt < 4 && !attachedToActive; attempt += 1) {
    const attachable = page
      .getByTestId("player-hand")
      .locator(
        '.opd-playable-glow[data-card-name="基本火能量"], .opd-playable-glow[data-card-name="大护符"]',
      )
      .first();
    if ((await attachable.count()) > 0) {
      await attachable.scrollIntoViewIfNeeded();
      await attachable.click();
      const activeTarget = page.locator('[data-field-slot="0"] .opd-target-pulse').first();
      if (await activeTarget.isVisible().catch(() => false)) {
        await waitCmd(() => activeTarget.click());
        attachedToActive = true;
        break;
      }
      await page.keyboard.press("Escape");
    }
    const passBtn = page.getByTestId("pass-turn-btn");
    if (await passBtn.isEnabled().catch(() => false)) {
      await waitCmd(() => passBtn.click());
    } else {
      break;
    }
  }

  // Open entity zoom collection on own Active Pokémon (Desktop right-click / Mobile CDP long-press)
  const selfActiveCard = page
    .locator(
      '[data-board-owner="self"][data-board-slot="0"] > [data-card-print-id]:not(.tool-peek)',
    )
    .first();
  await expect(selfActiveCard).toBeVisible();
  if (isMobile) {
    const activeRect = (await selfActiveCard.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: activeRect.x + activeRect.width / 2, y: activeRect.y + activeRect.height / 2 },
      ],
    });
    await page.waitForTimeout(500);
    await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await selfActiveCard.click({ button: "right" });
    await expect(page.getByTestId("card-zoom-modal")).toBeVisible();
  }

  const activeRole = page.getByTestId("zoom-active-role");
  await expect(activeRole).toBeVisible();
  const initialRoleText = (await activeRole.innerText()).trim();
  expect(initialRoleText).toContain("当前形态");
  if (attachedToActive) {
    const strip = page.getByTestId("zoom-collection-strip");
    await expect(strip).toBeVisible();
    const stripItems = strip.locator('[data-testid^="zoom-collection-item-"]');
    expect(await stripItems.count()).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId("zoom-collection-item-0")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("zoom-collection-item-1").click();
    await expect(page.getByTestId("zoom-collection-item-1")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const updatedRoleText = (await activeRole.innerText()).trim();
    expect(updatedRoleText).not.toBe(initialRoleText);
    expect(updatedRoleText).toMatch(/基本能量|特殊能量|宝可梦道具|充当能量/);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-zoom-modal")).toHaveCount(0);

  const assertLightSurface = async (selector: string) => {
    const rgb = await page.locator(selector).evaluate((el) => {
      const bg = window.getComputedStyle(el).backgroundColor;
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    });
    expect(rgb, `${selector} should render a light background`).not.toBeNull();
    expect(rgb![0]).toBeGreaterThanOrEqual(230);
    expect(rgb![1]).toBeGreaterThanOrEqual(230);
    expect(rgb![2]).toBeGreaterThanOrEqual(230);
  };

  if (!isMobile) {
    // Desktop Pure Battle Arena: collapse sidebar -> full 1280px board + unified light floating dock/HUD + non-blocking log
    await page.getByTestId("collapse-sidebar-btn").click();
    await expect(page.getByTestId("battle-right-sidebar")).toHaveCount(0);
    await expect(battleScreen).toHaveAttribute("data-sidebar-collapsed", "true");
    const expandedBoard = (await page.getByTestId("battle-board-root").boundingBox())!;
    expect(expandedBoard.width).toBeCloseTo(1280, 0);
    await expect(page.getByTestId("collapsed-battle-dock")).toBeVisible();
    await expect(page.getByTestId("collapsed-match-hud")).toBeVisible();
    await assertLightSurface('[data-testid="collapsed-battle-dock"]');
    await assertLightSurface('[data-testid="collapsed-match-hud"]');
    await assertLightSurface('[data-testid="collapsed-quota-strip"] .action-strip');

    await page.getByTestId("collapsed-log-btn").click();
    const floatingLog = page.getByTestId("floating-log-window");
    await expect(floatingLog).toBeVisible();
    await expect(floatingLog.locator("p").first()).toBeVisible();
    const boardNotBlocked = await selfActiveCard.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(topEl && el.contains(topEl));
    });
    expect(boardNotBlocked).toBe(true);
    await page.keyboard.press("Escape");
    await expect(floatingLog).toHaveCount(0);

    await page.getByTestId("expand-sidebar-btn").click();
    await expect(page.getByTestId("battle-right-sidebar")).toBeVisible();
    expect((await page.getByTestId("battle-right-sidebar").boundingBox())?.width).toBeCloseTo(
      320,
      0,
    );
  } else {
    // Mobile touch HUD: zero fake status/home chrome, self-status anchor, quota tooltip, and bottom-docked popover
    await expect(page.locator(".m-status, .m-home")).toHaveCount(0);
    await expect(page.getByTestId("mobile-self-status")).toBeVisible();

    await page.getByTestId("quota-attach").click();
    const quotaTip = page.getByTestId("mobile-quota-tip");
    await expect(quotaTip).toBeVisible();
    await expect(quotaTip).toContainText("附能");
    await quotaTip.click();
    await expect(quotaTip).toHaveCount(0);

    await selfActiveCard.click();
    const popover = page.getByTestId("field-action-popover");
    await expect(popover).toBeVisible();
    const popoverBox = (await popover.boundingBox())!;
    const oppActiveBox = (await page
      .locator('[data-board-owner="opp"][data-board-slot="0"]')
      .boundingBox())!;
    const selfActiveBox = (await page
      .locator('[data-board-owner="self"][data-board-slot="0"]')
      .boundingBox())!;
    expect(popoverBox.y).toBeGreaterThanOrEqual(oppActiveBox.y + oppActiveBox.height - 2);
    expect(popoverBox.y).toBeGreaterThanOrEqual(selfActiveBox.y + selfActiveBox.height - 2);
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);

    // Wide-mobile & short-mobile full-bleed verification (no 390px letterbox gap, 1:1 safe-area scale var)
    await page.setViewportSize({ width: 520, height: 844 });
    const wideBoard = page.getByTestId("battle-board-root");
    await expect(wideBoard).toHaveAttribute("data-wide-mobile", "true");
    const wideBox = (await wideBoard.boundingBox())!;
    expect(wideBox.width).toBeCloseTo(520, 0);
    expect(wideBox.height).toBeCloseTo(844, 0);
    const widePlayersBox = (await page.locator(".mobile-players").boundingBox())!;
    expect(widePlayersBox.width).toBeLessThanOrEqual(560);
    await assertNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 375, height: 667 });
    await expect(wideBoard).toHaveAttribute("data-wide-mobile", "true");
    const seBox = (await wideBoard.boundingBox())!;
    expect(seBox.width).toBeCloseTo(375, 0);
    expect(seBox.height).toBeCloseTo(667, 0);
    // CSS bounds can resize before React renders the new viewport scale.
    await expect
      .poll(() =>
        wideBoard.evaluate((el) =>
          Number.parseFloat((el as HTMLElement).style.getPropertyValue("--battle-scale")),
        ),
      )
      .toBeCloseTo(667 / 844, 2);
    await assertNoHorizontalOverflow(page);

    // Stage 2: Landscape phone touch (844x390) switches to landscape 960x800 pure arena instead of 0.46x portrait shrink
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(battleScreen).toHaveAttribute("data-board-layout", "landscape");
    await expect(battleScreen).toHaveAttribute("data-touch", "true");
    await expect(battleScreen).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect(battleScreen).toHaveClass(/web-match/);
    await expect(page.getByTestId("battle-right-sidebar")).toHaveCount(0);
    await expect(page.getByTestId("expand-sidebar-btn")).toHaveCount(0);
    await expect(page.getByTestId("collapsed-match-hud")).toBeVisible();
    await expect(page.getByTestId("collapsed-battle-dock")).toBeVisible();
    await expect(page.getByTestId("collapsed-detail-btn")).toBeVisible();
    await expect(page.getByTestId("collapsed-quota-strip")).toBeVisible();
    await assertLightSurface('[data-testid="collapsed-battle-dock"]');
    await assertLightSurface('[data-testid="collapsed-match-hud"]');
    await assertLightSurface('[data-testid="collapsed-quota-strip"] .action-strip');
    const landBox = (await wideBoard.boundingBox())!;
    expect(landBox.width).toBeCloseTo(844, 0);
    expect(landBox.height).toBeCloseTo(390, 0);
    await expect
      .poll(() =>
        wideBoard.evaluate((el) =>
          Number.parseFloat((el as HTMLElement).style.getPropertyValue("--battle-scale")),
        ),
      )
      .toBeCloseTo(390 / 800, 2);
    const landPassBox = (await page.getByTestId("pass-turn-btn").boundingBox())!;
    expect(landPassBox.x).toBeGreaterThanOrEqual(0);
    expect(landPassBox.x + landPassBox.width).toBeLessThanOrEqual(844);
    expect(landPassBox.y).toBeGreaterThanOrEqual(0);
    expect(landPassBox.y + landPassBox.height).toBeLessThanOrEqual(390);
    const landActiveClickable = await selfActiveCard.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(topEl && el.contains(topEl));
    });
    expect(landActiveClickable).toBe(true);
    await page.getByTestId("collapsed-detail-btn").click();
    await expect(page.getByTestId("mobile-battle-sheet")).toBeVisible();
    await page.getByTestId("mobile-battle-sheet-close").click();
    await expect(page.getByTestId("mobile-battle-sheet")).toHaveCount(0);
    await page.getByTestId("collapsed-log-btn").click();
    await expect(page.getByTestId("floating-log-window")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("floating-log-window")).toHaveCount(0);
    await page.getByTestId("quota-attach").click();
    await expect(page.getByTestId("mobile-quota-tip")).toBeVisible();
    await page.getByTestId("mobile-quota-tip").click();
    await expect(page.getByTestId("mobile-quota-tip")).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(battleScreen).toHaveAttribute("data-board-layout", "portrait");
    await expect(wideBoard).toHaveAttribute("data-wide-mobile", "false");
  }

  // Dual-platform battle settings persistence across full page reload
  await page.getByRole("button", { name: "对战设置" }).click();
  await page.getByLabel("招式二次确认").check();
  await expect(page.getByLabel("招式二次确认")).toBeChecked();
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.getByTestId("battle-screen")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("battle-screen")).toHaveAttribute("data-playmat-tone", "dark");
  await page.getByRole("button", { name: "对战设置" }).click();
  await expect(page.getByLabel("招式二次确认")).toBeChecked();
  await page.keyboard.press("Escape");

  await assertNoHorizontalOverflow(page);
  expect(consoleErrors).toEqual([]);
});

test("format-scoped catalog switches the effective face and prevents saving an incompatible deck", async ({
  page,
}, testInfo) => {
  const pages: string[] = [],
    previews: string[] = [],
    lookups: string[] = [],
    unbounded: string[] = [];
  await page.route("**/api/catalog/formats/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch();
    const body = await response.json();
    const format = body.format as string;
    if (url.pathname.endsWith("/prints")) {
      (url.searchParams.get("limit") === "1" ? previews : pages).push(format);
      expect(Number(url.searchParams.get("limit"))).toBeLessThanOrEqual(48);
      // Reuse an existing physical print with a distinct public summary in this format.
      const row = body.rows.find((item: { printId: string }) => item.printId === "cn:209");
      if (format === "expanded" && row) row.name = "历史赛制伊布";
    } else if (url.pathname.endsWith("/lookup")) {
      lookups.push(format + ":" + url.searchParams.get("ids"));
      if (format === "expanded" && body.cards["cn:209"]) {
        body.cards["cn:209"].name = "历史赛制伊布";
        body.cards["cn:209"].hp = 80;
      }
    } else {
      unbounded.push(url.pathname);
    }
    await route.fulfill({ response, json: body });
  });
  await loginAsGuest(page);
  // With no saved decks login must not request any format faces.
  expect(pages).toEqual([]);
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  const grid = page.getByTestId("gallery-card-grid");
  await expect(grid.locator('[data-card-print-id="cn:209"]')).toHaveAttribute("aria-label", "伊布");
  // Dev StrictMode can abort and reissue an initial request. No other format loads,
  // and the count must stay fixed when the completed page is revisited below.
  expect([...new Set(pages)]).toEqual(["standard"]);
  const initialStandardPages = pages.length;
  expect(lookups).toEqual([]);
  await page.getByTestId("gallery-filter-btn").click();
  await expect(page.getByTestId("filter-format-all")).toHaveCount(0);
  await page.getByTestId("filter-format-picker").click();
  await page.getByTestId("filter-format-expanded").click();
  await expect.poll(() => previews).toContain("expanded");
  await page.getByTestId("filter-close-btn").click();
  await expect(grid.locator('[data-card-print-id="cn:209"]')).toHaveAttribute("aria-label", "伊布");
  await page.getByTestId("gallery-filter-btn").click();
  await page.getByTestId("filter-format-picker").click();
  await page.getByTestId("filter-format-expanded").click();
  await page.getByTestId("filter-apply-btn").click();
  await expect(page.getByTestId("gallery-format-label")).toContainText("开放");
  await expect(grid.locator('[data-card-print-id="cn:209"]')).toHaveAttribute(
    "aria-label",
    "历史赛制伊布",
  );

  await grid.locator('[data-card-print-id="cn:209"]').click();
  await expect(page.getByTestId("effective-card-rules")).toContainText("HP 80");
  await expect(page.getByTestId("effective-card-rules")).not.toContainText("HP 60");
  await page.getByRole("button", { name: "关闭卡图预览" }).click();

  // Repeated switches reuse each format's cache, and never mix rule versions.
  await page.getByTestId("gallery-filter-btn").click();
  await page.getByTestId("filter-format-picker").click();
  await page.getByTestId("filter-format-standard").click();
  await page.getByTestId("filter-apply-btn").click();
  await expect(grid.locator('[data-card-print-id="cn:209"]')).toHaveAttribute("aria-label", "伊布");
  expect(pages.filter((f) => f === "standard")).toHaveLength(initialStandardPages);
  expect(lookups).toContain("expanded:cn:209");
  expect(unbounded).toEqual([]);

  // The lobby must reject a legal saved deck from a different format.
  const ids = await seedVerificationDecks(page, ["deck-charizard-ex", "deck-porygon-reversal"]);
  await page.getByTestId("nav-play").click();
  await page.getByTestId("format-toggle-picker").click();
  await page.getByTestId("format-toggle-expanded").click();
  await expect(page.getByTestId(`lobby-deck-${ids["deck-charizard-ex"]}`)).toHaveAttribute(
    "data-deck-legal",
    "false",
  );
  await expect(page.getByTestId(`lobby-deck-${ids["deck-porygon-reversal"]}`)).toHaveAttribute(
    "data-deck-legal",
    "true",
  );

  // The deck's own format governs construction and no incompatible format change is saved.
  await page.getByTestId("nav-decks").click();
  await page.getByTestId(`edit-deck-${ids["deck-porygon-reversal"]}`).click();
  const builderFormat = page.getByTestId("builder-format-picker");
  await expect(builderFormat).toContainText("开放");
  await builderFormat.click();
  await page.getByTestId("builder-format-standard").click();
  await expect(builderFormat).toContainText("开放");
  await expect(
    page.getByText("这套卡组包含目标赛制不可用卡牌，请先移除再切换赛制。"),
  ).toBeVisible();
  if (testInfo.project.name.includes("mobile")) {
    await page.getByRole("tab", { name: "添加卡牌", exact: true }).click();
  }
  await assertNoHorizontalOverflow(page);
});

test("Manual builder save, discard and return to the selected lobby deck", async ({
  page,
  isMobile,
}) => {
  await loginAsGuest(page);
  const ids = await seedVerificationDecks(page, ["deck-charizard-ex", "deck-gardevoir-ex"]);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().includes("/api/decks/"))
      writes.push(request.url());
  });
  await page.getByTestId("nav-play").click();
  const id = ids["deck-charizard-ex"];
  const card = page.getByTestId("lobby-deck-" + id);
  await card.click();
  await page.getByTestId("lobby-edit-btn").click();
  const name = page.getByTestId("builder-deck-name-input");
  const save = page.getByTestId("builder-save-btn");
  await name.fill("临时修改");
  await page.getByTestId("deck-dec-cn:2").click();
  await page.getByTestId("nav-home").click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(name).toHaveValue("临时修改");
  await page.getByTestId("builder-back-btn").click();
  await page.getByRole("button", { name: "放弃修改" }).click();
  await expect(card).not.toContainText("临时修改");
  expect(writes).toHaveLength(0);
  const edit = page.getByTestId(isMobile ? "lobby-mobile-edit-btn" : "lobby-edit-btn");
  await edit.click();
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  await name.fill("大厅手动保存");
  await save.click();
  await expect(card).toContainText("大厅手动保存");
  await expect(edit).toHaveAccessibleName(/大厅手动保存/);
  expect(writes).toHaveLength(1);
  await edit.click();
  await page.getByTestId("deck-dec-cn:2").click();
  await page.getByTestId("builder-back-btn").click();
  await page.getByRole("button", { name: "保存并离开" }).click();
  await expect(card).toContainText("59/60");
  expect(writes).toHaveLength(2);
  await assertNoHorizontalOverflow(page);
});

test("Builder returns to home and preserves lobby modes and sides", async ({ page, isMobile }) => {
  await loginAsGuest(page);
  await seedVerificationDecks(page, ["deck-charizard-ex", "deck-gardevoir-ex"]);
  const homeEdit = page.getByRole("button", { name: "编辑卡组", exact: true });
  const name = page.getByTestId("builder-deck-name-input");
  const back = page.getByTestId("builder-back-btn");
  await homeEdit.click();
  await expect(back).toHaveAccessibleName("返回主页");
  await back.click();
  await homeEdit.click();
  await name.fill("主页修改");
  await page.getByTestId("builder-save-btn").click();
  await expect(homeEdit).toBeVisible();
  await page.getByTestId("nav-play").click();
  const config = page.getByTestId("lobby-mobile-config-btn");
  const edit = page.getByTestId("lobby-edit-btn");
  await page.getByTestId("mode-tab-solo_mirror").click();
  if (isMobile) await config.click();
  const sideB = page.getByTestId("solo-focus-B");
  await sideB.click();
  const bName = await sideB.locator(".lobby-slot-deck").innerText();
  await edit.click();
  await expect(name).toHaveValue(bName);
  await name.fill("试牌对手");
  await page.getByTestId("builder-save-btn").click();
  if (isMobile) await config.click();
  await expect(sideB).toHaveAttribute("aria-pressed", "true");
  await expect(sideB).toContainText("试牌对手");
  await expect(page.getByTestId("solo-focus-A")).not.toContainText("试牌对手");
  if (isMobile) await page.keyboard.press("Escape");
  await page.getByTestId("mode-tab-ai_practice").click();
  if (isMobile) await config.click();
  const beginner = page.getByTestId("ai-diff-beginner");
  await beginner.click();
  await edit.click();
  await back.click();
  if (isMobile) await config.click();
  await expect(beginner).toHaveClass(/is-active/);
  if (isMobile) await page.keyboard.press("Escape");
  await page.getByTestId("mode-tab-friend_room").click();
  await page.getByTestId(isMobile ? "lobby-mobile-edit-btn" : "lobby-edit-btn").click();
  await back.click();
  await expect(
    page.getByTestId(isMobile ? "lobby-mobile-quick-launch-btn" : "launch-match-btn"),
  ).toContainText(/创建/);
  await assertNoHorizontalOverflow(page);
});
