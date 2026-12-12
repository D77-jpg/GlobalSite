import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { gotoWorkspace, respectBrowserLimit } from "./helpers/site-login";

const enabled =
  process.env.S38_E2E_ISOLATED === "1" &&
  process.env.E2E_BASE_URL === "http://127.0.0.1:5188";
const skus = [
  "arc-one",
  "arc-dual",
  "arc-trio",
  "serein-64",
  "serein-83",
  "frame-filter",
  "rail-kit",
];
type Receipt = {
  siteId: string;
  pages: Record<string, string>;
  products: Record<string, string>;
};
const origin = "http://127.0.0.1:5188";

async function fixture(page: Page) {
  const receipt = JSON.parse(process.env.S38_DEMO_RECEIPT ?? "{}") as Receipt;
  if (!enabled || !/^[a-f0-9]{24}$/.test(receipt.siteId ?? ""))
    throw new Error("S38 synthetic fixture was not provided");
  const email = process.env.S38_DEMO_EMAIL ?? "";
  const password = process.env.S38_DEMO_PASSWORD ?? "";
  const login = () =>
    page.request.post(`${origin}/api/v1/auth/login`, {
      headers: { Origin: origin },
      data: { email, password },
      maxRedirects: 0,
    });
  let result = await login();
  if (result.status() === 429) {
    const wait = Math.max(
      1000,
      Math.min(60_000, Number(result.headers()["retry-after"] || "60") * 1000),
    );
    await result.dispose();
    test.setTimeout(test.info().timeout + wait + 10000);
    await page.waitForTimeout(wait);
    result = await login();
  }
  expect(result.status(), "synthetic isolation login").toBe(200);
  await result.dispose();
  return receipt;
}

async function requirePhotos(page: Page) {
  const canvas = page.frameLocator("iframe[title='网站画布']");
  await expect(canvas.locator("h1")).toBeVisible();
  const decoded = await page.locator("iframe").evaluate(async (node) => {
    const doc = (node as HTMLIFrameElement).contentDocument;
    if (!doc) return [];
    const images = Array.from(doc.images).filter(
      (image) =>
        image.closest("main") &&
        image.getAttribute("src")?.startsWith("/api/v1/assets/"),
    );
    for (const image of images) image.loading = "eager";
    return Promise.all(
      images.map(async (image) => {
        try {
          await image.decode();
          return Boolean(image.naturalWidth && image.alt);
        } catch {
          return false;
        }
      }),
    );
  });
  expect(decoded.length).toBeGreaterThan(0);
  expect(decoded).not.toContain(false);
}

