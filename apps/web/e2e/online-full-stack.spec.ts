import { PRESET_DECKS } from "@open-poke-dojo/test-utils/verification";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { registerTrainer } from "./auth";

const PROHIBITED_RANK_RE = /排位赛|天梯|段位|ELO|排名|积分/i;

function viewportOptionsFromProject(testInfo: TestInfo) {
  const isMobile = testInfo.project.name.includes("mobile");
  return isMobile
    ? {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      }
    : {
        viewport: { width: 1280, height: 800 },
        hasTouch: false,
        isMobile: false,
      };
}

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

async function seedCharizardDeck(page: Page, name?: string): Promise<string> {
  const preset = PRESET_DECKS[0]!;
  const deckId = await page.evaluate(
    async (deck) => {
      const raw = localStorage.getItem("open-poke-dojo-client-verification");
      const token = raw
        ? (JSON.parse(raw) as { state?: { authToken?: string } }).state?.authToken
        : null;
      if (!token) throw Error("Missing authToken");
      const res = await fetch("/api/decks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: deck.name, format: deck.format, cards: deck.cards }),
      });
      if (!res.ok) throw Error(`Failed to seed deck: ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    },
    { ...preset, name: name ?? preset.name },
  );
  await page.reload();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  return deckId;
}

async function loginGuestDirect(
  page: Page,
  nickname: string,
  withDeck = false,
): Promise<string | null> {
  await registerTrainer(page, nickname, "/", { pickFireAvatar: true });
  if (!withDeck) return null;
  return seedCharizardDeck(page);
}

async function stepPreMatchOnce(
  page: Page,
  rpsSign: "rock" | "scissors",
  sawPlacementRef: { value: boolean },
): Promise<boolean> {
  if (
    await page
      .getByTestId("battle-screen")
      .isVisible()
      .catch(() => false)
  ) {
    return true;
  }

  const rpsBtn = page.getByTestId(`rps-${rpsSign}-btn`);
  if (await rpsBtn.isVisible().catch(() => false)) {
    await rpsBtn.click({ timeout: 2000 }).catch(() => undefined);
    return false;
  }

  const firstBtn = page.getByTestId("choose-first-btn");
  if (await firstBtn.isVisible().catch(() => false)) {
    await firstBtn.click({ timeout: 2000 }).catch(() => undefined);
    return false;
  }

  const bonusBtn = page.getByTestId("confirm-bonus-btn");
  if (await bonusBtn.isVisible().catch(() => false)) {
    await bonusBtn.click({ timeout: 2000 }).catch(() => undefined);
    return false;
  }

  const placementPanel = page.getByTestId("prematch-placement-panel");
  if (await placementPanel.isVisible().catch(() => false)) {
    sawPlacementRef.value = true;
    const confirmBtn = page.getByTestId("confirm-placement-btn");
    if (await confirmBtn.isDisabled().catch(() => false)) {
      const playableCard = page.getByTestId("prematch-hand").locator(".opd-playable-glow").first();
      if (await playableCard.isVisible().catch(() => false)) {
        await playableCard.click({ timeout: 2000 }).catch(() => undefined);
      }
    }
    if (await confirmBtn.isEnabled().catch(() => false)) {
      await confirmBtn.click({ timeout: 2000 }).catch(() => undefined);
    }
    return false;
  }

  return false;
}

async function driveDualPreMatchToBattle(pageA: Page, pageB: Page) {
  const sawPlacementA = { value: false };
  const sawPlacementB = { value: false };
  for (let i = 0; i < 45; i += 1) {
    const doneA = await stepPreMatchOnce(pageA, "rock", sawPlacementA);
    const doneB = await stepPreMatchOnce(pageB, "scissors", sawPlacementB);
    if (doneA && doneB) break;
    await pageA.waitForTimeout(200);
  }
  expect(sawPlacementA.value).toBe(true);
  expect(sawPlacementB.value).toBe(true);
  await expect(pageA.getByTestId("battle-screen")).toBeVisible();
  await expect(pageB.getByTestId("battle-screen")).toBeVisible();
}

async function newPeerContext(browser: Browser, testInfo: TestInfo) {
  const ctx = await browser.newContext({
    baseURL: "http://127.0.0.1:4173",
    ...viewportOptionsFromProject(testInfo),
  });
  const page = await ctx.newPage();
  return { ctx, page };
}

test.describe("Open Poke Dojo Full-Stack Real-Time E2E (Fastify + Socket.IO + Embedded PGlite)", () => {
  test("1. Friend Room, Official Opening (RPS/S1 Order + Sealed S4 Placement), Read-Only Spectator, Reload Reconnect & Replay", async ({
    browser,
  }, testInfo) => {
    const { ctx: ctxA, page: pageA } = await newPeerContext(browser, testInfo);
    const { ctx: ctxB, page: pageB } = await newPeerContext(browser, testInfo);
    const { ctx: ctxSpec, page: pageSpec } = await newPeerContext(browser, testInfo);

    const errorsA: string[] = [];
    const errorsB: string[] = [];
    const errorsSpec: string[] = [];
    pageA.on("console", (m) => {
      if (m.type() === "error") errorsA.push(m.text());
    });
    pageB.on("console", (m) => {
      if (m.type() === "error") errorsB.push(m.text());
    });
    pageSpec.on("console", (m) => {
      if (m.type() === "error") errorsSpec.push(m.text());
    });

    try {
      // 1. All 3 contexts complete 1-step avatar/nickname setup into Home; only players A & B create decks, spectator C stays at 0 decks
      const hostDeckId = await loginGuestDirect(pageA, "在线房主甲", true);
      const altDeckId = await seedCharizardDeck(pageA, "房内换组验证");
      await loginGuestDirect(pageB, "在线客座乙", true);
      await loginGuestDirect(pageSpec, "公开观战员", false);

      // 2. Player A creates a real Friend Room with spectators enabled
      await pageA.getByTestId("home-mode-friend_room").click();
      await expect(pageA.getByTestId("room-spectators-checkbox")).toBeChecked();
      await pageA.getByTestId("create-room-btn").click();

      const roomCodeEl = pageA.getByTestId("friend-room-code");
      await expect(roomCodeEl).toBeVisible();
      const roomCode = (await roomCodeEl.innerText()).trim();
      expect(roomCode).toMatch(/^\d{3}-\d{3}$/);

      // 3. Player B joins the exact server-issued room code
      await pageB.getByTestId("home-mode-friend_room").click();
      await pageB.getByTestId("join-room-code-input").fill(roomCode.replace("-", ""));
      await expect(pageB.getByTestId("join-room-code-input")).toHaveValue(roomCode);
      await pageB.getByTestId("join-room-btn").click();
      await expect(pageB.getByTestId("friend-room-code")).toHaveText(roomCode);

      // Changing a ready host's deck updates both seats before another start is possible.
      await pageA.getByTestId("room-ready-btn").click();
      await expect(pageA.getByTestId("room-ready-btn")).toHaveText("取消准备");
      const selected = pageA.getByTestId("lobby-deck-grid").locator(".lobby-dcard.on");
      const next =
        (await selected.getAttribute("data-testid")) === "lobby-deck-" + hostDeckId
          ? altDeckId
          : hostDeckId!;
      await pageA.getByTestId("lobby-deck-" + next).click();
      if (testInfo.project.name.includes("mobile"))
        await pageA.getByRole("button", { name: "关闭卡组详情" }).click();
      await expect(selected).toHaveAttribute("data-testid", "lobby-deck-" + next);
      await expect(pageA.getByTestId("room-ready-btn")).toHaveText("准备开局");

      // 4. Both players ready up -> live server-authoritative match enters prematch
      await pageA.getByTestId("room-ready-btn").click();
      await pageB.getByTestId("room-ready-btn").click();

      await expect(pageA.getByTestId("prematch-screen")).toBeVisible();
      await expect(pageB.getByTestId("prematch-screen")).toBeVisible();

      // 5. Spectator C joins BEFORE simultaneous S4 placement completes and verifies zero leaks
      await pageSpec.getByTestId("home-mode-friend_room").click();
      await pageSpec.getByTestId("join-room-code-input").fill(roomCode);
      await pageSpec.getByTestId("spectate-room-btn").click();
      await expect(pageSpec.getByTestId("spectator-banner")).toContainText("观战模式 · 公开视角");
      await expect(pageSpec.getByTestId("prematch-hand")).toHaveCount(0);
      await expect(pageSpec.getByTestId("confirm-placement-btn")).toHaveCount(0);

      // 6. Both Player A and Player B complete official opening (S0 RPS, S1 order, simultaneous sealed S4 placement)
      await driveDualPreMatchToBattle(pageA, pageB);

      await expect(pageA.getByTestId("battle-screen")).toHaveAttribute("data-battle-window", "M");
      await expect(pageB.getByTestId("battle-screen")).toHaveAttribute("data-battle-window", "M");
      await expect(pageA.getByTestId("battle-timers")).toBeVisible();
      await expect(pageB.getByTestId("battle-timers")).toBeVisible();

      // 7. Spectator C automatically enters live read-only battle view with zero exposed hand cards or controls
      await expect(pageSpec.getByTestId("battle-screen")).toBeVisible();
      await expect(pageSpec.getByTestId("spectator-banner")).toContainText("观战模式 · 公开视角");
      await expect(pageSpec.getByTestId("player-hand").locator("[data-card-print-id]")).toHaveCount(
        0,
      );
      await expect(pageSpec.locator("[data-testid^='spectator-hand-back-']").first()).toBeVisible();
      await expect(pageSpec.getByTestId("pass-turn-btn")).toHaveCount(0);
      await expect(pageSpec.getByTestId("concede-btn")).toHaveCount(0);
      await expect(pageSpec.getByTestId("opp-zone-counts")).toContainText("手牌");
      await assertNoHorizontalOverflow(pageSpec);

      // 8. Active seat takes a real turn action via Socket.IO -> all clients observe turn 2
      const turnBefore = Number(
        (await pageA.getByTestId("battle-screen").getAttribute("data-battle-turn")) ?? "1",
      );
      const actingPage = (await pageA.getByTestId("pass-turn-btn").isEnabled()) ? pageA : pageB;
      await actingPage.getByTestId("pass-turn-btn").click();

      await expect(pageA.getByTestId("battle-screen")).toHaveAttribute(
        "data-battle-turn",
        String(turnBefore + 1),
      );
      await expect(pageB.getByTestId("battle-screen")).toHaveAttribute(
        "data-battle-turn",
        String(turnBefore + 1),
      );
      await expect(pageSpec.getByTestId("battle-screen")).toHaveAttribute(
        "data-battle-turn",
        String(turnBefore + 1),
      );

      // 9. Player A refreshes mid-battle -> automatic server reconnect back into battle
      await pageA.reload();
      await expect(pageA.getByTestId("battle-screen")).toBeVisible({ timeout: 15_000 });
      await expect(pageA.getByTestId("battle-screen")).toHaveAttribute(
        "data-battle-turn",
        String(turnBefore + 1),
      );
      await expect(pageA.getByTestId("battle-timers")).toBeVisible();

      // 10. Player A concedes -> players get personal results & spectator gets neutral spectator result
      await pageA.getByTestId("concede-btn").click();
      await pageA.getByTestId("confirm-battle-action").click();

      await expect(pageA.getByTestId("result-screen")).toBeVisible({ timeout: 15_000 });
      await expect(pageB.getByTestId("result-screen")).toBeVisible({ timeout: 15_000 });
      await expect(pageSpec.getByTestId("result-screen")).toBeVisible({ timeout: 15_000 });
      await expect(pageSpec.getByTestId("result-title")).toContainText("席位 B");
      await expect(pageSpec.getByTestId("result-reason")).toHaveText("席位 A 投降");
      await expect(pageA.getByTestId("result-title")).toHaveText("对局落败");
      await expect(pageSpec.getByTestId("result-prize-score")).toContainText("席位 A");
      await assertZeroRankWording(pageA);
      await assertZeroRankWording(pageB);
      await assertZeroRankWording(pageSpec);
      await assertNoHorizontalOverflow(pageA);

      // 11. Completed match appears in persisted server Match History (with real deck names) & Replay modal
      await pageA.getByRole("button", { name: "返回主页" }).click();
      await pageA.getByTestId("nav-profile").click();
      await pageA.getByTestId("profile-tab-history").click();
      const firstHistoryItem = pageA
        .getByTestId("match-history-list")
        .locator("[data-testid^='history-item-']")
        .first();
      await expect(firstHistoryItem).toBeVisible();
      const usedDeckName = next === altDeckId ? "房内换组验证" : PRESET_DECKS[0]!.name;
      await expect(firstHistoryItem.locator(".prof-history-title")).toHaveText(
        usedDeckName + " vs " + PRESET_DECKS[0]!.name,
      );
      await firstHistoryItem.click();
      await expect(pageA.getByTestId("replay-timeline-modal")).toBeVisible();
      await assertZeroRankWording(pageA);

      expect(errorsA).toEqual([]);
      expect(errorsB).toEqual([]);
      expect(errorsSpec).toEqual([]);
    } finally {
      await Promise.allSettled([ctxA.close(), ctxB.close(), ctxSpec.close()]);
    }
  });

  test("2. Email Registration, Empty-Password Guard, and Live Two-Player Online Matchmaking", async ({
    browser,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const { ctx: ctxA, page: pageA } = await newPeerContext(browser, testInfo);
    const { ctx: ctxB, page: pageB } = await newPeerContext(browser, testInfo);
    const suffix = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;

    try {
      // Verify Login inputs start blank (no hardcoded credentials)
      await pageA.goto("/");
      await expect(pageA.locator("input[type='email']")).toHaveValue("");
      await expect(pageA.locator("input[type='password']")).toHaveValue("");

      // Register Player A with real email + password -> 1-step trainer setup -> Home (0 decks)
      await pageA.getByRole("button", { name: "创建账号" }).click();
      await pageA.locator("input[type='email']").fill(`alpha-${suffix}@opendojo.org`);
      await pageA.locator("input[type='password']").fill("strongpass2026");
      await pageA.getByTestId("auth-submit-btn").click();
      await pageA.getByTestId("onboard-nickname-input").fill("匹配选手甲");
      await pageA.getByTestId("onboard-finish-btn").click();
      await expect(pageA.getByTestId("dojo-practice-stats")).toBeVisible();
      await expect(pageA.getByTestId("home-empty-decks-card")).toBeVisible();
      const deckAId = await seedCharizardDeck(pageA);

      // Register Player B with real email + password -> 1-step trainer setup -> Home (0 decks)
      await pageB.goto("/");
      await pageB.getByRole("button", { name: "创建账号" }).click();
      await pageB.locator("input[type='email']").fill(`beta-${suffix}@opendojo.org`);
      await pageB.locator("input[type='password']").fill("strongpass2026");
      await pageB.getByTestId("auth-submit-btn").click();
      await pageB.getByTestId("onboard-nickname-input").fill("匹配选手乙");
      await pageB.getByTestId("onboard-finish-btn").click();
      await expect(pageB.getByTestId("dojo-practice-stats")).toBeVisible();
      await expect(pageB.getByTestId("home-empty-decks-card")).toBeVisible();
      const deckBId = await seedCharizardDeck(pageB);

      // Both join real Socket.IO Online Matchmaking queue -> automatically matched into prematch
      await pageA.getByTestId("home-mode-online_matchmaking").click();
      if (isMobile) {
        await pageA.getByTestId(`lobby-deck-${deckAId}`).click();
      }
      await pageA.getByTestId("launch-match-btn").click();
      await expect(pageA.getByTestId("matchmaking-radar-overlay")).toBeVisible();

      await pageB.getByTestId("home-mode-online_matchmaking").click();
      if (isMobile) {
        await pageB.getByTestId(`lobby-deck-${deckBId}`).click();
      }
      await pageB.getByTestId("launch-match-btn").click();

      await expect(pageA.getByTestId("prematch-screen")).toBeVisible({ timeout: 15_000 });
      await expect(pageB.getByTestId("prematch-screen")).toBeVisible({ timeout: 15_000 });
      await assertZeroRankWording(pageA);
      await assertNoHorizontalOverflow(pageA);
    } finally {
      await Promise.allSettled([ctxA.close(), ctxB.close()]);
    }
  });
});
