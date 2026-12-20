import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

let lab: ChildProcess;
function ready(action?: "switch" | "restart") {
  return new Promise<void>((done, fail) => {
    const exited = () => fail(Error("Browser fixture failed"));
    lab.once("exit", exited);
    lab.once("message", () => {
      lab.off("exit", exited);
      done();
    });
    if (action) lab.send(action);
  });
}
test.beforeAll(async () => {
  lab = fork("tests/rehearsal-browser.ts", [], {
    cwd: resolve("../.."),
    execArgv: ["--import", "tsx"],
  });
  await ready();
});
test.afterAll(async () => {
  if (!lab?.connected) return;
  const exited = once(lab, "exit");
  lab.send("close");
  await exited;
});
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const fit = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
async function enter(page: Page) {
  await page.goto("/");
  await button(page, "进入演练").click();
  await expect(page.getByRole("heading", { name: "标准赛制 · 目录 1" })).toBeVisible();
}

test("CP49/50 isolated builder never imports legacy storage, saves ordered drafts and shares a verified deck", async ({
  page,
}, info) => {
  const assets: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "image") assets.push(r.url());
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "open-poke-dojo-client-v1",
      JSON.stringify({
        state: {
          decks: [
            {
              id: "old",
              name: "历史验证卡组",
              cards: [
                { printId: 9001, count: 1 },
                { printId: 9002, count: 1 },
              ],
            },
          ],
        },
      }),
    ),
  );
  await enter(page);
  await expect(page.getByText("历史验证卡组")).toHaveCount(0);
  await expect(button(page, "开始试牌")).toBeDisabled();
  await button(page, "导入").click();
  await page.getByLabel("导入分享码").fill("OPD1-9001x1-9002x1");
  await button(page, "检查并导入").click();
  await expect(page.getByText(/无法确认分享码/)).toBeVisible();
  await button(page, "新建").click();
  await page.getByLabel("卡组名称").fill("测试卡组");
  await expect(button(page, "保存草稿")).toBeEnabled();
  await page.route("**/api/v2/decks/validate", (route) => route.abort(), { times: 1 });
  await page.getByLabel("伊布张数").fill("5");
  await expect(button(page, "重新检查")).toBeVisible();
  await expect(page.getByText("正在检查卡组…")).toHaveCount(0);
  await expect(button(page, "保存草稿")).toBeDisabled();
  await button(page, "重新检查").click();
  await expect(page.getByLabel("伊布张数")).toHaveValue("5");
  await expect(page.getByLabel("卡组名称")).toHaveValue("测试卡组");
  await expect(page.getByText(/第 1 行 · 伊布 · 超过/)).toBeVisible();
  await button(page, "保存草稿").click();
  await expect(page.getByText("已保存「测试卡组」")).toBeVisible();
  await page.getByLabel("伊布张数").fill("1");
  await page.getByLabel("基本草能量张数").fill("59");
  await button(page, "保存卡组").click();
  await expect(button(page, "开始试牌")).toBeEnabled();
  await fit(page);
  await page.screenshot({ path: info.outputPath("builder.png"), fullPage: true });
  await button(page, "试抽").click();
  await expect(page.getByTestId("practice-hand").locator("[data-card-print-id]")).toHaveCount(7);
  await button(page, "抽 1 张").click();
  await expect(page.getByTestId("practice-hand").locator("[data-card-print-id]")).toHaveCount(8);
  await button(page, "查看奖赏卡").click();
  await expect(page.getByTestId("practice-prizes").locator("[data-card-print-id]")).toHaveCount(6);
  await button(page, "分享").click();
  const code = await page.getByLabel("分享码", { exact: true }).inputValue();
  expect(code).toMatch(/^OPD2-/);
  await page.reload();
  await button(page, "导入").click();
  await page.getByLabel("导入分享码").fill(" " + code);
  await button(page, "检查并导入").click();
  await expect(page.getByText(/无法确认分享码/)).toBeVisible();
  await page.getByLabel("导入分享码").fill(code);
  await button(page, "检查并导入").click();
  await expect(page.getByLabel("卡组名称")).toHaveValue("导入卡组");
  await expect(page.getByLabel("伊布张数")).toHaveValue("1");
  await expect(page.getByLabel("基本草能量张数")).toHaveValue("59");
  await button(page, "测试卡组").click();
  await page.getByLabel("卡组名称").fill("修订卡组");
  await button(page, "保存卡组").click();
  await expect(page.getByText("已选卡组发生变化，请重新确认两席卡组。")).toBeVisible();
  for (const seat of ["A", "B"]) {
    const picker = page.getByLabel(seat + " 席卡组");
    await expect(picker).toHaveValue("");
    await expect(button(page, "开始试牌")).toBeDisabled();
    await picker.selectOption({ label: "修订卡组" });
  }
  await expect(button(page, "开始试牌")).toBeEnabled();
  await button(page, "删除卡组").click();
  await button(page, "确认删除").click();
  await expect(button(page, "修订卡组")).toHaveCount(0);
  await expect(button(page, "开始试牌")).toBeDisabled();
  expect(assets.filter((url) => /card-art|\.webp/u.test(url))).toEqual([]);
  await fit(page);
});

