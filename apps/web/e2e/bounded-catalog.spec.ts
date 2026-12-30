import { expect, test } from "@playwright/test";

// Real package-d server and 21,696 generated discovery-only prints, never private source data.
test.use({ baseURL: "http://127.0.0.1:4176" });
test("large catalog pages, searches, and admits only playable print IDs to a draft", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90_000);
  const urls: URL[] = [],
    pages: Promise<{ bytes: number; count: number; limit: number } | null>[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/catalog/formats/")) urls.push(url);
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (!url.pathname.endsWith("/prints") || !response.ok()) return;
    pages.push(
      response
        .body()
        .then((bytes) => ({
          bytes: bytes.length,
          count: JSON.parse(bytes.toString()).rows.length,
          limit: Number(url.searchParams.get("limit")),
        }))
        .catch((err: unknown) => {
          // A superseded fetch aborted by AbortController after 200 headers arrive loses its
          // Chromium response buffer before CDP can read it; ignore only that expected race.
          const msg = err instanceof Error ? err.message : String(err);
          if (
            msg.includes("Network.getResponseBody") ||
            msg.includes("Response body is not available")
          ) {
            return null;
          }
          throw err;
        }),
    );
  });
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("分页练习员");
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  expect(urls).toEqual([]);
  // Materialize a real empty draft first so that "cannot add" is not just "no deck selected".
  await page.getByTestId("home-create-deck-btn").click();
  await expect(page.getByTestId("builder-draft-empty-state")).toBeVisible();
  const draftCreated = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/decks") && r.ok(),
  );
  const nameField = page.getByTestId("builder-deck-name-input");
  await nameField.fill("分页试牌草稿");
  await nameField.press("Enter");
  await page.getByTestId("builder-save-btn").click();
  const createdDeck = (await (await draftCreated).json()) as { id: string };
  await page.getByTestId("builder-back-btn").click();
  await page.getByTestId("deck-subnav-gallery").click();

  const grid = page.getByTestId("gallery-card-grid"),
    tiles = grid.locator("[data-card-print-id]");
  const total = page.getByTestId("gallery-result-count"),
    pager = page.getByTestId("gallery-pagination");
  await expect(total).toHaveText(String(21696 + 230));
  await expect(tiles).toHaveCount(48);
  const pageIds = () =>
    tiles.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-card-print-id")!));
  const first = await pageIds();
  await pager.getByRole("button", { name: "下一页" }).click();
  await expect(pager).toContainText("第 2 页");
  const second = await pageIds();
  expect(second).toHaveLength(48);
  expect(second.every((id) => !first.includes(id))).toBe(true);
  await pager.getByRole("button", { name: "上一页" }).click();
  await expect(pager).toContainText("第 1 页");
  expect(await pageIds()).toEqual(first);

  const search = page.getByRole("textbox", { name: "搜索卡牌", exact: true });
  await search.fill("测量印刷");
  await expect(total).toHaveText("21696");
  await pager.getByRole("button", { name: "下一页" }).click();
  await expect(pager).toContainText("第 2 页");
  await search.fill("TEST0 004/100");
  await expect(total).toHaveText("1");
  await search.fill("测量印刷");
  await expect(pager).toContainText("第 1 页");
  await search.fill("500003");
  await expect(total).toHaveText("1");
  const only = grid.locator('[data-card-print-id="cn:500003"]');
  await expect(only).toHaveAttribute("data-availability", "catalog_only");
  await only.click();
  const detail = page.getByRole("dialog", { name: "测量印刷3" });
  await expect(detail).toContainText("TEST0 · 004/100");
  await expect(detail).toContainText("尚未核定");
  await expect(detail).toContainText("图鉴收录不代表赛事资格");
  await expect(page.getByTestId("gallery-add")).toHaveCount(0);
  await detail.getByRole("button", { name: "关闭" }).click();
  expect(
    urls.filter(
      (u) =>
        u.pathname.endsWith("/lookup") && u.searchParams.get("ids")?.split(",").includes("500003"),
    ),
  ).toEqual([]);

  await page.getByTestId("deck-subnav-decks").click();
  await page.getByTestId(`edit-deck-${createdDeck.id}`).click();
  if (isMobile) await page.getByTestId("builder-mobile-goto-catalog-btn").click();
  await expect(page.locator('[data-testid^="catalog-add-"]').first()).toBeVisible();
  const picks = page.getByRole("searchbox", { name: "搜索此赛制可用卡牌" });
  await picks.fill("500003");
  await expect(page.getByText("没有匹配的可玩卡牌。")).toBeVisible();
  await expect(page.getByTestId("catalog-add-500003")).toHaveCount(0);
  await picks.fill("");
  const add = page.locator('[data-testid^="catalog-add-"]').first();
  await expect(add).toBeEnabled();
  const picked = (await add.getAttribute("data-testid"))!.slice("catalog-add-".length);
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" && new URL(r.url()).pathname.includes("/decks/") && r.ok(),
  );
  await add.click();
  await page.getByTestId("builder-save-btn").click();
  await saved;
  if (isMobile) await page.getByRole("tab", { name: "当前卡组 (1/60)" }).click();
  await expect(page.getByTestId("builder-draft-empty-state")).toHaveCount(0);
  await expect
    .poll(() =>
      urls.some((u) => u.pathname.endsWith("/lookup") && u.searchParams.get("ids") === picked),
    )
    .toBe(true);
  expect(urls.every((u) => u.pathname.endsWith("/prints") || u.pathname.endsWith("/lookup"))).toBe(
    true,
  );
  expect(urls.some((u) => u.searchParams.has("cursor"))).toBe(true);
  const responses = (await Promise.all(pages)).filter((body) => body !== null);
  expect(responses.length).toBeGreaterThan(5);
  for (const body of responses) {
    expect(body.count).toBeLessThanOrEqual(body.limit);
    expect(body.limit).toBeLessThanOrEqual(48);
    expect(body.bytes).toBeLessThan(65536);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
