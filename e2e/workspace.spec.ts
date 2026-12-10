import { test, expect } from "@playwright/test";
import { login } from "./helpers/site-login";

test("workspace navigation, agent handoff and responsive screens", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Other suites use the same IP. Exercise the sweep inside a fresh rate window.
  await page.waitForTimeout(60000 - (Date.now() % 60000) + 250);
  await login(page, request);
  const primaryAction = page.locator("main .sn-btn.is-primary").first();
  const selectedTextContrast = () =>
    page
      .locator(".sp-hud-nav .sp-hud-tab.is-active")
      .first()
      .evaluate((active) => {
        const parse = (value: string) => {
          const values = value.match(/[\d.]+/g)?.map(Number);
          if (!values || values.length < 3)
            throw Error("Expected computed RGB color");
          return [values[0], values[1], values[2], values[3] ?? 1];
        };
        const over = (front: number[], back: number[]) => {
          const a = front[3] + back[3] * (1 - front[3]);
          return [
            (front[0] * front[3] + back[0] * back[3] * (1 - front[3])) / (a || 1),
            (front[1] * front[3] + back[1] * back[3] * (1 - front[3])) / (a || 1),
            (front[2] * front[3] + back[2] * back[3] * (1 - front[3])) / (a || 1),
            a,
          ];
        };
        const element = active as HTMLElement;
        const layers: number[][] = [];
        for (let cur: HTMLElement | null = element; cur; cur = cur.parentElement) {
          const bg = parse(getComputedStyle(cur).backgroundColor);
          if (bg[3] > 0) layers.push(bg);
          if (bg[3] >= 1) break;
        }
        const background = layers
          .reverse()
          .reduce((acc, layer) => over(layer, acc), [11, 13, 18, 1]);
        const foreground = parse(getComputedStyle(element).color);
        const luminance = (values: number[]) =>
          values
            .slice(0, 3)
            .map((value) => {
              const channel = value / 255;
              return channel <= 0.04045
                ? channel / 12.92
                : ((channel + 0.055) / 1.055) ** 2.4;
            })
            .reduce(
              (sum, value, index) =>
                sum + value * [0.2126, 0.7152, 0.0722][index],
              0,
            );
        const a = luminance(foreground);
        const b = luminance(background);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".mac-shell")).toHaveCSS(
    "background-color",
    "rgb(11, 13, 18)",
  );
  await expect(primaryAction).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect
    .poll(selectedTextContrast, {
      message: "dark selected navigation contrast",
    })
    .toBeGreaterThanOrEqual(4.5);
  await page.screenshot({
    path: "test-results/product-theme-workspace-dark.png",
  });
  await page.locator(".sp-hud .theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(".mac-shell")).toHaveCSS(
    "background-color",
    "rgb(244, 243, 239)",
  );
  await expect(primaryAction).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect
    .poll(selectedTextContrast, {
      message: "light selected navigation contrast",
    })
    .toBeGreaterThanOrEqual(4.5);
  expect(
    await page.evaluate(() => localStorage.getItem("globalsite_studio_theme")),
  ).toBe("light");
  await page.screenshot({
    path: "test-results/product-theme-workspace-light.png",
  });
  await page.locator(".sp-hud .theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".mac-shell")).toHaveCSS(
    "background-color",
    "rgb(11, 13, 18)",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("globalsite_studio_theme")),
  ).toBe("dark");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await palette.getByRole("textbox").fill("/agent");
  await palette.getByRole("textbox").press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/agent");
  await expect(page).toHaveURL(/\/agent$/);
  await expect(
    page.getByRole("heading", { name: "生成记录", exact: true }),
  ).toBeVisible();
  await expect(page.locator("main a[href='/sites']")).toBeVisible();
  const origin = process.env.E2E_BASE_URL ?? "http://localhost:5080";
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )!.value;
  const headers = { Origin: origin, "X-CSRF-Token": csrf };
  const product = await page.request.post("/api/v1/products", {
    headers,
    data: { name: "Canvas weekender", status: "draft" },
  });
  expect(product.ok()).toBe(true);
  const created = await page.request.post("/api/v1/sites", {
    headers,
    data: {
      name: "Atlas Supply",
      templateId: "packaging-bags",
      targetMarkets: ["UK"],
      language: "en",
      brandColor: "#174a39",
      logoId: null,
      productIds: [(await product.json()).data.id],
    },
  });
  expect(created.ok()).toBe(true);
  const siteId = (await created.json()).data.id;
  await page.reload();
  await expect(page.locator(".agent-picker select")).toHaveValue(siteId);
  await page
    .locator(".agent-mast-actions")
    .getByRole("link", { name: "站点工作台", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp("/sites/" + siteId + "$"));
  const openSiteNav = async (label: string) => {
    const tabMap: Record<string, string> = {
      网站栏目: "planning",
      编辑页面: "pages",
    };
    await page.goto(`/sites/${siteId}?tab=${tabMap[label]}`);
  };
  await openSiteNav("网站栏目");
  await page.getByText("编辑栏目、路径与策略字段", { exact: true }).click();
  await page.getByRole("button", { name: "保存站点地图", exact: true }).click();
  await page.getByRole("button", { name: "确认站点地图", exact: true }).click();
  await expect(page.getByText("站点地图已确认", { exact: true })).toBeVisible();
  await openSiteNav("编辑页面");
  await page
    .getByRole("button", { name: "手工创建页面", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("link", { name: "编辑与审核", exact: true }).first(),
  ).toBeVisible();
  const run = await page.request.post(
    "/api/v1/sites/" + siteId + "/agent-runs",
    {
      headers: { ...headers, "Idempotency-Key": "workspace-review-" + siteId },
      data: { step: "research", consent: true },
    },
  );
  expect(run.status()).toBe(202);
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("textbox").fill("zzzzzzz");
  await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const apiErrors: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api/v1/") && response.status() >= 400) {
      apiErrors.push(response.status() + " " + pathname);
    }
  });
  const palettePaths = new Set(["/workspace", "/inquiries"]);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 940 });
    for (const path of [
      "/workspace",
      "/agent",
      "/sites",
      "/products",
      "/products/new",
      "/products/imports",
      "/assets",
      "/facts",
      "/website-reads",
      "/inquiries",
      "/organization",
      "/members",
      "/security",
      "/usage",
      "/ai",
      "/crm",
    ]) {
      if (palettePaths.has(path)) {
        await page.keyboard.press("Control+k");
        const dialog = page.getByRole("dialog");
        await dialog.locator('button[data-path="' + path + '"]').click();
      } else {
        await page.goto(path);
      }
      await expect(page).toHaveURL(
        (url) => url.pathname.replace(/\/$/, "") === path,
      );
      await expect(page.locator("main h1").first()).toBeVisible();
      if (path !== "/agent") {
        await page.waitForLoadState("networkidle");
      }
      expect(apiErrors, path + " at " + width).toEqual([]);
      if (path === "/workspace" || path === "/sites") {
        await expect(
          page.getByRole("heading", { name: /Atlas Supply/ }).first(),
        ).toBeVisible();
        await expect(page.locator(".sn-site-card").first()).toBeVisible();
      }
      if (path === "/agent") {
        await expect(page.locator(".agent-picker select")).toHaveValue(siteId);
        await expect(
          page
            .locator(width >= 1024 ? ".task-index-item" : ".task-detail")
            .first(),
        ).toBeVisible();
      }
      if (path === "/inquiries") {
        await expect(
          page
            .locator("main select option")
            .filter({ hasText: "Atlas Supply" }),
        ).toHaveCount(1);
      }
      if (path === "/products")
        await expect(
          page.locator(".mac-list-row", { hasText: "Canvas weekender" }).first(),
        ).toBeVisible();
      if (path === "/members")
        await expect(page.locator("main tbody tr").first()).toBeVisible();
      if (path === "/security")
        await expect(
          page.locator("main .session-list .session").first(),
        ).toBeVisible();
      if (path === "/usage")
        await expect(page.locator("main .usage-line").first()).toBeVisible();
      if (path === "/ai")
        await expect(
          page.locator(".account-provider form").first(),
        ).toBeVisible();
      const overflowing = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      );
      expect(overflowing, path + " at " + width).toBe(false);
      if (
        [
          "/workspace",
          "/agent",
          "/products",
          "/inquiries",
          "/organization",
          "/members",
          "/security",
          "/usage",
          "/ai",
          "/crm",
          "/assets",
          "/facts",
          "/website-reads",
          "/sites",
        ].includes(path)
      ) {
        await page.screenshot({
          path:
            "test-results/s20-" +
            (path.slice(1) || "overview") +
            "-" +
            width +
            ".png",
        });
      }
    }
  }
  expect(apiErrors).toEqual([]);
  expect(errors).toEqual([]);
});
