import { test, expect, type Page } from "@playwright/test";

async function guest(page: Page) {
  await page.goto("/");
  await page.getByTestId("guest-entry-btn").click();
  await page.getByTestId("onboard-nickname-input").fill("赛制测试员");
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
}

test("browse a large manifest by group, date and keyboard without requesting faces", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
  const loads: string[] = [];
  const ids = Array.from({ length: 96 }, (_, i) => "era-test-" + i);
  await page.route("**/api/catalog", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const [i, id] of ids.entries()) {
      body.formats.push(id);
      body.formatMeta[id] = {
        id,
        name: "练习环境 " + i,
        ...(i < 95
          ? { eraId: "G-" + i, startsOn: "2025-06-" + String((i % 28) + 1).padStart(2, "0") }
          : {}),
      };
      body.formatRevisions[id] = "b".repeat(64);
    }
    await route.fulfill({ response, json: body });
  });
  page.on("request", (r) => {
    if (r.url().includes("/api/catalog/formats/")) loads.push(new URL(r.url()).pathname);
  });
  await guest(page);
  await page.getByTestId("nav-play").click();
  const picker = page.getByTestId("format-toggle-picker");
  await picker.focus();
  await page.keyboard.press("Enter");
  const search = page.getByRole("searchbox", { name: "搜索赛制" });
  await expect(search).toBeFocused();
  for (const group of ["标准", "开放", "历史 · 2025 年", "历史 · 日期未标注"])
    await expect(page.getByRole("group", { name: group, exact: true })).toHaveCount(1);
  await search.fill("G-42 2025-06");
  await expect(page.getByTestId("format-toggle-era-test-42")).toBeVisible();
  await search.press("ArrowDown");
  await expect(page.getByTestId("format-toggle-era-test-42")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(picker).toBeFocused();
  await expect(picker).toContainText("练习环境 42");
  expect(loads).toEqual([]);
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  await expect(page.getByTestId("gallery-result-count")).toBeVisible();
  await page.getByTestId("gallery-filter-btn").click();
  const gp = page.getByTestId("filter-format-picker");
  await gp.click();
  await search.fill("no such format");
  await expect(
    page.getByRole("status", { name: "" }).filter({ hasText: "没有匹配的赛制" }),
  ).toBeVisible();
  await search.press("Escape");
  await expect(gp).toBeFocused();
  await gp.click();
  await search.fill("开放");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("filter-apply-btn")).toBeEnabled();
  await page.getByTestId("filter-apply-btn").click();
  await expect(page.getByTestId("gallery-format-label")).toContainText("开放");
  expect([...new Set(loads)]).toEqual([
    "/api/catalog/formats/standard/prints",
    "/api/catalog/formats/expanded/prints",
  ]);
  // A one-row count preview cannot stand in for the chosen format's first page.
  await expect(page.getByTestId("gallery-result-count")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test("Chromium revalidates the public profile on the wire and reuses the cached body", async ({
  page,
}) => {
  const path = "/api/catalog/formats/standard/prints?availability=playable&limit=8";
  const network = await page.context().newCDPSession(page);
  await network.send("Network.enable");
  const ids = new Set<string>(),
    statuses = new Map<string, number>();
  network.on("Network.requestWillBeSent", (e) => {
    if (new URL(e.request.url).pathname + new URL(e.request.url).search === path)
      ids.add(e.requestId);
  });
  network.on("Network.responseReceivedExtraInfo", (e) => {
    statuses.set(e.requestId, e.statusCode);
  });
  try {
    await page.goto("/");
    await expect(page.getByTestId("guest-entry-btn")).toBeVisible();
    const faces = await page.evaluate(async (path) => {
      const read = async () => {
        const r = await fetch(path);
        return { status: r.status, text: await r.text() };
      };
      return [await read(), await read()];
    }, path);
    expect(faces[0]?.status).toBe(200);
    expect(faces[1]).toEqual(faces[0]);
    await expect.poll(() => [...ids].map((id) => statuses.get(id))).toEqual([200, 304]);
  } finally {
    await network.detach();
  }
});

test("transient errors retry; a publish between manifest and faces offers a safe reload", async ({
  page,
}) => {
  let mode: "fail" | "stale" | "current" = "fail";
  await page.route("**/api/catalog/formats/standard/prints?**", async (route) => {
    if (mode === "fail") return route.fulfill({ status: 503, body: "temporary" });
    const r = await route.fetch();
    const body = await r.json();
    if (mode === "stale") body.formatRevision = "c".repeat(64);
    return route.fulfill({ response: r, json: body });
  });
  await guest(page);
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  const retry = page.getByRole("button", { name: "重试", exact: true });
  await expect(retry).toBeVisible();
  mode = "stale";
  await retry.click();
  const reload = page.getByRole("button", { name: "刷新目录" });
  await expect(reload).toBeVisible();
  await expect(page.getByTestId("gallery-card-grid").locator("[data-card-print-id]")).toHaveCount(
    0,
  );
  mode = "current";
  await reload.click();
  await page.getByTestId("nav-decks").click();
  await page.getByTestId("deck-subnav-gallery").click();
  await expect(page.getByTestId("gallery-result-count")).toBeVisible();
});