async function submit(page: Page, testId: string) {
  const [ack] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/commands"), { timeout: 12000 }),
    page.getByTestId(testId).click(),
  ]);
  expect((await ack.json()).status).toBe("accepted");
}
async function setup(page: Page) {
  for (let i = 0; i < 16; i++) {
    const options = page
      .locator(
        '[data-testid="battle-screen"],[data-testid="switch-to-pending-seat-btn"],[data-testid="choose-first-btn"],[data-testid="confirm-placement-btn"],[data-testid="confirm-bonus-btn"]',
      )
      .first();
    await expect(options).toBeVisible();
    const choice = await options.getAttribute("data-testid");
    if (choice === "battle-screen") return;
    if (choice === "switch-to-pending-seat-btn") {
      const seat = page.url().endsWith("/A") ? "B" : "A";
      await options.click();
      await expect(page).toHaveURL(new RegExp("/" + seat + "$"));
      await expect(page.getByTestId("switch-to-pending-seat-btn")).toHaveCount(0);
      continue;
    }
    if (choice === "choose-first-btn") {
      await submit(page, page.url().endsWith("/A") ? "choose-first-btn" : "choose-second-btn");
    } else if (choice === "confirm-bonus-btn") {
      await button(page, "0").click();
      await submit(page, choice);
    } else {
      const confirm = page.getByTestId("confirm-placement-btn");
      if (await confirm.isDisabled())
        await page.getByTestId("prematch-hand").locator('[data-card-print-id="209"]').click();
      await submit(page, "confirm-placement-btn");
    }
    await expect(page.getByTestId(choice!)).toHaveCount(0);
  }
  throw Error("Setup did not finish");
}

