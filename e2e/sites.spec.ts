import { test, expect } from "@playwright/test";
import { login, gotoWorkspace } from "./helpers/site-login";

test("site desktop: create, edit and confirm map, blocked facts, safe preview, approval invalidation and paused AI", async ({
  page,
  request,
}) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, request);
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )!.value;
  const fixture = await page.request.post("/api/v1/products", {
    headers: {
      Origin: process.env.E2E_BASE_URL ?? "http://localhost:5080",
      "X-CSRF-Token": csrf,
    },
    data: { name: "Travel collection", status: "draft" },
  });
  expect(fixture.status()).toBe(201);
  const productId = (await fixture.json()).data.id;

  await page.goto("/sites");
  await page
    .getByRole("link", { name: "创建新网站", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sites\/new$/);
  await page.screenshot({ path: "test-results/s16-create-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("heading", { name: "创建你的网站" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/s16-create-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.getByLabel("站点名称", { exact: true }).fill("Fixture Export");
  await page
    .getByLabel("面向哪些客户", { exact: true })
    .fill("Wholesale buyers");
  await expect(page.locator('input[type="color"]')).toHaveCount(0);
  await expect(page.getByText("基础版式", { exact: true })).toHaveCount(0);
  await page
    .getByLabel("描述你的业务与建站目标", { exact: true })
    .fill("We supply travel products for wholesale buyers.");

  await page
    .getByRole("button", { name: "下一步，选择产品", exact: true })
    .click();
  await page.getByRole("checkbox", { name: /Travel collection/ }).check();
  await page.getByRole("button", { name: "上一步", exact: true }).click();
  await expect(page.getByLabel("站点名称", { exact: true })).toHaveValue(
    "Fixture Export",
  );
  await expect(page.getByLabel("面向哪些客户", { exact: true })).toHaveValue(
    "Wholesale buyers",
  );
  await page
    .getByRole("button", { name: "下一步，选择产品", exact: true })
    .click();
  await expect(
    page.getByRole("checkbox", { name: /Travel collection/ }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: "创建并进入建站向导", exact: true })
    .click();
  await expect(page).toHaveURL(/tab=guide/);
  const siteUrl = page.url();
  const sitePath = "/api/v1/sites/" + new URL(siteUrl).pathname.split("/")[2];
  let created = await page.request.get(sitePath);
  if (created.status() === 429) {
    const seconds = Number(created.headers()["retry-after"] ?? 60);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
      throw Error("Unexpected site-read Retry-After");
    test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
    await page.waitForTimeout(seconds * 1000);
    created = await page.request.get(sitePath);
    await gotoWorkspace(page, siteUrl);
  }
  expect(created.status(), "created site read").toBe(200);
  const siteData = (await created.json()).data;
  expect(siteData.productIds).toEqual([productId]);
  expect(siteData.templateId).toBe("adaptive");
  expect(siteData.businessBrief).toBe(
    "We supply travel products for wholesale buyers.",
  );
  expect(siteData.buyerProfile.audiences).toEqual(["Wholesale buyers"]);

  await expect(page.locator(".mac-toolbar-section")).toHaveText("建站向导");
  await expect(page.locator(".site-guide")).toBeVisible();
  await expect(page.locator(".soho-preview-fold")).toHaveCount(0);
  await page.screenshot({ path: "test-results/s16-guide-desktop.png" });
  const clickSiteNav = async (label: string) => {
    const strip = page.getByRole("navigation", {
      name: "当前站点模块",
      exact: true,
    });
    if (await strip.isVisible()) {
      await strip.getByRole("link", { name: label, exact: true }).click();
      return;
    }
    const tabByLabel: Record<string, string> = {
      网站栏目: "planning",
      编辑页面: "pages",
      设计方向: "design",
      客户和业务: "business",
      建站访谈: "interview",
      检查网站: "quality",
      建站向导: "guide",
      站点设置: "settings",
    };
    const tab = tabByLabel[label];
    if (!tab) throw Error("Unknown site nav tab: " + label);
    await gotoWorkspace(page, `/sites/${siteData.id}?tab=${tab}`);
  };
  await clickSiteNav("网站栏目");
  await expect(page.locator(".mac-toolbar-section")).toHaveText("网站栏目");
  await expect(page.locator(".mac-toolbar-title")).toContainText(
    "Fixture Export",
  );
  await page.getByText("编辑栏目、路径与策略字段", { exact: true }).click();
  await page.getByRole("button", { name: "添加页面", exact: true }).click();
  const node = page.locator(".sites-tree-node").last();
  await node.getByLabel("页面标题", { exact: true }).fill("About");
  await node.getByLabel("网址路径", { exact: true }).fill("/about");
  await page.getByRole("button", { name: "保存站点地图", exact: true }).click();
  await expect(page.locator(".sites-tree-node")).toHaveCount(2);
  await page.getByRole("button", { name: "确认站点地图", exact: true }).click();
  await expect(page.getByText("站点地图已确认", { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.screenshot({
    path: "test-results/s4-sitemap-desktop.png",
    fullPage: true,
  });
  await clickSiteNav("编辑页面");
  await page
    .getByRole("button", { name: "手工创建页面", exact: true })
    .first()
    .click();
  await page
    .getByRole("link", { name: "编辑与审核", exact: true })
    .first()
    .click();
  await page.getByLabel("段落正文", { exact: true }).fill("Founded in 1998.");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByText(/项待核对依据/).click();
  await expect(
    page.getByText("数字缺少匹配的已确认依据 · 1998").first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "批准页面", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: "test-results/s4-blocked-review-desktop.png",
    fullPage: true,
  });
  await page
    .getByLabel("段落正文", { exact: true })
    .fill("Contact our team to discuss your project.");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await expect(
    page.getByRole("button", { name: "批准页面", exact: true }),
  ).toBeEnabled();
  await expect(
    page
      .frameLocator("iframe")
      .getByRole("heading", { name: "Home", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "批准页面", exact: true }).click();
  await expect(page.getByText("已批准", { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: "样式", exact: true }).click();
  await page.getByRole("button", { name: "添加品牌展示", exact: true }).click();
  await page
    .getByLabel("首屏标题", { exact: true })
    .fill("A clear product collection");
  await page
    .getByLabel("首屏简介", { exact: true })
    .fill("Explore our products and share your requirements.");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.reload();
  await page.getByRole("tab", { name: "样式", exact: true }).click();
  await expect(page.getByLabel("首屏标题", { exact: true })).toHaveValue(
    "A clear product collection",
  );
  await expect(page.getByText("待审核", { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: "内容", exact: true }).click();
  await page
    .getByLabel("段落正文", { exact: true })
    .fill("Contact our team for application guidance.");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await expect(page.getByText("待审核", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".gs-refine-back")).toHaveText("页面列表");
  await page.locator(".gs-refine-back").click();
  await clickSiteNav("建站向导");
  await expect(page.locator(".mac-toolbar-section")).toHaveText("建站向导");
  await expect(page.locator(".site-guide")).toBeVisible();
  await page.getByRole("button", { name: "选择首页设计", exact: true }).click();
  await expect(page).toHaveURL(/tab=design/);
  const generate = page.getByRole("button", {
    name: "生成两套设计提案",
    exact: true,
  });
  await expect(generate).toBeDisabled();
  await page.locator(".design-consent input").check();
  await generate.click();
  await clickSiteNav("建站向导");
  await expect(page.locator(".site-guide")).toBeVisible();
  await expect(page.locator(".guide-next [role=status]")).toContainText(
    "已暂停",
    { timeout: 20000 },
  );
  await page
    .getByRole("button", { name: "查看未完成的处理", exact: true })
    .click();
  await expect(
    page.getByText("请先由管理员配置 AI 服务商，再恢复任务", { exact: true }),
  ).toBeVisible();
  let cancelRateHit: number | undefined;
  const onCancelResponse = (r: {
    url: () => string;
    status: () => number;
    headers: () => Record<string, string>;
  }) => {
    if (
      r.status() === 429 &&
      new URL(r.url()).pathname.startsWith("/api/v1/")
    ) {
      cancelRateHit = Number(r.headers()["retry-after"] ?? 60) * 1000;
    }
  };
  page.on("response", onCancelResponse);
  try {
    await page.getByRole("button", { name: "取消任务", exact: true }).click();
    try {
      await expect(
        page.getByText("已取消", { exact: true }).first(),
      ).toBeVisible({ timeout: 8000 });
    } catch (error) {
      if (!cancelRateHit) throw error;
      test.setTimeout(test.info().timeout + cancelRateHit + 15000);
      await page.waitForTimeout(cancelRateHit);
      cancelRateHit = undefined;
      const cancelBtn = page.getByRole("button", {
        name: "取消任务",
        exact: true,
      });
      if (await cancelBtn.isVisible()) await cancelBtn.click();
      await expect(
        page.getByText("已取消", { exact: true }).first(),
      ).toBeVisible({ timeout: 10000 });
    }
  } finally {
    page.off("response", onCancelResponse);
  }
  await page.locator(".sp-avatar-btn").click();
  await page.getByRole("menuitem", { name: "切换语言", exact: true }).click();
  await expect(page.locator(".mac-toolbar-section")).toHaveText("Site history");
  await page.locator(".sp-avatar-btn").click();
  await page
    .getByRole("menuitem", { name: "Change language", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  const reloadUrl = page.url();
  let reloadRateHit: number | undefined;
  const onReloadResponse = (r: {
    url: () => string;
    status: () => number;
    headers: () => Record<string, string>;
  }) => {
    if (
      r.status() === 429 &&
      new URL(r.url()).pathname.startsWith("/api/v1/")
    ) {
      reloadRateHit = Number(r.headers()["retry-after"] ?? 60) * 1000;
    }
  };
  page.on("response", onReloadResponse);
  try {
    await gotoWorkspace(page, reloadUrl);
    try {
      await expect(page.locator(".mac-toolbar-section")).toHaveText("本站记录", {
        timeout: 10000,
      });
    } catch (error) {
      if (!reloadRateHit) throw error;
      test.setTimeout(test.info().timeout + reloadRateHit + 15000);
      await page.waitForTimeout(reloadRateHit);
      reloadRateHit = undefined;
      await gotoWorkspace(page, reloadUrl);
    }
    if (reloadRateHit) {
      test.setTimeout(test.info().timeout + reloadRateHit + 15000);
      await page.waitForTimeout(reloadRateHit);
      reloadRateHit = undefined;
      await gotoWorkspace(page, reloadUrl);
    }
  } finally {
    page.off("response", onReloadResponse);
  }
  await expect(page.locator(".mac-toolbar-section")).toHaveText("本站记录");
  await clickSiteNav("网站栏目");
  await page.getByText("编辑栏目、路径与策略字段", { exact: true }).click();
  await page.getByRole("button", { name: "添加页面", exact: true }).click();
  await page.getByRole("button", { name: "添加页面", exact: true }).click();
  await page
    .getByRole("button", { name: /上移 New page/ })
    .last()
    .click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "test-results/s4-sitemap-mobile.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