test("S38 Verona: seven sections, seven real products, distinct gallery and enquiry is private", async ({
  page,
}) => {
  test.skip(!enabled, "Requires the dedicated S38 fixture launcher");
  test.setTimeout(120000);
  const receipt = await fixture(page);
  const url = `/sites/${receipt.siteId}/canvas`;
  await gotoWorkspace(page, url);
  let outside = 0;
  page.on("request", (request) => {
    if (
      request.url().startsWith("http") &&
      new URL(request.url()).origin !== origin
    )
      outside++;
  });
  const frame = page.frameLocator("iframe[title='网站画布']");
  await expect(frame.locator("body")).toHaveClass(
    /storefront-precision-industrial/,
  );
  await expect(frame.locator(".hero")).toBeVisible();
  for (const selector of [
    "#block-s38-coffee-trust-metrics",
    "#collection",
    "#block-s38-coffee-applications",
    "#block-s38-coffee-factory-qc",
    "#block-s38-coffee-oem-process",
    "#block-s38-coffee-faq",
    "#inquiry",
  ])
    await expect(frame.locator(selector)).toBeAttached();
  await expect(frame.locator("#block-s38-coffee-trust-metrics")).toContainText(
    /demo figures/i,
  );
  await expect(frame.locator("form[data-gs-inquiry]")).toHaveAttribute(
    "data-endpoint",
    "",
  );
  await expect(frame.locator("[data-inquiry-fields]")).toHaveAttribute(
    "disabled",
    "",
  );
  await expect(page.getByRole("button", { name: "发布上线" })).toHaveCount(0);
  await requirePhotos(page);

  // Reference-photo badges sit on the image edge of each card; they must never
  // intersect the copy rendered below the image (S38 acceptance regression).
  const badgeOverlaps = await frame
    .locator("main .concept-note")
    .evaluateAll((notes) =>
      notes.flatMap((note) => {
        const card = note.closest("article, li");
        if (!card) return [];
        const nr = note.getBoundingClientRect();
        const hit = [...card.querySelectorAll("h3, p, a")]
          .filter((el) => !el.contains(note))
          .map((el) => el.getBoundingClientRect())
          .filter(
            (r) =>
              !(
                nr.right <= r.left ||
                r.right <= nr.left ||
                nr.bottom <= r.top ||
                r.bottom <= nr.top
              ),
          );
        return hit.length ? [card.querySelector("h3")?.textContent ?? ""] : [];
      }),
    );
  expect(badgeOverlaps).toEqual([]);

  await page.getByLabel("页面切换").selectOption(receipt.pages.products);
  await expect(
    frame.locator("#collection [data-product-card]:visible"),
  ).toHaveCount(7);
  const category = frame.locator("[data-category-filter]");
  const options = await category
    .locator("option")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLOptionElement).value),
    );
  expect(options).toEqual(
    expect.arrayContaining([
      "/products/machines",
      "/products/grinders",
      "/products/accessories",
    ]),
  );
  for (const [value, count] of [
    ["/products/machines", 3],
    ["/products/grinders", 2],
    ["/products/accessories", 2],
  ] as const) {
    await category.selectOption(value);
    await expect(
      frame.locator("#collection [data-product-card]:visible"),
    ).toHaveCount(count);
  }
  await category.selectOption("");
  await frame.locator("[data-product-search]").fill("serein");
  await expect(
    frame.locator("#collection [data-product-card]:visible"),
  ).toHaveCount(2);

  const gallerySources = new Set<string>();
  for (const sku of skus) {
    await page.getByLabel("页面切换").selectOption(receipt.pages[sku]);
    await expect(page).toHaveURL(new RegExp(`page=${receipt.pages[sku]}$`));
    await expect(frame.locator("#block-specs tbody tr")).toHaveCount(11);
    const gallery = frame.locator(
      "#block-product-gallery [data-lightbox-trigger]",
    );
    await expect(gallery).toHaveCount(3);
    for (const source of await gallery.evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLElement).dataset.lightboxSrc ?? ""),
    ))
      gallerySources.add(source);
    if (sku === skus[0]) {
      await gallery.first().click();
      const dialog = frame.locator("[data-lightbox][open]");
      await expect(dialog).toBeVisible();
      const image = dialog.locator("img");
      const first = await image.getAttribute("src");
      await dialog.locator("[data-lightbox-next]").click();
      await expect(image).not.toHaveAttribute("src", first ?? "");
      await dialog.locator("[data-lightbox-close]").click();
      await expect(dialog).toHaveCount(0);
    }
    await requirePhotos(page);
  }
  expect(gallerySources.size).toBe(21);
  expect(outside).toBe(0);
  const csrf =
    (await page.context().cookies()).find((c) => c.name === "gs_csrf")?.value ??
    "";
  const headers = { Origin: origin, "X-CSRF-Token": csrf };
  const pageRow = (
    await (await page.request.get(`/api/v1/pages/${receipt.pages.home}`)).json()
  ).data;
  expect(
    (
      await page.request.post(`/api/v1/pages/${receipt.pages.home}/approve`, {
        headers,
        data: { revision: pageRow.revision },
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await page.request.post(`/api/v1/sites/${receipt.siteId}/builds`, {
        headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
        data: {},
      })
    ).status(),
  ).toBe(409);
});

