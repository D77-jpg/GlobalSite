import { expect, test } from "@playwright/test";
import { seedS38Canvas } from "./helpers/s38-fixture";
import { gotoWorkspace } from "./helpers/site-login";

const enabled = process.env.S38_E2E_ISOLATED === "1";

test("S38 canvas: same document local editing, revision save, conflict and real page switching", async ({
  page,
  request,
  baseURL,
  browser,
}) => {
  test.skip(
    !enabled,
    "Run with the isolated S38 launcher; never seed a user's workspace.",
  );
  test.setTimeout(90000);
  const { siteId, productId, homePage, productPage } = await seedS38Canvas({
    page,
    request,
  });
  const root = `/sites/${siteId}/canvas`;
  await gotoWorkspace(page, `${root}?page=${homePage.id}`);
  const toolbar = page.locator(".decision-toolbar");
  const surface = page.locator('iframe[title="网站画布"]');
  const canvas = page.frameLocator('iframe[title="网站画布"]');
  const headline = canvas.locator('[data-canvas-field="headline"]');
  const pitch = canvas.locator(
    `[data-canvas-field="product:${productId}:pitch"]`,
  );
  await expect(headline).toHaveText(homePage.presentation.headline);
  await expect(canvas.locator("body")).toHaveClass(/pack-precision/);
  // S45 macOS shell defaults to the light desktop; the canvas chrome still
  // follows `data-canvas-chrome-theme`, so set the app theme explicitly first.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  // Assert token parity instead of one historical hex: the canvas chrome must
  // follow the workspace shell tokens, never the storefront theme.
  const chromeOf = () =>
    toolbar.evaluate((el) => getComputedStyle(el).backgroundColor);
  const darkChrome = await chromeOf();
  expect(darkChrome).not.toBe("rgba(0, 0, 0, 0)");
  await page.screenshot({ path: "test-results/product-theme-canvas-1440.png" });
  const readStorefrontAppearance = () =>
    canvas.locator("body").evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      font: getComputedStyle(element).fontFamily,
      classes: element.className,
      siteTheme:
        element.ownerDocument.documentElement.getAttribute("data-theme"),
      bodyTheme: element.getAttribute("data-theme"),
    }));
  const storefrontColors = await readStorefrontAppearance();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  const lightChrome = await chromeOf();
  expect(lightChrome).not.toBe(darkChrome);
  expect(await readStorefrontAppearance()).toEqual(storefrontColors);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  expect(await chromeOf()).toBe(darkChrome);
  expect(await readStorefrontAppearance()).toEqual(storefrontColors);
  await expect(surface).toHaveAttribute("sandbox", "allow-same-origin");
  await expect(
    page.locator(".decision-toolbar + .decision-stage"),
  ).toBeVisible();
  // The canvas stays 1:1; the chrome bar may differ by a hairline border, so
  // assert a compact fixed height rather than one historical pixel value.
  const toolbarHeight = await toolbar.evaluate(
    (el) => el.getBoundingClientRect().height,
  );
  expect(toolbarHeight).toBeGreaterThanOrEqual(44);
  expect(toolbarHeight).toBeLessThanOrEqual(56);
  expect(await surface.evaluate((el) => el.getBoundingClientRect().width)).toBe(
    1440,
  );
  expect(
    await surface.evaluate(
      (node) =>
        (node as HTMLIFrameElement).contentDocument?.querySelectorAll("script")
          .length,
    ),
  ).toBe(0);
  await page.getByRole("button", { name: "打开菜单" }).click();
  // The drawer is translucent over the same chrome, so compare the RGB triplet
  // and require a mostly opaque fill instead of an exact solid hex.
  const drawerFill = await page
    .locator(".decision-drawer[open]")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  const rgba = (value: string) => (value.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const drawerRgb = rgba(drawerFill);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const drawerLuminance =
    0.2126 * channel(drawerRgb[0]) +
    0.7152 * channel(drawerRgb[1]) +
    0.0722 * channel(drawerRgb[2]);
  expect(drawerLuminance).toBeLessThan(0.2); // dark chrome, not storefront paper
  expect(drawerRgb[3] ?? 1).toBeGreaterThanOrEqual(0.85);
  // The drawer keeps every destination reachable; the exact count grows with
  // the site navigation, so assert a usable minimum and named buttons.
  const drawerNav = page
    .getByRole("navigation", { name: "工作区导航" })
    .getByRole("button");
  expect(await drawerNav.count()).toBeGreaterThanOrEqual(4);
  for (const button of await drawerNav.all())
    expect((await button.getAttribute("aria-label")) ?? (await button.textContent())).toBeTruthy();
  await expect(headline).toHaveAttribute("tabindex", "0");
  const closeFocus = await surface.evaluate(async (node) => {
    const frame = node as HTMLIFrameElement;
    const doc = frame.ownerDocument;
    const drawer = doc.querySelector<HTMLDialogElement>(
      ".decision-drawer[open]",
    );
    const opener = doc.querySelector(".decision-toolbar-start button");
    const field = frame.contentDocument?.querySelector<HTMLElement>(
      '[data-canvas-field="headline"]',
    );
    if (!drawer || !opener || !field)
      throw Error("Canvas focus targets missing");
    const closed = new Promise<void>((resolve) => {
      drawer.addEventListener("close", () => resolve(), { once: true });
    });
    drawer.close();
    const restoredOpener = doc.activeElement === opener;
    field.focus(); // Move on before the asynchronous close event is delivered.
    await closed;
    return { restoredOpener, keptCanvasFocus: doc.activeElement === frame };
  });
  expect(closeFocus).toEqual({ restoredOpener: true, keptCanvasFocus: true });

  const documentHandle = await surface.evaluateHandle(
    (node) => (node as HTMLIFrameElement).contentDocument,
  );
  const beforeSection = await canvas.locator(".hero").elementHandle();
  const priorPitch = (await pitch.textContent())?.trim();
  await expect(headline).toHaveAttribute("tabindex", "0");
  await headline.focus();
  await expect(surface).toBeFocused();
  await expect(headline).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = canvas.getByRole("dialog", { name: "首屏标题" });
  const field = dialog.getByLabel("新文案");
  await expect(field).toBeFocused();
  // Dark chrome surface: dark, opaque, and clearly not the storefront paper.
  const dialogFill = await dialog.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  const dialogRgb = rgba(dialogFill).slice(0, 3);
  const dialogLuminance =
    0.2126 * channel(dialogRgb[0]) +
    0.7152 * channel(dialogRgb[1]) +
    0.0722 * channel(dialogRgb[2]);
  expect(dialogLuminance).toBeLessThan(0.2);
  // The apply action uses the workspace accent token, not a hard-coded blue.
  const applyFill = await dialog
    .getByRole("button", { name: "应用到草稿" })
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(applyFill).not.toBe("rgba(0, 0, 0, 0)");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await expect(canvas.locator("html")).toHaveAttribute(
    "data-canvas-chrome-theme",
    "light",
  );
  // Light chrome: light surface, dark text (contrast checked rather than a hex).
  const [lightSurface, lightText] = await dialog.evaluate((el) => [
    getComputedStyle(el).backgroundColor,
    getComputedStyle(el).color,
  ]);
  const luminance = (value: string) => {
    const [r, g, b] = (value.match(/\d+/g) ?? []).map(Number);
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  expect(luminance(lightSurface)).toBeGreaterThan(0.7);
  expect(luminance(lightText)).toBeLessThan(0.25);
  await page.screenshot({
    path: "test-results/product-theme-canvas-popover-light.png",
  });
  expect(await readStorefrontAppearance()).toEqual(storefrontColors);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect(canvas.locator("html")).toHaveAttribute(
    "data-canvas-chrome-theme",
    "dark",
  );
  const darkDialogFill = await dialog.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  const darkDialogRgb = rgba(darkDialogFill).slice(0, 3);
  expect(
    0.2126 * channel(darkDialogRgb[0]) +
      0.7152 * channel(darkDialogRgb[1]) +
      0.0722 * channel(darkDialogRgb[2]),
  ).toBeLessThan(0.2);
  expect(await readStorefrontAppearance()).toEqual(storefrontColors);
  // Storefront pack CSS must never restyle the editor popover chrome: the
  // apply row keeps its own background, a horizontal button and stays on screen.
  const popover = await surface.evaluate((node) => {
    const doc = (node as HTMLIFrameElement).contentDocument;
    const foot = doc?.querySelector<HTMLElement>(".gs-canvas-edit-foot");
    const apply = doc?.querySelector<HTMLElement>(".gs-canvas-edit-apply");
    if (!foot || !apply) throw Error("Editor popover chrome missing");
    const box = apply.getBoundingClientRect();
    return {
      footBackground: getComputedStyle(foot).backgroundColor,
      footDisplay: getComputedStyle(foot).display,
      applyWidth: Math.round(box.width),
      applyHeight: Math.round(box.height),
      applyBottom: Math.round(box.bottom),
      frameHeight: doc?.defaultView?.innerHeight ?? 0,
      whiteSpace: getComputedStyle(apply).whiteSpace,
    };
  });
  expect(popover.footBackground).toBe("rgba(0, 0, 0, 0)");
  expect(popover.footDisplay).toBe("flex");
  expect(popover.applyWidth).toBeGreaterThan(90);
  expect(popover.applyHeight).toBeLessThan(60);
  expect(popover.applyBottom).toBeLessThanOrEqual(popover.frameHeight);
  expect(popover.whiteSpace).toBe("nowrap");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(headline).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await field.fill("Find the right espresso machine for your counter");
  await dialog.getByRole("button", { name: "应用到草稿" }).click();
  await expect(headline).toHaveText(
    "Find the right espresso machine for your counter",
  );
  // Save affordance uses the workspace accent token (any scheme), never the
  // transparent chrome background.
  const saveFill = await page
    .locator(".decision-save")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(saveFill).not.toBe("rgba(0, 0, 0, 0)");
  await expect(headline).toBeFocused();
  expect(
    await surface.evaluate(
      (node, prior) => (node as HTMLIFrameElement).contentDocument === prior,
      documentHandle,
    ),
  ).toBe(true);
  await expect(pitch).toHaveText(priorPitch ?? "");
  expect(
    await beforeSection?.evaluate(
      (el) => el === el.ownerDocument.querySelector(".hero"),
    ),
  ).toBe(true);
  const unsaved = (
    await (await page.request.get(`/api/v1/pages/${homePage.id}`)).json()
  ).data;
  expect(unsaved.revision).toBe(homePage.revision);
  expect(unsaved.presentation.headline).toBe(homePage.presentation.headline);
  const checked = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/canvas-checkup"),
  );
  await page.getByRole("button", { name: "买家体检" }).click();
  expect((await checked).status()).toBe(200);
  const panel = page.getByRole("region", { name: "买家体检结果" });
  await expect(panel).toContainText(/\d+\/100/);
  await expect(panel).toContainText("未保存草稿的结构检查");
  await page.getByRole("button", { name: "关闭体检" }).click();

  await pitch.click();
  const cardDialog = canvas.getByRole("dialog", { name: "产品卡卖点" });
  await cardDialog
    .getByLabel("新文案")
    .fill(
      "Compare the counter depth and power supply before specifying your next café.",
    );
  await cardDialog.getByRole("button", { name: "应用到草稿" }).click();
  await expect(pitch).toContainText("Compare the counter depth");
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(pitch).toHaveText(priorPitch ?? "");
  await pitch.click();
  await cardDialog
    .getByLabel("新文案")
    .fill(
      "Compare the counter depth and power supply before specifying your next café.",
    );
  await cardDialog.getByRole("button", { name: "应用到草稿" }).click();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.endsWith(`/pages/${homePage.id}`),
  );
  await page.getByRole("button", { name: "保存草稿" }).click();
  const savedReply = await saved;
  expect(savedReply.status()).toBe(200);
  const persisted = (await savedReply.json()).data;
  expect(persisted.revision).toBe(homePage.revision + 1);
  await expect(page.getByText("草稿已保存")).toBeVisible();
  expect(
    await surface.evaluate(
      (node, prior) => (node as HTMLIFrameElement).contentDocument === prior,
      documentHandle,
    ),
  ).toBe(true);

  // The canvas review request reuses the standard worker queue, which requires
  // an idempotency key; a bare POST would fail with IDEMPOTENCY_REQUIRED.
  const queued = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/agent-runs"),
  );
  await page.getByRole("button", { name: "买家体检" }).click();
  const savedPanel = page.getByRole("region", { name: "买家体检结果" });
  await expect(savedPanel).toContainText(/\d+\/100/);
  await savedPanel.getByLabel(/同意发起当前页审查/).check();
  await savedPanel.getByRole("button", { name: "发起截图审查" }).click();
  const queuedReply = await queued;
  expect(queuedReply.status()).toBe(202);
  await expect(
    savedPanel.getByRole("button", { name: /审查中…|发起截图审查/ }),
  ).toBeVisible();

  const switcher = page.getByLabel("页面切换");
  await switcher.selectOption(productPage.id);
  await expect(headline).toHaveText(productPage.presentation.headline);
  await expect(page).toHaveURL(new RegExp(`page=${productPage.id}$`));
  await switcher.selectOption(homePage.id);
  await expect(pitch).toContainText("Compare the counter depth");
  await expect(headline).toHaveText(persisted.presentation.headline);

  // A second operator using the same authenticated fixture advances the server revision.
  const csrf = (await page.context().cookies()).find(
    (cookie) => cookie.name === "gs_csrf",
  )?.value;
  expect(Boolean(csrf)).toBe(true);
  const { title, metaDescription, presentation, refs, blocks } = persisted;
  const serverEdit = "A newer headline from another tab";
  const concurrent = await page.request.patch(`/api/v1/pages/${homePage.id}`, {
    headers: { Origin: baseURL ?? "", "X-CSRF-Token": csrf ?? "" },
    data: {
      revision: persisted.revision,
      data: {
        title,
        metaDescription,
        presentation: { ...presentation, headline: serverEdit },
        refs,
        blocks,
      },
    },
  });
  expect(concurrent.status()).toBe(200);
  const localEdit = "Keep the unsaved headline from this tab";
  await headline.click();
  await field.fill(localEdit);
  await dialog.getByRole("button", { name: "应用到草稿" }).click();
  const rejected = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.endsWith(`/pages/${homePage.id}`),
  );
  await page.getByRole("button", { name: "保存草稿" }).click();
  expect((await rejected).status()).toBe(409);
  await expect(page.getByRole("alert")).toContainText("本地修改仍在");
  await expect(headline).toHaveText(localEdit);
  const current = (
    await (await page.request.get(`/api/v1/pages/${homePage.id}`)).json()
  ).data;
  expect(current.presentation.headline).toBe(serverEdit);

  for (const width of [375, 390, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(surface).toBeVisible();
    expect(
      await page
        .locator(".decision-toolbar")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await surface.evaluate((node) => {
        const root = (node as HTMLIFrameElement).contentDocument
          ?.documentElement;
        return Boolean(root && root.scrollWidth <= root.clientWidth + 1);
      }),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/product-theme-canvas-${width}.png`,
    });
  }
  // A real coarse pointer needs separate rows rather than smaller tap targets.
  // Reuse this isolated synthetic session in memory; never persist credentials.
  const touchContext = await browser.newContext({
    baseURL,
    viewport: { width: 375, height: 800 },
    hasTouch: true,
    storageState: await page.context().storageState(),
  });
  try {
    const touchPage = await touchContext.newPage();
    await gotoWorkspace(touchPage, `${root}?page=${homePage.id}`);
    const touchToolbar = touchPage.locator(".decision-toolbar");
    await expect(touchPage.locator('iframe[title="网站画布"]')).toBeVisible();
    expect(
      await touchPage.evaluate(() => matchMedia("(pointer: coarse)").matches),
    ).toBe(true);
    await expect(touchToolbar).toHaveCSS("height", "96px");
    const controls = await touchToolbar
      .locator("button, select")
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.getBoundingClientRect().width > 0)
          .map((element) => {
            const box = element.getBoundingClientRect();
            return {
              label:
                element.getAttribute("aria-label") ??
                element.getAttribute("class") ??
                element.tagName,
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
              right: box.right,
              bottom: box.bottom,
            };
          }),
      );
    for (const [index, control] of controls.entries()) {
      expect(control.width, control.label).toBeGreaterThanOrEqual(44);
      expect(control.height, control.label).toBeGreaterThanOrEqual(44);
      expect(control.x, control.label).toBeGreaterThanOrEqual(0);
      expect(control.right, control.label).toBeLessThanOrEqual(375);
      for (const peer of controls.slice(index + 1)) {
        const overlapWidth =
          Math.min(control.right, peer.right) - Math.max(control.x, peer.x);
        const overlapHeight =
          Math.min(control.bottom, peer.bottom) - Math.max(control.y, peer.y);
        expect(
          overlapWidth > 1 && overlapHeight > 1,
          `${control.label} overlaps ${peer.label}`,
        ).toBe(false);
      }
    }
    const touchLayout = await touchPage.evaluate(() => {
      const frame = document
        .querySelector('iframe[title="网站画布"]')
        ?.getBoundingClientRect();
      const top = document
        .querySelector(".decision-toolbar")
        ?.getBoundingClientRect();
      const assistant = document
        .querySelector(".decision-capsule-bar")
        ?.getBoundingClientRect();
      if (!frame || !top || !assistant) throw Error("Canvas regions missing");
      return {
        frameTop: frame.top,
        toolbarBottom: top.bottom,
        frameBottom: frame.bottom,
        assistantTop: assistant.top,
      };
    });
    expect(touchLayout.frameTop).toBeGreaterThanOrEqual(
      touchLayout.toolbarBottom,
    );
    expect(touchLayout.frameBottom).toBeLessThanOrEqual(
      touchLayout.assistantTop,
    );
    await touchPage.screenshot({
      path: "test-results/charcoal-canvas-touch-375.png",
    });
  } finally {
    await touchContext.close();
  }
  await documentHandle.dispose();
});
