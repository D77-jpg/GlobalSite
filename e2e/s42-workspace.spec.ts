import { expect, test, type Locator, type Page, type Response } from "@playwright/test";
import { seedS38Canvas } from "./helpers/s38-fixture";
import { gotoWorkspace } from "./helpers/site-login";

const enabled =
  process.env.S38_E2E_ISOLATED === "1" &&
  process.env.E2E_BASE_URL === "http://127.0.0.1:5188";

async function textContrast(locator: Locator) {
  return locator.evaluate((node) => {
    const parse = (value: string) => {
      const channels = value.match(/[\d.]+/g)?.map(Number);
      if (!channels || channels.length < 3)
        throw Error("Computed text color unavailable");
      return channels;
    };
    const luminance = (channels: number[]) =>
      channels
        .slice(0, 3)
        .map((channel) => {
          const value = channel / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        })
        .reduce(
          (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
          0,
        );
    let ancestor: Element | null = node;
    let background: number[] | undefined;
    while (ancestor) {
      const color = parse(getComputedStyle(ancestor).backgroundColor);
      if ((color[3] ?? 1) === 1) {
        background = color;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (!background) throw Error("Opaque text background unavailable");
    const a = luminance(parse(getComputedStyle(node).color));
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

async function expectWithinWidth(locator: Locator, width: number) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
}

async function expectTopbarFits(page: Page) {
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  const bar = page
    .locator(".product-shell :is(.gs-refine-bar, .mac-toolbar):visible")
    .first();
  // The stage is its own scroll container, so scroll the header into view
  // instead of assuming a window-level scroll position.
  await expect(bar).toBeVisible();
  await bar.scrollIntoViewIfNeeded();
  const bounds = await bar.boundingBox();
  expect(bounds).toBeTruthy();
  const viewport = page.viewportSize()!;
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  expect(bounds!.height).toBeLessThan(viewport.height);
  expect(bounds!.x).toBeGreaterThanOrEqual(-1);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
  for (const control of await bar.locator("button, select, a").all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.y).toBeGreaterThanOrEqual(bounds!.y);
    expect(box!.y + box!.height).toBeLessThanOrEqual(
      bounds!.y + bounds!.height + 1,
    );
  }
}

async function storefrontAppearance(surface: Locator) {
  return surface.evaluate((node) => {
    const frame = node as HTMLIFrameElement;
    const document = frame.contentDocument;
    const body = document?.body;
    if (!body) throw Error("Storefront document unavailable");
    return {
      background: getComputedStyle(body).backgroundColor,
      color: getComputedStyle(body).color,
      classes: body.className,
      theme: document.documentElement.getAttribute("data-theme"),
      bodyTheme: body.getAttribute("data-theme"),
      scripts: document.querySelectorAll("script").length,
    };
  });
}

test.beforeEach(async ({ page }) => {
  test.skip(!enabled, "Requires the isolated S38 Compose stack and fixtures");
  test.setTimeout(180000);
  await page.addInitScript(() => {
    localStorage.setItem("globalsite_locale", "zh");
    localStorage.setItem("globalsite_studio_theme", "dark");
  });
});

test("S42 site workspace: neutral chrome, real pages, device previews and recoverable narrow regions", async ({
  page,
  request,
}) => {
  const { siteId, homePage, productPage } = await seedS38Canvas({
    page,
    request,
  });
  const errors: string[] = [];
  const queued: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("request", (req) => {
    if (
      req.method() === "POST" &&
      new URL(req.url()).pathname === `/api/v1/sites/${siteId}/agent-runs`
    )
      queued.push("agent-task");
  });
  await gotoWorkspace(page, `/sites/${siteId}?tab=guide`);
  await expect(page.locator(".site-guide")).toBeVisible();
  const previewFold = page.locator(".soho-preview-fold");
  await expect(previewFold).not.toHaveAttribute("open");
  await previewFold.getByText("查看当前网页", { exact: true }).click();
  await expect(previewFold).toHaveAttribute("open", "");
  const workspace = page.locator(".site-canvas-workspace");
  const surface = workspace.locator('iframe[title="当前页面预览"]');
  const preview = page.frameLocator('iframe[title="当前页面预览"]');
  await expect(preview.locator("h1").first()).toHaveText(
    homePage.presentation.headline,
    { timeout: 20000 },
  );
  await expect(surface).toHaveAttribute("sandbox", "allow-same-origin");
  expect((await storefrontAppearance(surface)).scripts).toBe(0);
  // S42/S47 guarantee low-chroma chrome surfaces: Dark Spatial (#0B0D12, delta 7)
  // and Warm Alabaster (#F4F3EF, delta 5) stay restrained without heavy color cast.
  const neutralChrome = async (selector: string) => {
    const value = await page
      .locator(selector)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = (value.match(/\d+/g) ?? []).map(Number);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(10);
  };
  await neutralChrome(".product-shell.mac-shell");
  await neutralChrome(".site-canvas-pages");
  const current = workspace.locator(
    '.site-canvas-page-list button[aria-pressed="true"]',
  );
  await expect(current).toHaveCSS("background-image", "none");
  // Selected row uses the neutral surface-2 token; assert it is a real, opaque
  // fill distinct from the list background rather than one historical hex.
  const selectedFill = await current.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(selectedFill).not.toBe("rgba(0, 0, 0, 0)");
  expect(selectedFill).not.toBe(
    await workspace
      .locator(".site-canvas-pages")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  );
  await expect.poll(() => textContrast(current)).toBeGreaterThanOrEqual(4.5);
  expect(await textContrast(current.locator("small"))).toBeGreaterThanOrEqual(
    4.5,
  );
  const originalAppearance = await storefrontAppearance(surface);
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await neutralChrome(".site-canvas-pages");
  expect(await storefrontAppearance(surface)).toEqual(originalAppearance);
  await expect.poll(() => textContrast(current)).toBeGreaterThanOrEqual(4.5);
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await storefrontAppearance(surface)).toEqual(originalAppearance);

  await workspace
    .locator(".site-canvas-page-list button")
    .filter({ hasText: productPage.title })
    .click();
  await expect(preview.locator("h1").first()).toHaveText(
    productPage.presentation.headline,
    { timeout: 20000 },
  );
  await expect(workspace.locator(".site-canvas-toolbar strong")).toHaveText(
    productPage.title,
  );
  for (const [label, mode, width] of [
    ["平板预览", "tablet", 768],
    ["手机预览", "mobile", 390],
    ["桌面预览", "desktop", 1440],
  ] as const) {
    const button = workspace.getByRole("button", { name: label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(workspace.locator(".site-canvas-preview")).toHaveClass(
      new RegExp(`is-${mode}`),
    );
    expect(
      await surface.evaluate(
        (node) => (node as HTMLIFrameElement).contentWindow?.innerWidth,
      ),
    ).toBe(width);
  }
  await workspace.getByRole("button", { name: "收起页面栏" }).click();
  await expect(workspace.locator(".site-canvas-pages")).toBeHidden();
  await workspace.getByRole("button", { name: "展开页面栏" }).click();
  await expect(workspace.locator(".site-canvas-pages")).toBeVisible();
  await workspace.getByRole("button", { name: "收起 Agent" }).click();
  await expect(workspace.locator(".site-canvas-agent")).toBeHidden();
  await workspace.getByRole("button", { name: "展开 Agent" }).click();
  await expect(workspace.locator(".site-canvas-agent")).toBeVisible();
  await expect(workspace.locator(".gs-copilot-form select")).toHaveValue(
    "review",
  );
  const generate = workspace.getByRole("button", {
    name: "检查页面问题",
    exact: true,
  });
  await expect(generate).toBeDisabled();
  const consent = workspace.locator(
    '.gs-copilot-consent input[type="checkbox"]',
  );
  await consent.check();
  await expect(generate).toBeEnabled();
  // Filled action uses the workspace accent token, not the retired S43 purple.
  const generateFill = await generate.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(generateFill).not.toBe("rgba(0, 0, 0, 0)");
  expect(await textContrast(generate)).toBeGreaterThanOrEqual(4.5);
  await consent.uncheck();

  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectTopbarFits(page);
    const areas = workspace.locator(".site-canvas-areas");
    if (width < 900) {
      await areas.getByRole("button", { name: "页面", exact: true }).click();
      await expect(workspace.locator(".site-canvas-pages")).toBeVisible();
      await workspace
        .locator(".site-canvas-page-list button")
        .filter({ hasText: homePage.title })
        .click();
      await expect(workspace.locator(".site-canvas-main")).toBeVisible();
      await areas.getByRole("button", { name: "Agent", exact: true }).click();
      await expect(workspace.locator(".site-canvas-agent")).toBeVisible();
      await expectWithinWidth(generate, width);
      await areas.getByRole("button", { name: "画布", exact: true }).click();
      await expect(workspace.locator(".site-canvas-main")).toBeVisible();
      await expect(preview.locator("h1").first()).toHaveText(
        homePage.presentation.headline,
        { timeout: 20000 },
      );
    }
    await expectWithinWidth(workspace.locator(".site-canvas-devices"), width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `site workspace width ${width}`,
    ).toBe(true);
    await page.screenshot({ path: `test-results/s42-site-${width}.png` });
  }
  expect(queued).toEqual([]);
  expect(errors).toEqual([]);
});

test("S42 page editor: real sibling pages, independent storefront theme and usable panel navigation", async ({
  page,
  request,
}) => {
  const { homePage, productPage } = await seedS38Canvas({ page, request });
  const editor = page.locator(".gs-refine-shell");
  const surface = editor.locator("iframe.gs-refine-iframe");
  const preview = page.frameLocator("iframe.gs-refine-iframe");
  const previewPath = `/api/v1/pages/${homePage.id}/preview`;
  let retryAfter: string | undefined;
  const watchPreviewLimit = (response: Response) => {
    const path = new URL(response.url()).pathname;
    if (
      response.status() === 429 &&
      (path === previewPath || path === `${previewPath}-draft`)
    ) {
      retryAfter = response.headers()["retry-after"];
    }
  };
  const expectHomePreview = () =>
    expect(preview.locator("h1").first()).toHaveText(
      homePage.presentation.headline,
      { timeout: 20000 },
    );
  page.on("response", watchPreviewLimit);
  try {
    await gotoWorkspace(page, `/pages/${homePage.id}`);
    await expectHomePreview();
  } catch (error) {
    if (!retryAfter) throw error;
    const seconds = Number(retryAfter);
    if (!/^\d+$/.test(retryAfter) || seconds > 60)
      throw Error("Unexpected editor preview Retry-After", { cause: error });
    test.setTimeout(test.info().timeout + seconds * 1000 + 20000);
    await page.waitForTimeout(seconds * 1000);
    await editor.getByRole("button", { name: "刷新预览", exact: true }).click();
    await expectHomePreview();
  } finally {
    page.off("response", watchPreviewLimit);
  }
  await expect(surface).toHaveAttribute("sandbox", "allow-same-origin");
  const originalAppearance = await storefrontAppearance(surface);
  expect(originalAppearance.scripts).toBe(0);
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await storefrontAppearance(surface)).toEqual(originalAppearance);
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await storefrontAppearance(surface)).toEqual(originalAppearance);

  // The macOS editor opens canvas-first, so the page panel may start collapsed.
  const pagePanelToggle = editor.locator(
    '.gs-refine-panel-controls button[aria-controls="gs-editor-left"]',
  );
  if (await editor.locator("#gs-editor-left").isVisible())
    await pagePanelToggle.click();
  await expect(editor.locator("#gs-editor-left")).toBeHidden();
  await pagePanelToggle.click();
  await expect(editor.locator("#gs-editor-left")).toBeVisible();
  await editor.getByRole("button", { name: "收起属性栏" }).click();
  await expect(editor.locator("#gs-editor-inspector")).toBeHidden();
  await editor.getByRole("button", { name: "展开属性栏" }).click();
  await expect(editor.locator("#gs-editor-inspector")).toBeVisible();
  const rightTabs = editor.getByRole("tablist", { name: "页面属性" });
  await rightTabs.getByRole("tab", { name: "AI", exact: true }).click();
  await expect(editor.locator("#gs-editor-agent")).toBeVisible();
  await rightTabs.getByRole("tab", { name: "内容", exact: true }).click();
  await expect(editor.locator("#gs-editor-properties")).toBeVisible();
  await editor.getByRole("button", { name: "专注预览", exact: true }).click();
  await expect(editor.locator("#gs-editor-left")).toBeHidden();
  await expect(editor.locator("#gs-editor-inspector")).toBeHidden();
  await expect(surface).toBeVisible();
  await editor.getByRole("button", { name: "返回编辑", exact: true }).click();
  await expect(editor.locator("#gs-editor-left")).toBeVisible();

  await editor
    .locator(`#gs-editor-pages a[href='/pages/${productPage.id}']`)
    .click();
  await expect(page).toHaveURL(new RegExp(`/pages/${productPage.id}$`));
  await expect(preview.locator("h1").first()).toHaveText(
    productPage.presentation.headline,
    { timeout: 20000 },
  );
  await expect(
    editor.locator(`#gs-editor-pages a[href='/pages/${productPage.id}']`),
  ).toHaveAttribute("aria-current", "page");
  for (const [label, mode, width] of [
    ["平板", "tablet", 768],
    ["手机", "mobile", 390],
    ["桌面", "desktop", 1440],
  ] as const) {
    const button = editor
      .locator(".gs-refine-vp-group")
      .getByRole("button", { name: label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(editor.locator(".gs-refine-frame")).toHaveClass(
      new RegExp(`is-${mode}`),
    );
    expect(
      await surface.evaluate(
        (node) => (node as HTMLIFrameElement).contentWindow?.innerWidth,
      ),
    ).toBe(width);
  }
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectTopbarFits(page);
    const areas = editor.locator(".gs-refine-area-switch");
    if (width < 900) {
      await areas.getByRole("button", { name: "页面与图层" }).click();
      await expect(editor.locator("#gs-editor-left")).toBeVisible();
      await areas.getByRole("button", { name: "Agent / 属性" }).click();
      await expect(editor.locator("#gs-editor-inspector")).toBeVisible();
      await expectWithinWidth(rightTabs, width);
      await areas.getByRole("button", { name: "画布", exact: true }).click();
      await expect(editor.locator(".gs-refine-canvas-col")).toBeVisible();
    }
    // The controls may scroll inside their own bar, but the editor page itself
    // must never overflow the viewport.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      `editor ${width}px horizontal overflow`,
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `page editor width ${width}`,
    ).toBe(true);
    await page.screenshot({ path: `test-results/s42-editor-${width}.png` });
  }
  let saved = await page.request.get(`/api/v1/pages/${productPage.id}`);
  if (saved.status() === 429) {
    const retryAfter = saved.headers()["retry-after"];
    const seconds = Number(retryAfter);
    await saved.dispose();
    if (
      !retryAfter ||
      !/^\d+$/.test(retryAfter) ||
      !Number.isFinite(seconds) ||
      seconds < 0 ||
      seconds > 60
    )
      throw Error("Unexpected page read Retry-After");
    test.setTimeout(test.info().timeout + seconds * 1000 + 5000);
    await page.waitForTimeout(seconds * 1000);
    saved = await page.request.get(`/api/v1/pages/${productPage.id}`);
  }
  expect(saved.status()).toBe(200);
  const stored = (await saved.json()).data;
  expect(stored.revision).toBe(productPage.revision);
  expect(stored.presentation.headline).toBe(productPage.presentation.headline);
});
