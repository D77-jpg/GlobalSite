import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { randomBytes } from "node:crypto";
test.setTimeout(300000);
// Every case exercises several public auth flows. Start a fresh shared rate
// window instead of relaxing production limits or clearing database buckets.
test.beforeEach(async ({ page }) => {
  const remaining = 60000 - (Date.now() % 60000) + 250;
  await page.waitForTimeout(remaining);
});
const origin = process.env.E2E_BASE_URL ?? "http://localhost:5080";
// Respect shared authentication throttling without changing application limits.
async function authClick(page: Page, name: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const responsePromise = page.waitForResponse(
      (r) =>
        r.url().includes("/api/v1/auth/") &&
        ["POST", "PUT"].includes(r.request().method()),
    );
    await page.getByRole("button", { name, exact: true }).click();
    const response = await responsePromise;
    if (response.status() !== 429) return;
    expect(attempt).toBe(0);
    const delay = Number(response.headers()["retry-after"] ?? 60) * 1000;
    expect(delay).toBeLessThanOrEqual(60000);
    await page.waitForTimeout(delay);
  }
}
async function seed(request: APIRequestContext) {
  const password = "Fixture-" + randomBytes(20).toString("hex"),
    email = "browser-" + randomBytes(8).toString("hex") + "@example.invalid";
  let signup = await request.post("/api/v1/auth/register", {
    headers: { Origin: origin },
    data: {
      email,
      password,
      name: "Demo User",
      organizationName: "Demo Export Studio",
      locale: "en",
    },
  });
  if (signup.status() === 429) {
    const delay = Number(signup.headers()["retry-after"] ?? 60) * 1000;
    expect(delay).toBeLessThanOrEqual(60000);
    await new Promise((resolve) => setTimeout(resolve, delay));
    signup = await request.post("/api/v1/auth/register", {
      headers: { Origin: origin },
      data: {
        email,
        password,
        name: "Demo User",
        organizationName: "Demo Export Studio",
        locale: "en",
      },
    });
  }
  expect(signup.status()).toBe(202);
  const info = await signup.json();
  const mail = await request.get("/api/v1/dev/mail/" + info.data.devReceipt);
  const text = (await mail.json()).data.text;
  const token = new URL(text).searchParams.get("token");
  expect(
    (
      await request.post("/api/v1/auth/verify-email", {
        headers: { Origin: origin },
        data: { token },
      })
    ).ok(),
  ).toBeTruthy();
  return { email, password };
}
test("desktop: register, verify, sign in, organization, invitation, usage and two-step verification", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const password = "Fixture-" + randomBytes(20).toString("hex"),
    email = "ui-" + randomBytes(8).toString("hex") + "@example.invalid";
  await page.goto("/register");
  await page.getByLabel("姓名", { exact: true }).fill("Demo User");
  await page
    .getByLabel("企业 / 组织名称", { exact: true })
    .fill("Demo Export Studio");
  await page.getByLabel("工作邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await authClick(page, "创建账号");
  await expect(page.getByText("请查看邮箱，完成验证后再登录。")).toBeVisible();
  await page.getByRole("link", { name: "返回登录" }).click();
  await expect(
    page.getByRole("button", { name: "登录", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "重新发送验证邮件" }).click();
  await expect(
    page.getByRole("heading", { name: "重新发送验证邮件", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "继续", exact: true }),
  ).toBeVisible();
  await page.getByLabel("工作邮箱", { exact: true }).fill(email);
  await authClick(page, "继续");
  await page.getByRole("button", { name: "查看开发邮件" }).click();
  await page.locator(".mail-body a").click();
  await expect(page.getByText("邮箱已验证，可以登录了。")).toBeVisible();
  await page.getByRole("link", { name: "返回登录" }).click();
  await expect(
    page.getByRole("button", { name: "登录", exact: true }),
  ).toBeVisible();
  await page.getByLabel("工作邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await authClick(page, "登录");
  await expect(page.locator(".sp-hud .sp-brand-site")).toHaveText(
    "Demo Export Studio",
  );
  await page.screenshot({
    path: "test-results/desktop-workspace.png",
    fullPage: true,
  });
  await page.goto("/organization");
  await page
    .getByLabel("企业 / 组织名称", { exact: true })
    .fill("Demo Export Team");
  await page.getByRole("button", { name: "保存更改" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
  const settingsNav = page.getByRole("navigation", {
    name: "工作空间设置",
    exact: true,
  });
  await settingsNav.getByRole("link", { name: "成员管理" }).click();
  await page.locator(".member-invite > summary").click();
  await page
    .getByLabel("工作邮箱", { exact: true })
    .fill("invite-" + randomBytes(6).toString("hex") + "@example.invalid");
  await page.getByRole("button", { name: "邀请成员", exact: true }).click();
  await expect(page.getByText("邀请已发送", { exact: true })).toBeVisible();
  await settingsNav.getByRole("link", { name: "套餐与用量" }).click();
  await expect(
    page.getByRole("progressbar", { name: "AI 额度", exact: true }),
  ).toBeVisible();
  await page.locator(".sp-avatar-btn").click();
  await page.getByRole("menuitem", { name: "切换语言" }).click();
  await expect(
    page.getByRole("heading", { name: "Plan & usage", exact: true }),
  ).toBeVisible();
  await page.locator(".sp-avatar-btn").click();
  await page.getByRole("menuitem", { name: "Change language" }).click();
  await settingsNav.getByRole("link", { name: "个人安全" }).click();
  await page.getByLabel("密码", { exact: true }).fill(password);
  await authClick(page, "发送验证码");
  await page.getByRole("button", { name: "查看开发邮件" }).click();
  const code = (await page.locator(".mail-body").innerText()).match(
    /[0-9]{6}/,
  )![0];
  await page.getByLabel("六位验证码").fill(code);
  await authClick(page, "启用");
  await expect(page.getByText("已启用", { exact: true })).toBeVisible();
  await expect(page.getByText("当前会话", { exact: true })).toBeVisible();
  await page.locator(".sp-avatar-btn").click();
  await page.getByRole("menuitem", { name: "退出登录" }).click();
  await page.getByLabel("工作邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await authClick(page, "登录");
  await expect(
    page.getByRole("heading", { name: "检查你的邮箱" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "查看开发邮件" }).click();
  const loginCode = (await page.locator(".mail-body").innerText()).match(
    /[0-9]{6}/,
  )![0];
  await page.getByLabel("六位验证码").fill(loginCode);
  await authClick(page, "验证并继续");
  await expect(
    page.getByRole("navigation", { name: "主视图切换", exact: true }),
  ).toBeVisible();
  expect(failures).toEqual([]);
});
test("mobile: sign in, navigate settings, switch language and avoid horizontal overflow", async ({
  page,
  request,
}) => {
  const user = await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("工作邮箱", { exact: true }).fill(user.email);
  await page.getByLabel("密码", { exact: true }).fill(user.password);
  await authClick(page, "登录");
  await expect(page.locator(".sp-hud .sp-brand-site")).toHaveText(
    "Demo Export Studio",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "test-results/mobile-workspace.png",
    fullPage: true,
  });
  await page.locator(".sp-mobile-menu-btn").click();
  await page
    .locator(".sp-mobile-sheet")
    .getByRole("button", { name: "工作空间设置" })
    .click();
  await page
    .getByRole("navigation", { name: "工作空间设置", exact: true })
    .getByRole("link", { name: "个人安全" })
    .click();
  await expect(
    page.getByRole("heading", { name: "个人安全", exact: true }),
  ).toBeVisible();
  await page.locator(".sp-mobile-menu-btn").click();
  await page
    .locator(".sp-mobile-sheet")
    .getByRole("button", { name: /切换语言/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Personal security", exact: true }),
  ).toBeVisible();
});
