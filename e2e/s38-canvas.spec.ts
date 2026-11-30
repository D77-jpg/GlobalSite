import { expect, test } from "@playwright/test";
import { seedS38Canvas } from "./helpers/s38-fixture";
import { gotoWorkspace } from "./helpers/site-login";

const enabled = process.env.S38_E2E_ISOLATED === "1";

test("S38 canvas: same document local editing, revision save, conflict and real page switching", async ({
  page,
  request,
  baseURL,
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
  await expect(toolbar).toHaveCSS("background-color", "rgb(8, 20, 37)");
  await page.screenshot({ path: "test-results/product-theme-canvas-1440.png" });
  const storefrontColors = await canvas.locator("body").evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    color: getComputedStyle(element).color,
    classes: element.className,
  }));
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await expect(toolbar).toHaveCSS("background-color", "rgb(237, 243, 255)");
  expect(
    await canvas.locator("body").evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      classes: element.className,
    })),
  ).toEqual(storefrontColors);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect(toolbar).toHaveCSS("background-color", "rgb(8, 20, 37)");
  await expect(surface).toHaveAttribute("sandbox", "allow-same-origin");
  await expect(
    page.locator(".decision-toolbar + .decision-stage"),
  ).toBeVisible();
  expect(
    await toolbar.evaluate((el) => el.getBoundingClientRect().height),
  ).toBe(48);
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
  await expect(page.locator(".decision-drawer[open]")).toHaveCSS(
    "background-color",
    "rgb(8, 20, 37)",
  );
  await expect(
    page.getByRole("navigation", { name: "工作区导航" }).getByRole("button"),
  ).toHaveCount(4);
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
  await expect(dialog).toHaveCSS("background-color", "rgb(13, 28, 48)");
  await expect(dialog.getByRole("button", { name: "应用到草稿" })).toHaveCSS(
    "background-color",
    "rgb(21, 84, 255)",
  );
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await expect(canvas.locator("html")).toHaveAttribute(
    "data-canvas-chrome-theme",
    "light",
  );
  await expect(dialog).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(dialog).toHaveCSS("color", "rgb(17, 24, 39)");
  await page.screenshot({
    path: "test-results/product-theme-canvas-popover-light.png",
  });
  expect(
    await canvas.locator("body").evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
      classes: element.className,
    })),
  ).toEqual(storefrontColors);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect(canvas.locator("html")).toHaveAttribute(
    "data-canvas-chrome-theme",
    "dark",
  );
  await expect(dialog).toHaveCSS("background-color", "rgb(13, 28, 48)");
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
  await expect(page.locator(".decision-save")).toHaveCSS(
    "background-color",
    "rgb(21, 84, 255)",
  );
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
  await documentHandle.dispose();
});