test("S38 canvas: three themes persist across pages; checks and file upload are real", async ({
  page,
}) => {
  test.skip(!enabled, "Requires the dedicated S38 fixture launcher");
  test.setTimeout(120000);
  const receipt = await fixture(page);
  const url = `/sites/${receipt.siteId}/canvas`;
  await gotoWorkspace(page, url);
  const frame = page.frameLocator("iframe[title='网站画布']");
  await expect(frame.locator("body")).toHaveClass(
    /storefront-precision-industrial/,
  );
  const handle = await page
    .locator("iframe")
    .evaluateHandle((node) => (node as HTMLIFrameElement).contentDocument);
  for (const [label, value] of [
    ["欧美精品", "editorial-brand"],
    ["批发目录", "wholesale-catalog"],
    ["德系工业", "precision-industrial"],
  ] as const) {
    await page.getByRole("button", { name: "风格切换" }).click();
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(frame.locator("body")).toHaveClass(
      new RegExp(`storefront-${value}`),
    );
    expect(
      await page
        .locator("iframe")
        .evaluate(
          (node, prior) =>
            (node as HTMLIFrameElement).contentDocument === prior,
          handle,
        ),
    ).toBe(true);
    const reply = await respectBrowserLimit(page, async () => {
      const response = page.waitForResponse(
        (item) =>
          item.request().method() === "PATCH" &&
          item.url().endsWith("/storefront"),
      );
      await page.getByRole("button", { name: "应用到全站" }).click();
      return response;
    });
    expect(reply.status()).toBe(200);
    await expect(page.getByRole("region", { name: "站点主题" })).toHaveCount(0);
    const site = (
      await (await page.request.get(`/api/v1/sites/${receipt.siteId}`)).json()
    ).data;
    expect(site.storefrontTheme).toBe(value);
    const detail = (
      await (
        await page.request.get(
          `/api/v1/pages/${receipt.pages[skus[0]]}/canvas-preview`,
        )
      ).json()
    ).data;
    expect(detail.html).toContain(`storefront-${value}`);
  }
  await handle.dispose();
  await page.getByRole("button", { name: "买家体检" }).click();
  const checks = page.getByRole("region", { name: "买家体检结果" });
  await expect(checks).toContainText(/\d+\/100/);
  await expect(checks).toContainText("不是转化率");
  await page.getByRole("button", { name: "关闭体检" }).click();

  await page.locator(".decision-capsule input[type=file]").setInputFiles({
    name: "atlas-fixture.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 120, height: 90, channels: 3, background: "#3a5b6e" },
    })
      .png()
      .toBuffer(),
  });
  await expect(page.getByText("暂无提取能力，可先只上传。")).toBeVisible();
  const upload = await respectBrowserLimit(page, async () => {
    const reply = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/assets"),
    );
    await page.getByRole("button", { name: "仅上传" }).click();
    return reply;
  });
  expect(upload.status()).toBe(201);
  await expect(page.getByText("已保存到资料库。")).toBeVisible();
});

test("S38 full Verona canvas is legible on desktop, tablet and mobile", async ({
  page,
}, info) => {
  test.skip(!enabled, "Requires the dedicated S38 fixture launcher");
  test.setTimeout(120000);
  const receipt = await fixture(page);
  await gotoWorkspace(
    page,
    `/sites/${receipt.siteId}/canvas?page=${receipt.pages.home}`,
  );
  const surface = page.locator("iframe[title='网站画布']");
  const frame = page.frameLocator("iframe[title='网站画布']");
  const viewportFit = () =>
    surface.evaluate((node) => {
      const doc = (node as HTMLIFrameElement).contentDocument;
      if (!doc) return false;
      const root = doc.documentElement;
      const text = doc.querySelector(".hero h1");
      const box = text?.getBoundingClientRect();
      return (
        root.scrollWidth <= root.clientWidth + 1 &&
        Boolean(
          box &&
            box.width > 80 &&
            box.height > 22 &&
            box.right <= root.clientWidth + 1 &&
            box.left >= -1,
        )
      );
    });
  await expect(frame.locator(".hero img")).toBeVisible();
  await frame
    .locator(".hero img")
    .evaluate((element) => (element as HTMLImageElement).decode());
  for (const [label, theme] of [
    ["德系工业", "precision-industrial"],
    ["欧美精品", "editorial-brand"],
    ["批发目录", "wholesale-catalog"],
  ] as const) {
    await page.getByRole("button", { name: "风格切换" }).click();
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.getByRole("button", { name: "关闭主题" }).click();
    await expect(frame.locator("body")).toHaveClass(
      new RegExp(`storefront-${theme}`),
    );
    for (const width of [1440, 768, 390, 375]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
      expect(await viewportFit(), `${theme} ${width}px`).toBe(true);
      if (width <= 630) {
        const canvasBottom = await surface.evaluate((element) => element.getBoundingClientRect().bottom);
        const capsuleTop = await page.locator(".decision-capsule").evaluate((element) => element.getBoundingClientRect().top);
        expect(capsuleTop).toBeGreaterThanOrEqual(canvasBottom - 1);
      }
      if (width === 1440 || width === 390)
        await page.screenshot({
          path: info.outputPath(`home-${theme}-${width}.png`),
          animations: "disabled",
        });
    }
  }
  await page.getByRole("button", { name: "风格切换" }).click();
  await page.getByRole("button", { name: "德系工业", exact: true }).click();
  await page.getByRole("button", { name: "关闭主题" }).click();
  await page.getByLabel("页面切换").selectOption(receipt.pages["arc-trio"]);
  await expect(frame.locator("#block-specs tbody tr")).toHaveCount(11);
  for (const width of [1440, 768, 390, 375]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    expect(await viewportFit(), `product ${width}px`).toBe(true);
    if (width === 1440 || width === 390) {
      await frame
        .locator(".hero img")
        .evaluate((element) => (element as HTMLImageElement).decode());
      await page.screenshot({
        path: info.outputPath(`product-industrial-${width}.png`),
        animations: "disabled",
      });
    }
  }
});

