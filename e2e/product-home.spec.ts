import { expect, test, type Page, type Response } from "@playwright/test";
import { respectWorkspaceSession } from "./helpers/site-login";

const isolated =
  process.env.S38_E2E_ISOLATED === "1" &&
  process.env.E2E_BASE_URL === "http://127.0.0.1:5188";

async function signIn(page: Page) {
  const email = process.env.S38_DEMO_EMAIL ?? "";
  const password = process.env.S38_DEMO_PASSWORD ?? "";
  if (!email || !password)
    throw new Error("Isolated synthetic login unavailable");
  let session: Response | undefined;
  const watch = (response: Response) => {
    if (new URL(response.url()).pathname === "/api/v1/auth/me")
      session = response;
  };
  page.on("response", watch);
  try {
    await page.getByLabel("工作邮箱", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    const submit = async () => {
      const response = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/v1/auth/login" &&
          r.request().method() === "POST",
      );
      const [, login] = await Promise.all([
        page.getByRole("button", { name: "登录", exact: true }).click(),
        response,
      ]);
      return login;
    };
    let login = await submit();
    for (let attempt = 0; attempt < 2; attempt++) {
      if (login.status() === 429 && attempt === 0) {
        const seconds = Number((await login.allHeaders())["retry-after"] ?? 60);
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
          throw new Error("Unexpected authentication retry interval");
        test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
        await page.waitForTimeout(seconds * 1000);
        login = await submit();
        continue;
      }
      expect(login.status(), "synthetic sign-in").toBe(200);
      await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
      await expect.poll(() => session?.status()).toBeDefined();
      if (!session) throw new Error("Workspace session response unavailable");
      await respectWorkspaceSession(page, session);
      return;
    }
  } finally {
    page.off("response", watch);
  }
}

