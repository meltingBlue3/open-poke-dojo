import { expect, test, type Page } from "@playwright/test";
import { completePreMatchToBattle } from "./board";
test.use({ baseURL: "http://127.0.0.1:4174" });
const SAMPLE_PLAIN_DECK = {
  name: "基础验证",
  format: "standard",
  cards: [
    { printId: "cn:209", count: 1 },
    { printId: "cn:1", count: 59 },
  ],
};
async function enter(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      "open-poke-dojo-client-verification",
      JSON.stringify({ state: { authToken: "wrong", decks: [{ name: "历史验证卡组" }] } }),
    ),
  );
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("卡组测试员");
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  await expect(page.getByTestId("home-empty-decks-card")).toBeVisible();
  await expect(page.getByText("历史验证卡组")).toHaveCount(0);
  const deckId = await page.evaluate(async (deck) => {
    const raw = localStorage.getItem("open-poke-dojo-client-package");
    const token = raw
      ? (JSON.parse(raw) as { state?: { authToken?: string } }).state?.authToken
      : null;
    if (!token) throw Error("Missing package authToken");
    const res = await fetch("/api/decks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(deck),
    });
    if (!res.ok) throw Error(`Failed to seed package deck: ${res.status}`);
    return ((await res.json()) as { id: string }).id;
  }, SAMPLE_PLAIN_DECK);
  await page.reload();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  return deckId;
}
test("packaged catalog supports ordered shares, rejects foreign codes and deals public test hands", async ({
  page,
}) => {
  await enter(page);
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  await page.getByTestId("gallery-filter-btn").click();
  await page.getByTestId("filter-format-picker").click();
  await expect(page.getByTestId("filter-format-standard")).toBeVisible();
  await expect(page.getByTestId("filter-format-expanded")).toHaveCount(0);
  await page.getByTestId("filter-close-btn").click();
  await page.getByTestId("deck-subnav-decks").click();
  await page.locator("[data-testid^='deck-more-']").first().click();
  await page.locator("[data-testid^='export-deck-']").first().click();
  const code = await page.getByLabel("卡组代码", { exact: true }).inputValue();
  expect(code).toMatch(/^OPD3-/u);
  await page.getByTestId("export-tab-text").click();
  const textExport = await page.getByLabel("文本卡表", { exact: true }).inputValue();
  expect(textExport).toContain("# 宝可梦");
  await page.getByLabel("关闭导出").click();
  await page.getByTestId("import-deck-open-btn").click();
  await page.getByTestId("import-format-picker").click();
  await expect(page.getByTestId("import-format-standard")).toBeVisible();
  await expect(page.getByTestId("import-format-expanded")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const field = page.getByPlaceholder("粘贴 OPD3-... 卡组代码");
  await field.fill("OPD1-209x1-1x59");
  await page.getByText("确认导入", { exact: true }).click();
  await expect(page.getByText(/卡组代码无效/)).toBeVisible();
  await field.fill(code);
  await page.getByText("确认导入", { exact: true }).click();
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  await page.getByTestId("builder-format-picker").click();
  await expect(page.getByTestId("builder-format-standard")).toBeVisible();
  await expect(page.getByTestId("builder-format-expanded")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId("open-test-hand-btn").click();
  await expect(page.getByTestId("test-hand-count")).toHaveText("7");
  await page.getByTestId("test-hand-draw-one-btn").click();
  await expect(page.getByTestId("test-hand-count")).toHaveText("8");
  await page.getByTestId("test-hand-prize-toggle-btn").click();
  await expect(page.getByTestId("test-hand-prizes").locator("[data-card-print-id]")).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("replacing a match waits for the original concession and recovers from a failed request", async ({
  page,
}) => {
  const deckId = await enter(page);
  const started: string[] = [];
  page.on("response", async (r) => {
    if (r.ok() && r.url().endsWith("/api/matches/mirror")) started.push((await r.json()).matchId);
  });
  const launch = async () => {
    await page.getByTestId("home-mode-solo_mirror").click();
    await page.getByTestId(`lobby-deck-${deckId}`).click();
    await page.getByTestId("launch-match-btn").click();
  };
  await launch();
  await completePreMatchToBattle(page, true, true);
  expect(started).toHaveLength(1);
  const board = page.getByTestId("battle-screen");
  const replace = async () => {
    await page.getByTestId("battle-leave-btn").click();
    await launch();
    await page.getByTestId("guard-confirm-replace-btn").click();
  };
  await page.route("**/concede?as=*", (route) => route.abort("failed"), { times: 1 });
  await replace();
  await expect(board).toHaveAttribute("data-battle-turn", "1");
  expect(started).toHaveLength(1);
  await page.reload();
  await expect(board).toHaveAttribute("data-battle-turn", "1");
  await replace();
  await expect(page.getByTestId("prematch-screen")).toBeVisible();
  await expect.poll(() => started.length).toBe(2);
  expect(started[1]).not.toBe(started[0]);
});
async function submit(page: Page, id: string) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/commands?as=")),
    page.getByTestId(id).click(),
  ]);
  expect((await response.json()).status).toBe("accepted");
}
test("package mirror retries a lost start, resumes on reload and ends after five attacks", async ({
  page,
}) => {
  const deckId = await enter(page);
  const starts: string[] = [],
    leaks: string[] = [];
  await page.route("**/api/matches/mirror", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    starts.push(data.matchId);
    expect(data.envelope.mode).toBe("solo_mirror");
    if (starts.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });
  page.on("response", async (r) => {
    if (r.ok() && r.url().includes("/api/matches/")) {
      const text = await r.text().catch(() => "");
      if (
        /"(seed|binding|contentDigest|intentDigest|openingSnapshot|stateSnapshot|definitionId|commitVersion)"\s*:/u.test(
          text,
        )
      )
        leaks.push(r.url());
    }
  });
  await page.getByTestId("home-mode-solo_mirror").click();
  await page.getByTestId("format-toggle-picker").click();
  await expect(page.getByTestId("format-toggle-standard")).toBeVisible();
  await expect(page.getByTestId("format-toggle-expanded")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId(`lobby-deck-${deckId}`).click();
  await page.getByTestId("solo-focus-B").click();
  if (
    await page
      .getByTestId("lobby-mobile-drawer")
      .isVisible()
      .catch(() => false)
  ) {
    await page.keyboard.press("Escape");
  }
  await page.getByTestId(`lobby-deck-${deckId}`).click();
  await page.getByTestId("launch-match-btn").click();
  await completePreMatchToBattle(page, true, true);
  expect(starts).toHaveLength(2);
  expect(starts[0]).toBe(starts[1]);
  const board = page.getByTestId("battle-screen");
  for (let turn = 1; turn <= 6; turn++) {
    await expect(board).toHaveAttribute("data-battle-turn", String(turn));
    await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
    if (turn <= 2) {
      await page.getByTestId("player-hand").locator('[data-card-print-id="cn:1"]').last().click();
      const [attachResp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/commands?as=")),
        page.locator('[data-field-slot="0"] [data-card-print-id]').click(),
      ]);
      expect((await attachResp.json()).status).toBe("accepted");
      await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
    }
    if (turn === 2) {
      await page.reload();
      await expect(board).toHaveAttribute("data-battle-turn", "2");
      await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
    }
    if (turn === 1) await submit(page, "pass-turn-btn");
    else {
      await page.locator('[data-field-slot="0"] [data-card-print-id]').click();
      await submit(page, "attack-btn-slot.bite");
    }
  }
  await submit(page, "prize-slot-btn-0");
  await expect(page.getByTestId("result-screen")).toBeVisible();
  expect(leaks).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("text import reports a bad print and accepts comments and duplicate lines", async ({
  page,
}) => {
  const requestedFormats: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/api\/catalog\/formats\/[^/]+$/u.test(path)) requestedFormats.push(path);
  });
  await enter(page);
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("import-deck-open-btn").click();
  const field = page.getByLabel("卡组代码或卡表");
  const submit = page.getByRole("button", { name: "确认导入" });
  await field.fill("# Created by: tcg.mik.moe\n\n1 伊布 CN 1");
  await expect(page.getByText(/第3行/)).toBeVisible();
  await expect(submit).toBeDisabled();
  const valid =
    "# Created by: tcg.mik.moe\n\n1 伊布 CN 209\n29 基本草能量 CN 1\n30 基本草能量 CN 1";
  // Even an OK response cannot install a preview resolved against a different release.
  await page.route(
    "**/api/decks/import",
    async (route) => {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      const body = await response.json();
      expect(route.request().postDataJSON()).toMatchObject({
        format: "standard",
        catalogNamespace: body.catalogNamespace,
        contentVersion: body.contentVersion,
        formatRevision: body.formatRevision,
      });
      await route.fulfill({ response, json: { ...body, contentVersion: "stale-release" } });
    },
    { times: 1 },
  );
  await field.fill(valid);
  await expect(page.getByText(/卡池版本已更新/)).toBeVisible();
  await expect(submit).toBeDisabled();
  // A new input must clear both the stale preview and any prior diagnostics.
  await field.fill(valid + "\n# 同一张卡表");
  await expect(page.getByText("60 张", { exact: true })).toBeVisible();
  await submit.click();
  await expect(page.getByTestId("builder-legality-status")).toContainText("60/60");
  expect(requestedFormats).toEqual([]);
});
