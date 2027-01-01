import { expect, test } from "@playwright/test";
import { registerAccountOnLogin, registerTrainer } from "./auth";

test.describe("Header, Guide/About, URL Routing, Deep Links & Account Security", () => {
  test("upgraded dual-platform header, GitHub repo link, About/Disclaimer modal, and Guide shortcuts", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await page.goto("/");

    // Build commit hash is embedded in HTML meta and visible on the login screen before auth
    const metaCommit = await page.locator('meta[name="app-commit"]').getAttribute("content");
    expect(metaCommit).toMatch(/^[0-9a-f]{40}$/);
    const shortCommit = metaCommit!.slice(0, 7);
    const expectedCommitUrl = `https://github.com/meltingBlue3/open-poke-dojo/commit/${metaCommit}`;

    const loginCommit = page.getByTestId("login-commit-hash");
    await expect(loginCommit).toBeVisible();
    await expect(loginCommit).toHaveText(shortCommit);
    await expect(loginCommit).toHaveAttribute("href", expectedCommitUrl);

    await registerTrainer(page, "顶栏检查员");

    // Semantic header exists on both viewports and displays the active page title
    const header = page.getByTestId(isMobile ? "mobile-header" : "desktop-header");
    await expect(header).toBeVisible();
    await expect(header.locator("h1")).toHaveText("主页");

    // Desktop exposes direct GitHub repo link in header
    if (!isMobile) {
      const ghLink = page.getByTestId("shell-github-link");
      await expect(ghLink).toBeVisible();
      await expect(ghLink).toHaveAttribute(
        "href",
        "https://github.com/meltingBlue3/open-poke-dojo",
      );
    }

    // Open About & Disclaimer modal via header icon
    await page.getByTestId("shell-about-btn").click();
    const aboutModal = page.getByTestId("about-modal");
    await expect(aboutModal).toBeVisible();
    await expect(aboutModal).toContainText("MIT License");
    await expect(aboutModal).toContainText("The Pokémon Company");
    const aboutCommit = page.getByTestId("about-commit-hash");
    await expect(aboutCommit).toBeVisible();
    await expect(aboutCommit).toContainText(shortCommit);
    await expect(aboutCommit).toHaveAttribute("href", expectedCommitUrl);
    await expect(page.getByTestId("about-content-version")).toBeVisible();
    await expect(page.getByTestId("about-github-link")).toHaveAttribute(
      "href",
      "https://github.com/meltingBlue3/open-poke-dojo",
    );
    await expect(page.getByTestId("about-issues-link")).toHaveAttribute(
      "href",
      "https://github.com/meltingBlue3/open-poke-dojo/issues",
    );
    await page.keyboard.press("Escape");
    await expect(aboutModal).toHaveCount(0);

    // Open Guide & Shortcuts modal via header button and switch tabs
    await page.getByTestId("shell-guide-btn").click();
    const guideModal = page.getByTestId("guide-modal");
    await expect(guideModal).toBeVisible();
    await expect(guideModal).toContainText("操作指南与快捷键");
    await page.getByTestId("guide-tab-shortcuts").click();
    await expect(guideModal).toContainText("Tab");
    await expect(guideModal).toContainText("Esc");
    await page.keyboard.press("Escape");
    await expect(guideModal).toHaveCount(0);

    // Keyboard shortcut `?` opens Guide modal on desktop
    if (!isMobile) {
      await page.keyboard.press("?");
      await expect(guideModal).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(guideModal).toHaveCount(0);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });

  test("URL routing syncs browser history, survives reload, updates document.title, and handles ?room deep links", async ({
    page,
  }) => {
    // Visit a friend-room deep link while logged out; after registering it lands in Friend Room with prefilled code
    await registerAccountOnLogin(page, { url: "/play?room=482-915" });
    await page.getByTestId("onboard-nickname-input").fill("路由测试员");
    await page.getByTestId("onboard-finish-btn").click();
    await expect(page).toHaveURL(/\/play$/);
    await expect(page).toHaveTitle(/对战大厅 · Open Poké Dojo/);
    await expect(page.getByTestId("join-room-code-input")).toHaveValue("482-915");

    // Navigate to Decks -> Gallery and verify URL + dynamic title
    await page.getByTestId("nav-decks").click();
    await expect(page).toHaveURL(/\/decks$/);
    await expect(page).toHaveTitle(/我的卡组 · Open Poké Dojo/);

    await page.getByTestId("deck-subnav-gallery").click();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(page).toHaveTitle(/卡牌图鉴 · Open Poké Dojo/);

    // Browser Back returns to /decks, Forward returns to /gallery
    await page.goBack();
    await expect(page).toHaveURL(/\/decks$/);
    await expect(page.getByTestId("decks-empty-state")).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(page.getByTestId("gallery-result-count")).toBeVisible();

    // Reloading on /gallery preserves /gallery
    await page.reload();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(page.getByTestId("gallery-result-count")).toBeVisible();
  });

  test("account security loop: change password, server logout revocation, and delete account", async ({
    page,
  }) => {
    const creds = await registerTrainer(page, "安全测试员");
    const initialToken = await page.evaluate(() => {
      const raw = localStorage.getItem("open-poke-dojo-client-verification");
      return raw ? (JSON.parse(raw) as { state?: { authToken?: string } }).state?.authToken : null;
    });
    expect(initialToken).toBeTruthy();

    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-settings").click();
    await expect(page.getByTestId("account-security-card")).toBeVisible();

    // Change password
    await page.getByTestId("open-change-password-btn").click();
    await page.getByTestId("change-pwd-current").fill("wrong-pass");
    await page.getByTestId("change-pwd-next").fill("updated-pass-999");
    await page.getByTestId("change-pwd-confirm").fill("updated-pass-999");
    await page.getByTestId("change-pwd-submit").click();
    await expect(page.getByTestId("change-pwd-error")).toContainText("当前密码错误");

    await page.getByTestId("change-pwd-current").fill(creds.password);
    await page.getByTestId("change-pwd-submit").click();
    await expect(page.getByText("密码已修改，其他设备会话已退出")).toBeVisible();

    // Logout revokes session server-side
    await page.getByTestId("profile-logout-btn").click();
    await page.getByRole("button", { name: "确认退出" }).click();
    await expect(page.getByTestId("auth-submit-btn")).toBeVisible();

    const revokedStatus = await page.evaluate(async (token) => {
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.status;
    }, initialToken!);
    expect(revokedStatus).toBe(401);

    // Log back in with the new password and permanently delete account
    await page.getByLabel("邮箱").fill(creds.email);
    await page.getByLabel("密码").fill("updated-pass-999");
    await page.getByTestId("auth-submit-btn").click();
    await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();

    await page.getByTestId("nav-profile").click();
    await page.getByTestId("profile-tab-settings").click();
    await page.getByTestId("open-delete-account-btn").click();
    await page.getByTestId("delete-account-password").fill("updated-pass-999");
    await page.getByTestId("delete-account-submit").click();
    await expect(page.getByTestId("auth-submit-btn")).toBeVisible();

    // Deleted account cannot log in again
    await page.getByLabel("邮箱").fill(creds.email);
    await page.getByLabel("密码").fill("updated-pass-999");
    await page.getByTestId("auth-submit-btn").click();
    await expect(page.getByTestId("auth-error")).toContainText("邮箱或密码错误");
  });
});