test("CP36/52 mirror from lost start through a new release, restart, spectator resync and a six-turn natural result", async ({
  page,
  browser,
}, info) => {
  const spectator = await browser.newPage({
    viewport: page.viewportSize(),
    isMobile: info.project.use.isMobile ?? false,
    hasTouch: info.project.use.hasTouch ?? false,
  });
  const viewUrls: string[] = [];
  const leaks: string[] = [];
  spectator.on("response", async (response) => {
    if (!response.url().includes("/api/v2/matches/") || !response.ok()) return;
    const body = await response.json().catch(() => null);
    if (!body?.envelope) return;
    viewUrls.push(response.url());
    if (
      body.envelope.prompt ||
      body.envelope.legalActions.length ||
      body.envelope.view.players.A.hand ||
      body.envelope.view.players.B.hand ||
      /commitVersion|bindingDigest|candidateDigest|decisionDigest|privateKey|seed|deckRevision|expectedCatalog/.test(
        JSON.stringify(body),
      )
    )
      leaks.push(response.url());
  });
  try {
    await enter(page);
    await page.getByLabel("伊布张数").fill("1");
    await page.getByLabel("基本草能量张数").fill("59");
    await button(page, "保存卡组").click();
    await page.getByLabel("允许凭对局号观战").check();
    await expect(button(page, "开始试牌")).toBeEnabled();
    const selection = await page.getByLabel("A 席卡组").inputValue();
    const revision = selection.split("/")[1];
    let id = "";
    await page.route(
      "**/api/v2/matches",
      async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        const result = await route.fetch();
        id = (await result.json()).envelope.matchId;
        await route.abort();
      },
      { times: 1 },
    );
    await button(page, "开始试牌").click();
    await expect(button(page, "确认原开局请求")).toBeEnabled();
    // Changing the saved deck must not change the start we are confirming.
    await page.getByLabel("卡组名称").fill("已改名卡组");
    await button(page, "保存卡组").click();
    await expect(page.getByText("已保存「已改名卡组」")).toBeVisible();
    await page.reload();
    await expect(button(page, "已改名卡组")).toBeVisible();
    await expect(page.getByLabel("允许凭对局号观战")).toBeChecked();
    await expect(page.getByLabel("允许凭对局号观战")).toBeDisabled();
    await expect(page.getByText("原开局请求 · 目录 1")).toBeVisible();
    for (const seat of ["A", "B"]) {
      const picker = page.getByLabel(seat + " 席卡组");
      await expect(picker).toBeDisabled();
      await expect(picker).toHaveValue(selection);
      await expect(picker.locator("option:checked")).toHaveText("原卡组 · 修订 " + revision);
    }
    await fit(page);
    await button(page, "确认原开局请求").click();
    await expect(page.getByTestId("prematch-screen")).toBeVisible();
    expect(id).toBeTruthy();
    expect(page.url()).toContain(id);
    await spectator.goto("/#match/" + id + "/spectator");
    await button(spectator, "进入演练").click();
    await expect(spectator.getByTestId("prematch-screen")).toBeVisible();
    await expect(spectator.getByTestId(/^prematch-seat-/)).toHaveCount(0);
    await expect(spectator.getByTestId("switch-to-pending-seat-btn")).toHaveCount(0);
    await fit(spectator);
    await setup(page);
    await expect(spectator.getByTestId("battle-screen")).toBeVisible();
    await expect(spectator.getByTestId("battle-seat-switch-btn")).toHaveCount(0);
    await expect(spectator.locator("[data-hand-ref]")).toHaveCount(0);
    for (let turn = 1; turn <= 6; turn++) {
      const as = turn % 2 === 1 ? "A" : "B";
      if (!page.url().endsWith("/" + as)) await page.getByTestId("battle-seat-switch-btn").click();
      await expect(page).toHaveURL(new RegExp("/" + as + "$"));
      await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
      if (turn <= 2) {
        await page.getByTestId("player-hand").locator('[data-card-print-id="1"]').last().click();
        await submit(page, "action-target-attach-0");
        await expect(page.getByTestId("action-target-attach-0")).toHaveCount(0);
      }
      if (turn === 2) {
        await ready("switch");
        await ready("restart");
        await page.reload();
        await expect(page.getByTestId("pass-turn-btn")).toBeEnabled();
        await expect(spectator.getByText(/连接中断/)).toHaveCount(0);
        await page.screenshot({ path: info.outputPath("battle.png") });
      }
      if (turn === 1) await submit(page, "pass-turn-btn");
      else {
        await page.locator('[data-field-slot="0"] [data-card-print-id]').click();
        await submit(page, "attack-btn-slot.bite");
      }
      await expect(page.getByTestId("pass-turn-btn")).toBeDisabled();
      await fit(page);
    }
    await submit(page, "prize-slot-btn-0");
    for (const p of [page, spectator]) {
      await expect(p.getByRole("heading", { name: "训练家 B 获胜" })).toBeVisible();
      await expect(p.getByText("标准赛制 · 目录 1")).toBeVisible();
      await expect(p.getByText(/宣告攻击/)).toHaveCount(5);
      await fit(p);
    }
    expect(viewUrls.length).toBeGreaterThan(2);
    expect(leaks).toEqual([]);
    await button(page, "返回试牌").click();
    await expect(page.getByRole("heading", { name: "标准赛制 · 目录 2" })).toBeVisible();
    await expect(button(page, "开始试牌")).toBeDisabled();
    await page.getByText("已改名卡组 · 待复验").click();
    await button(page, "按新目录保存").click();
    await expect(button(page, "开始试牌")).toBeEnabled();
    await button(page, "复盘").click();
    await expect(page.getByText("标准赛制 · 目录 1")).toBeVisible();
    await expect(page.getByText(/宣告攻击/)).toHaveCount(5);
  } finally {
    await spectator.close();
  }
});