test("product homepage: public, bilingual, responsive and compatible with strict CSP", async ({
  page,
}) => {
  const failures: string[] = [];
  const sessionRequests: string[] = [];
  const remoteImages: string[] = [];
  page.on("pageerror", (error) => failures.push(error.name));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/auth/me")
      sessionRequests.push("session-request");
    if (
      request.resourceType() === "image" &&
      new URL(request.url()).origin !== new URL(page.url()).origin
    )
      remoteImages.push("remote-image");
  });
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.defineProperty(window, "productHomeCspViolations", {
      value: violations,
    });
    document.addEventListener("securitypolicyviolation", (event) => {
      violations.push(event.violatedDirective);
    });
  });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["content-security-policy"]).toContain(
    "style-src 'self'",
  );
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1 }),
  ).toBeVisible();
  await expect(page.locator("header a[href='/workspace']")).toBeVisible();
  await expect(page.locator("main a[href='/sites/new']").first()).toBeVisible();
  for (const id of ["solutions", "industries", "workflow", "start"])
    await expect(page.locator(`#${id}`)).toBeVisible();
  const websiteCards = page.locator(".ph-site-card");
  await expect(websiteCards).toHaveCount(3);
  for (const domain of ["genesisbags.com", "ironhue.com", "velaturo.com"]) {
    const card = websiteCards.filter({ hasText: domain });
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", `https://${domain}/`);
    await expect(card.locator("img")).toHaveAttribute(
      "src",
      /\/assets\/product\/site-.+-home\.webp$/,
    );
    expect(
      await card.locator("img").evaluate(async (node: HTMLImageElement) => {
        await node.decode();
        return (
          node.naturalWidth >= 1200 &&
          node.naturalHeight >= 600 &&
          node.alt.length > 0
        );
      }),
    ).toBe(true);
  }
  const chineseHeading =
    (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  await page
    .getByRole("button", { name: "Switch to English", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(
    chineseHeading,
  );
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `homepage width ${width}`,
    ).toBe(true);
    for (const selector of [
      ".ph-header",
      "#product-title",
      ".ph-hero-actions",
      ".ph-checks",
    ]) {
      const box = await page.locator(selector).boundingBox();
      expect(box, `${selector} has a layout at ${width}`).toBeTruthy();
      expect(
        box!.x,
        `${selector} left edge at ${width}`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        box!.x + box!.width,
        `${selector} right edge at ${width}`,
      ).toBeLessThanOrEqual(width);
    }
    expect(
      await page
        .locator(".ph-hero-globe")
        .evaluate(
          (node: HTMLImageElement) => node.complete && node.naturalWidth > 0,
        ),
    ).toBe(true);
    const showcaseLayout = await page
      .locator(".ph-site-card")
      .evaluateAll((cards) => {
        const actions = document
          .querySelector(".ph-hero-actions")
          ?.getBoundingClientRect();
        if (!actions) throw Error("Homepage primary actions missing");
        return cards.map((card) => {
          const box = card.getBoundingClientRect();
          const label = card
            .querySelector(".ph-site-domain")
            ?.getBoundingClientRect();
          const intersection = Math.max(
            0,
            Math.min(box.right, innerWidth) - Math.max(box.left, 0),
          );
          return {
            visibleWidth: intersection / box.width,
            height: box.height,
            labelVisible: Boolean(
              label && label.left >= 0 && label.right <= innerWidth,
            ),
            overlapsActions: !(
              box.right <= actions.left ||
              box.left >= actions.right ||
              box.bottom <= actions.top ||
              box.top >= actions.bottom
            ),
          };
        });
      });
    for (const card of showcaseLayout) {
      expect(
        card.visibleWidth,
        `website screenshot visibility at ${width}`,
      ).toBeGreaterThanOrEqual(0.45);
      expect(
        card.height,
        `website screenshot size at ${width}`,
      ).toBeGreaterThan(80);
      expect(card.labelVisible, `website domain label at ${width}`).toBe(true);
      expect(
        card.overlapsActions,
        `website screenshot avoids CTA at ${width}`,
      ).toBe(false);
    }
    await page.screenshot({
      path: `test-results/product-home-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.locator("button[aria-controls='product-navigation']");
  await expect(menu).toHaveAccessibleName("Open navigation");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  const navigationId = await menu.getAttribute("aria-controls");
  expect(navigationId).toBeTruthy();
  const navigation = page.locator(`[id='${navigationId}']`);
  const workflow = navigation.locator("a[href='#workflow']");
  await expect(workflow).toBeVisible();
  await workflow.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/#workflow$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "切换到中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    chineseHeading,
  );
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: `test-results/product-home-zh-${width}.png`,
      fullPage: true,
    });
  }
  await expect(page.locator("[style]")).toHaveCount(0);
  expect(
    await page.evaluate(() => Reflect.get(window, "productHomeCspViolations")),
  ).toEqual([]);
  expect(sessionRequests).toEqual([]);
  expect(remoteImages).toEqual([]);
  expect(failures).toEqual([]);
});

test("product theme: login uses neutral surfaces and studio accent in both modes", async ({
  page,
}) => {
  await page.goto("/login");
  const submit = page.locator(".auth-form button.primary");
  const form = page.locator(".auth-main");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(submit).toHaveCSS("background-color", "rgb(47, 124, 246)");
  await expect(submit).toHaveCSS("background-image", "none");
  await expect(submit).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(form).toHaveCSS("background-color", "rgb(22, 22, 24)");
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(submit).toHaveCSS("background-color", "rgb(29, 29, 31)");
  await expect(form).toHaveCSS("background-color", "rgb(242, 242, 244)");
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(submit).toBeVisible();
    const box = await submit.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `test-results/product-theme-login-${width}.png`,
    });
  }
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(form).toHaveCSS("background-color", "rgb(22, 22, 24)");
});

test("product homepage: workspace and canvas retain authentication and safe return targets", async ({
  page,
}) => {
  test.skip(!isolated, "Run with the isolated S38 launcher");
  test.setTimeout(120000);
  await page.goto("/");
  await page.locator("main a[href='/sites/new']").first().click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/login" &&
      url.searchParams.get("next") === "/sites/new",
  );
  await page.goto("/");
  await page.locator("header a[href='/workspace']").click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/login" &&
      url.searchParams.get("next") === "/workspace",
  );
  // A direct sign-in still opens the private organization overview.
  await page.goto("/login");
  await signIn(page);
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(
    page.getByRole("navigation", { name: "主视图切换", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".sp-hud .sp-brand-logo")).toHaveAttribute(
    "href",
    "/sites",
  );

  const receipt = JSON.parse(process.env.S38_DEMO_RECEIPT ?? "{}") as {
    siteId?: string;
  };
  if (!/^[a-f0-9]{24}$/.test(receipt.siteId ?? ""))
    throw new Error("Isolated synthetic site unavailable");
  await page.context().clearCookies();
  const canvasPath = `/sites/${receipt.siteId}/canvas`;
  await page.goto(canvasPath);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/login" && url.searchParams.get("next") === canvasPath,
  );
  await signIn(page);
  await expect(page).toHaveURL((url) => url.pathname === canvasPath);
  await expect(page.locator("iframe[title='网站画布']")).toBeVisible();
});