test("S54 workspace preserves readable previews, actions and tabs at all four widths", async ({
  page,
}) => {
  test.skip(!enabled, "Requires the dedicated S38 fixture launcher");
  test.setTimeout(150000);
  const { siteId } = await fixture(page);
  const site = "/sites/" + siteId;
  const box = async (selector: string) => {
    const element = page.locator(selector).first();
    await expect(element).toBeVisible();
    const rect = await element.boundingBox();
    if (!rect) throw new Error("Missing rectangle: " + selector);
    return rect;
  };
  const preview = async (selector: string) => {
    await expect(
      page.frameLocator(selector).first().locator("h1").first(),
    ).toBeVisible();
    const frame = await box(selector);
    expect(frame.width).toBeGreaterThan(230);
    expect(frame.height).toBeGreaterThan(300);
    expect(frame.x + frame.width).toBeLessThanOrEqual(
      page.viewportSize()!.width + 1,
    );
  };
  const sizes = [
    [375, 812],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ];
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoWorkspace(page, site + "/cockpit");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    if (width < 640) {
      if (width === 390)
        await page
          .locator(".sp-browser-chrome .sp-device-switch button")
          .last()
          .click();
      await preview(".sp-preview-iframe-mobile");
      await page.locator(".sp-phone-solo-bar button").first().click();
    }
    await preview(".sp-preview-iframe");
    if (width < 1024) {
      await page.locator(".sp-cockpit-toggle").click();
      await expect(page.locator(".sp-cockpit-rail")).toBeVisible();
      const send = page.locator(".sp-composer-send");
      await expect(send).toBeDisabled();
      const tools = await box(".sn-composer-tools");
      const input = await box(".sp-composer-input");
      const foot = await box(".sp-composer-foot");
      expect(tools.y + tools.height).toBeLessThanOrEqual(input.y);
      expect(input.y + input.height).toBeLessThanOrEqual(foot.y);
      if (width < 640) {
        expect((await box(".sn-composer-chip")).height).toBeGreaterThanOrEqual(44);
        expect((await box(".sp-composer-send")).height).toBeGreaterThanOrEqual(44);
      }
      if (width === 390) {
        const modes = page.locator(".sn-composer-chip");
        await modes.last().click();
        await expect(modes.last()).toHaveAttribute("aria-pressed", "true");
        await expect(send).toBeDisabled();
        await page.locator(".sn-composer-attach").click();
        const menu = await box(".sn-upload-popover");
        expect(menu.x).toBeGreaterThanOrEqual(0);
        expect(menu.x + menu.width).toBeLessThanOrEqual(width);
        await page.locator(".sn-composer-attach").click();
        await modes.first().click();
        await expect(modes.first()).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(".sp-consent-inline input")).not.toBeChecked();
      }
      await page.locator(".sp-cockpit-toggle").click();
    } else {
      const rail = await box(".sp-cockpit-rail");
      const browser = await box(".sp-device-desktop");
      expect(Math.abs(rail.y - browser.y)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(rail.y + rail.height - browser.y - browser.height),
      ).toBeLessThanOrEqual(1);
      const lights = page.locator(".sp-browser-chrome .sp-traffic-lights span");
      const colors = ["rgb(255, 95, 86)", "rgb(255, 189, 46)", "rgb(39, 201, 63)"];
      await expect(lights).toHaveCount(colors.length);
      for (const [index, color] of colors.entries()) {
        await expect(lights.nth(index)).toBeVisible();
        await expect(lights.nth(index)).toHaveCSS("background-color", color);
      }
      await page.locator(".sp-twin-toggle").click();
      const desk = await box(".sp-device-desktop");
      const phone = await box(".sp-device-mobile");
      expect(phone.x).toBeGreaterThanOrEqual(desk.x + desk.width);
    }
  }
  await page.locator(".sp-publish-btn").click();
  const tabs = page.locator(".sn-underline-tab");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(tabs).toHaveCount(4);
    for (const [index, tab] of (await tabs.all()).entries()) {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      expect(
        await tab.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      ).toBe(true);
      const rect = (await tab.boundingBox())!;
      expect(rect.y + rect.height).toBeLessThanOrEqual(
        (await box(".sn-publish-body")).y,
      );
      if (index === 0) {
        const checks = page.locator("ol.sn-checklist > li.sn-check-card");
        await expect(checks).toHaveCount(5);
        const passed = await checks.locator(".sn-check-icon.is-ok").count();
        await expect(page.locator(".sn-check-count")).toContainText(`${passed} / 5`);
        await expect(page.locator(".sn-check-heading .sn-recheck")).toBeVisible();
        if (width === 1440) {
          const sheet = await box(".sp-modal-sheet.is-publish");
          const grid = await box(".sn-publish-grid");
          const bottom = sheet.y + sheet.height - (grid.y + grid.height);
          expect(bottom).toBeGreaterThanOrEqual(0);
          expect(bottom).toBeLessThanOrEqual(32);
        }
        for (const check of await checks.all()) {
          const title = await check.locator("strong").boundingBox();
          const badge = await check.locator(".sn-badge").boundingBox();
          if (!title || !badge) throw new Error("Missing checklist heading or status");
          expect(
            title.x + title.width <= badge.x + 1 ||
              title.y + title.height <= badge.y + 1,
          ).toBe(true);
          expect(await check.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        }
        const review = page.locator(".sn-checklist .sn-check-link");
        await review.click({ trial: true });
        expect((await box(".sn-check-link")).height).toBeGreaterThanOrEqual(24);
      }
    }
  }
  await page.keyboard.press("Escape");
  await expect(page.locator(".sn-publish-tabs")).toHaveCount(0);
  const canvasSources = await respectBrowserLimit(page, async () => {
    const sources = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/v1" + site + "/sources",
    );
    await gotoWorkspace(page, site + "/spatial");
    return sources;
  });
  expect(canvasSources.status(), "canvas sources").toBe(200);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const canvas = page.locator(".sp-canvas-viewport");
    await expect(canvas).toBeVisible();
    await expect
      .poll(() => canvas.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    const action = await box(".sp-hero-actions .sp-enter-btn");
    expect(action.x + action.width).toBeLessThan(width);
    expect(action.y + action.height).toBeLessThan(height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // A busy shared bucket can reject the drawer read even after the canvas loads.
  // Only retry a confirmed 429, using the visible recovery action.
  const products = await respectBrowserLimit(page, async (retry) => {
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1/products" &&
        r.request().method() === "GET",
    );
    if (!retry) {
      await page.locator(".sp-kb-link").first().click();
    } else {
      await page
        .locator(".sp-drawer-sheet")
        .getByRole("button", { name: "重试" })
        .click();
    }
    return response;
  });
  expect(products.status(), "drawer products").toBe(200);
  await expect(page.locator(".sn-list-card").first()).toBeVisible();
  await page.locator(".sn-list-card").first().click();
  await expect(page.locator(".sn-inspector-hero")).toBeVisible();
  await page.locator(".sn-list-back").click();
  expect((await box(".sp-drawer-sheet")).width).toBeGreaterThanOrEqual(388);
  await page.keyboard.press("Escape");
  await page.locator(".sp-hud button:has(.lucide-settings)").first().click();
  await expect(page.locator(".sn-settings-scroll")).toBeVisible();
  for (const [width, height] of sizes.slice(0, 3)) {
    await page.setViewportSize({ width, height });
    expect((await box(".sp-settings-modal-nav")).height).toBeLessThan(80);
  }
  await page.locator(".sp-settings-modal-nav").getByText("询盘设置").click();
  const aiNotice = page.locator(".sn-switch-copy small", {
    hasText: "平台 AI 仅接收脱敏后的留言文本",
  });
  await expect(aiNotice).toContainText("不接收联系字段和附件");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await aiNotice.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect(aiNotice).toBeInViewport({ ratio: 1 });
    expect(
      await aiNotice.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  await gotoWorkspace(page, site + "?tab=guide");
  await expect(page.locator(".s45-demo-preview")).toHaveAttribute(
    "href",
    site + "/spatial",
  );
  await expect(
    page.locator('.s45-inspector a[href="/sites/new"]'),
  ).toBeVisible();
  await expect(page.locator(".s45-consent-box")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "选择首页设计" })).toHaveCount(
    0,
  );
  await gotoWorkspace(page, "/skills");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const title = await box(".sp-brand-title");
    const caret = await box(".sp-brand-trigger .sp-caret");
    expect(title.x + title.width).toBeLessThanOrEqual(caret.x);
    expect(
      await page
        .locator(".sp-brand-title")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    // Small intermediate weights can select a bold CJK face on Windows.
    for (const selector of [
      ".skm-filter-btn.is-active",
      ".skm-btn-demo",
      ".skm-btn-apply",
    ]) {
      const button = page.locator(selector).first();
      await expect(button).toHaveCSS("font-size", "14px");
      await expect(button).toHaveCSS("font-weight", "400");
      await expect(button).toHaveCSS("background-image", "none");
      expect((await box(selector)).height).toBeGreaterThanOrEqual(
        width < 640 ? 44 : 32,
      );
      expect(
        await button.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.scrollHeight <= el.clientHeight + 1,
        ),
      ).toBe(true);
    }
    await page.locator(".skm-btn-demo").first().click();
    if (width < 640) {
      await preview(".skm-studio-phone-iframe");
      await page.locator(".skm-device-toggle button").first().click();
    }
    await preview(".skm-studio-iframe");
    if (width <= 1024) {
      await page.locator(".skm-show-details").click();
      await expect(page.locator(".skm-studio-aside")).toBeVisible();
      await page.locator(".skm-show-details").click();
      await preview(".skm-studio-iframe");
    }
    await page.locator(".skm-studio-close").click();
  }
  // The studio close control can leave the pointer over the publish action.
  await page.mouse.move(0, 0);
  const filter = page.locator(".skm-filter-btn.is-active").first();
  for (const theme of ["dark", "light"]) {
    if (theme === "light") await page.locator(".sp-hud .theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(filter).toHaveCSS(
      "background-color",
      theme === "dark" ? "rgb(49, 56, 68)" : "rgb(255, 255, 255)",
    );
    for (const selector of [".skm-btn-apply", ".sp-publish-btn"]) {
      const action = page.locator(selector).first();
      await expect(action).toHaveCSS("background-color", "rgb(41, 95, 206)");
      await expect(action).toHaveCSS("color", "rgb(255, 255, 255)");
      await expect(action).toHaveCSS("border-radius", "7px");
    }
  }

  const siteList = await respectBrowserLimit(page, async () => {
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1/sites" &&
        r.request().method() === "GET",
    );
    await gotoWorkspace(page, "/sites");
    return response;
  });
  expect(siteList.status(), "workspace site list").toBe(200);
  const card = page.locator(".sn-site-card").first();
  await expect(card.locator(".sn-site-preview-chrome a")).toHaveAttribute(
    "href",
    site + "/preview",
  );
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const identity = await box(".sn-site-identity");
    const actions = await box(".sn-site-actions");
    const settings = await box(".sn-site-settings");
    const chrome = await box(".sn-site-preview-chrome");
    expect(actions.y + actions.height).toBeLessThanOrEqual(chrome.y);
    if (width === 1440) {
      expect(actions.y).toBeLessThan(identity.y + identity.height);
      expect(actions.x + actions.width).toBeLessThanOrEqual(settings.x);
    } else if (width < 640) {
      expect(actions.y).toBeGreaterThanOrEqual(identity.y + identity.height);
      expect(actions.height).toBeGreaterThanOrEqual(44);
    }
    await expect(card.locator(".sn-site-actions a")).toHaveCount(2);
    await expect(card.locator(".sn-site-preview-dots i")).toHaveCount(3);
  }
});

