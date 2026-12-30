import { expect, type Page } from "@playwright/test";

let accountCounter = 0;

export async function registerAccountOnLogin(
  page: Page,
  options?: { email?: string; password?: string; url?: string },
) {
  accountCounter += 1;
  const email =
    options?.email ??
    `e2e-${Date.now()}-${accountCounter}-${Math.random().toString(36).slice(2, 6)}@dojo.example`;
  const password = options?.password ?? "dojo-pass-123";
  if (options?.url !== undefined) {
    await page.goto(options.url);
  }
  await page.getByRole("button", { name: "创建账号", exact: true }).first().click();
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByTestId("auth-submit-btn").click();
  await page.getByTestId("onboard-nickname-input").waitFor({ state: "visible", timeout: 15_000 });
  return { email, password };
}

export async function registerTrainer(
  page: Page,
  nickname = "道馆测试员",
  url = "/",
  options?: { email?: string; password?: string; pickFireAvatar?: boolean },
) {
  const creds = await registerAccountOnLogin(page, {
    url,
    ...(options?.email ? { email: options.email } : {}),
    ...(options?.password ? { password: options.password } : {}),
  });
  await page.getByTestId("onboard-nickname-input").fill(nickname);
  if (options?.pickFireAvatar) {
    await page.getByTestId("avatar-opt-fire").click();
  }
  await page.getByTestId("onboard-finish-btn").click();
  await expect(page.getByTestId("dojo-practice-stats")).toBeVisible();
  return creds;
}