test("S59 media groups, search and selection work at all four widths", async ({
  page,
}) => {
  test.skip(!enabled, "Requires the dedicated S38 fixture launcher");
  test.setTimeout(150000);
  const { siteId } = await fixture(page);
  const site = "/sites/" + siteId;
  const canvas = await respectBrowserLimit(page, async () => {
    const sources = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/v1" + site + "/sources",
    );
    await gotoWorkspace(page, site + "/spatial");
    return sources;
  });
  expect(canvas.status(), "canvas sources").toBe(200);
  const media = page.locator(
    ".sp-kb-node:has([data-port=kb-assets]) .sp-kb-link",
  );
  await expect(media).toBeVisible();
  const response = await respectBrowserLimit(page, async (retry) => {
    const read = page.waitForResponse(
      (res) =>
        res.url().endsWith("/assets?limit=100") &&
        res.request().method() === "GET",
    );
    if (retry)
      await page.locator(".sn-media-library [role=alert] button").click();
    else await media.click();
    return read;
  });
  expect(response.status()).toBe(200);
  const filters = page.locator(".sn-media-filters");
  const docs = filters.locator('[data-category="document"]');
  const images = filters.locator('[data-category="image"]');
  const all = filters.locator("button").first();
  const tiles = page.locator(".sn-media-tile");
  const detail = page.locator(".sn-media-file-info");
  const search = page.locator(".sn-media-toolbar input[type=search]");
  await expect(images).toBeVisible();
  const upload = await respectBrowserLimit(page, async () => {
    const uploaded = page.waitForResponse(
      (res) =>
        res.url().endsWith("/assets") && res.request().method() === "POST",
    );
    await page.locator(".sn-media-toolbar input[type=file]").setInputFiles({
      name: "S59-spec.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
    return uploaded;
  });
  expect(upload.status()).toBe(201);
  await expect(docs).toHaveAttribute("aria-pressed", "true");
  await expect(detail).toContainText("S59-spec.pdf");
  await page.locator(".sn-drawer-col.is-right .sn-switch-row").last().click();
  await expect(page.locator(".sn-switch input:checked")).toHaveCount(1);
  await images.click();
  await expect(page.locator(".sn-switch input:checked")).toHaveCount(0);
  await expect(page.locator(".sn-media-expand")).toBeVisible();
  await all.click();
  await expect(page.locator(".sn-media-section")).toHaveCount(2);
  await expect(tiles).toHaveCount(5);
  await page.locator(".sn-media-heading button").first().click();
  await expect(tiles).toHaveCount(
    Number(await images.locator("span").textContent()),
  );
  for (const [width, height] of [
    [375, 812],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await docs.click();
    await expect(tiles).toHaveCount(1);
    await expect(tiles.first()).toContainText("S59-spec.pdf");
    expect(
      await filters.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await tiles.first().click();
    await expect(detail).toBeVisible();
    await expect(detail).toContainText("S59-spec.pdf");
    if (width < 900) await page.locator(".sn-list-back").click();
    await search.fill("S59-spec");
    await images.click();
    await expect(detail).toHaveCount(0);
    await expect(tiles).toHaveCount(0);
    await page.locator(".sn-media-library .sn-empty-state button").click();
    await expect(search).toHaveValue("");
    await expect(all).toHaveAttribute("aria-pressed", "true");
  }
  await docs.click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator(".sn-drawer-col.is-right .is-danger").click();
  await expect(docs).toHaveCount(0);
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(detail).not.toContainText("S59-spec.pdf");
});
