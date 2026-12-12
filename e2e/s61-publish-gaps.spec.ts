import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { gotoWorkspace, login } from "./helpers/site-login";

const origin = "http://127.0.0.1:5188";
async function call(page: Page, method: string, path: string, data?: unknown) {
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )!.value;
  const r = await page.request.fetch("/api/v1" + path, {
    method,
    headers: {
      Origin: origin,
      "X-CSRF-Token": csrf,
      "Idempotency-Key": randomUUID(),
    },
    data,
  });
  expect(r.ok(), method + " " + path + " " + r.status()).toBeTruthy();
  return (await r.json()).data;
}

async function openPublish(page: Page, site: string) {
  await gotoWorkspace(page, site + "/spatial");
  await page.locator(".sp-publish-btn").click();
  await expect(page.locator(".sn-gap-card")).toBeVisible();
}

// Resolve translucent foregrounds against each actual ancestor surface.
async function checkGapContrast(page: Page) {
  const minimum = await page.locator(".sn-gap-card").evaluate((card) => {
    const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const blend = (top: number[], base: number[]) =>
      base.map((v, i) => (top[i] - v) * (top[3] ?? 1) + v);
    const luminance = (color: number[]) =>
      color.reduce((total, n, i) => {
        const c = n / 255;
        return (
          total +
          [0.2126, 0.7152, 0.0722][i] *
            (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    function surface(node: Element): number[] {
      const color = rgb(getComputedStyle(node).backgroundColor);
      if (node === card) return color.slice(0, 3);
      return blend(color, surface(node.parentElement!));
    }
    let worst = { ratio: Infinity, target: "", color: "", surface: "" };
    for (const node of card.querySelectorAll(
      "strong,span,em,b,label,input,select,textarea,button,p",
    )) {
      if (
        !node.getClientRects().length ||
        node.matches(".sn-gap-close, .sn-gap-chip")
      )
        continue;
      const bg = surface(node);
      const colors = [getComputedStyle(node).color];
      if (node.matches("textarea"))
        colors.push(getComputedStyle(node, "::placeholder").color);
      for (const color of colors) {
        const fg = luminance(blend(rgb(color), bg));
        const back = luminance(bg);
        const ratio = (Math.max(fg, back) + 0.05) / (Math.min(fg, back) + 0.05);
        if (ratio < worst.ratio) worst = {ratio, target: node.tagName + "." + node.className, color, surface: bg.join(",")};
      }
    }
    return worst;
  });
  expect(Number.isFinite(minimum.ratio)).toBe(true);
  expect(minimum.ratio, JSON.stringify(minimum)).toBeGreaterThanOrEqual(4.5);
  return minimum.ratio;
}

test("S61 publish inline facts, coverage, real roles and two themes", async ({
  page,
  browser,
  request,
}) => {
  test.skip(process.env.E2E_BASE_URL !== origin, "Requires isolated 5188");
  test.setTimeout(180000);
  page.setDefaultTimeout(12000);
  await login(page, request, "Lumen Works");
  const items = [];
  for (const [name, sku] of [
    ["Arc One", "AR-100"],
    ["Arc Duo", "AR-200"],
    ["Arc Pro", "AR-300"],
  ]) {
    items.push(
      await call(page, "POST", "/products", { name, sku, status: "active" }),
    );
  }
  const site = await call(page, "POST", "/sites", {
    name: "Lumen Works",
    templateId: "machinery",
    targetMarkets: ["UK"],
    language: "en",
    brandColor: "#315c4b",
    logoId: null,
    productIds: items.map((p) => p.id),
  });
  const path = "/sites/" + site.id;
  await openPublish(page, path);
  const card = page.locator(".sn-gap-card");
  const editor = card.locator(".sn-gap-editor");
  const chip = (label: string) =>
    card.locator(".sn-gap-chip").filter({ hasText: label });
  const value = editor.locator("input");
  const quote = editor.locator("textarea");
  const url = page.locator(".sn-deploy-box input").first();
  await url.fill("https://unsaved.example.invalid");
  await expect(chip("起订量")).toContainText("×3");
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/v1/facts"))
      posts.push(new URL(r.url()).pathname);
  });
  await chip("产品图片").click();
  await editor.locator("select").selectOption(items[1].id);
  await expect(editor.locator("a")).toHaveAttribute(
    "href",
    "/products/" + items[1].id + "#product-images",
  );
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await page.locator(".sn-deploy-box").boundingBox();
  await page.screenshot({
    path: test.info().outputPath("s61-overview.png"),
    caret: "initial",
  });
  await chip("起订量").click();
  await editor.locator("select").selectOption(items[1].id);
  await expect(editor.locator("button[value=confirm]")).toBeDisabled();
  await checkGapContrast(page);
  await value.fill("50 台");
  await quote.fill("产品报价单第 2 页，标准款每批最少订购 50 台。");
  await editor.locator("select").selectOption(items[2].id);
  await expect(value).toHaveValue("");
  await expect(quote).toHaveValue("");
  await editor.locator("select").selectOption(items[1].id);
  await value.fill("50 台");
  await quote.fill("产品报价单第 2 页，标准款每批最少订购 50 台。");
  const after = await page.locator(".sn-deploy-box").boundingBox();
  expect(after!.x).toEqual(before!.x);
  expect(after!.width).toEqual(before!.width);
  expect(after!.height).toEqual(before!.height);

  for (const theme of ["dark", "light"]) {
    if (theme === "light") {
      await page.getByRole("button", { name: "关闭发布窗口" }).click();
      await page.locator(".sp-hud .theme-toggle").click();
      await page.locator(".sp-publish-btn").click();
      await chip("起订量").click();
      await editor.locator("select").selectOption(items[1].id);
      await expect(editor.locator("button[value=confirm]")).toBeDisabled();
      await checkGapContrast(page);
      await value.fill("50 台");
      await quote.fill("产品报价单第 2 页，标准款每批最少订购 50 台。");
      await url.fill("https://unsaved.example.invalid");
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const [width, height] of [
      [375, 812],
      [390, 844],
      [768, 1024],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await value.focus();
      await card.evaluate((el) =>
        el.scrollIntoView({ block: "start", behavior: "instant" }),
      );
      await expect(editor).toBeInViewport({ ratio: 1 });
      await expect(editor.locator("button[value=confirm]")).toBeInViewport({
        ratio: 1,
      });
      expect(
        await card
          .locator("input,select,textarea,button,form")
          .evaluateAll((nodes) =>
            nodes.every(
              (el) =>
                el.scrollWidth <= el.clientWidth + 1 &&
                el.getBoundingClientRect().right <= innerWidth,
            ),
          ),
      ).toBe(true);
      expect(
        await card
          .locator("[style]")
          .evaluateAll((nodes) =>
            nodes.map((el) => [el.tagName, el.getAttribute("style")]),
          ),
      ).toEqual([]);
      const ratio = await checkGapContrast(page);
      console.info(
        "S61",
        theme,
        width,
        "minimum text contrast",
        ratio.toFixed(2),
      );
      await page.screenshot({
        path: test.info().outputPath("s61-" + theme + "-" + width + ".png"),
        animations: "disabled",
        caret: "initial",
      });
    }
  }

  const initial = await call(page, "GET", path + "/buyer-readiness");
  const rechecked = Promise.all(
    ["buyer-readiness", "preflight"].map((endpoint) =>
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/v1" + path + "/" + endpoint &&
          r.status() === 200,
      ),
    ),
  );
  await editor.locator("button[value=confirm]").click();
  await rechecked;
  await expect(chip("起订量")).toContainText("×2");
  await expect(card.locator("progress")).toHaveJSProperty("value", 4);
  await expect(url).toHaveValue("https://unsaved.example.invalid");
  expect(initial.coverage).toEqual(0);
  const saved = (await call(page, "GET", "/facts?subjectId=" + items[1].id))
    .items;
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    type: "product.moq",
    value: "50 台",
    status: "confirmed",
    revision: 2,
    source: {
      kind: "manual",
      quote: "产品报价单第 2 页，标准款每批最少订购 50 台。",
    },
  });
  expect(posts).toEqual([
    "/api/v1/facts",
    "/api/v1/facts/" + saved[0].id + "/confirm",
  ]);
  await chip("起订量").click();
  await expect(editor.locator("option")).toHaveCount(2);
  await expect(
    editor.locator("option[value='" + items[1].id + "']"),
  ).toHaveCount(0);
  await chip("业务联系邮箱").click();
  await expect(editor.locator("select")).toHaveCount(0);
  await expect(editor).toContainText("Lumen Works");
  await value.fill("sales@example.invalid");
  await quote.fill("Company contact sheet");
  await editor.locator("button[value=confirm]").click();
  await expect(chip("业务联系邮箱")).toHaveCount(0);
  await expect(card.locator("progress")).toHaveJSProperty("value", 8);
  await page.screenshot({
    path: test.info().outputPath("s61-confirmed.png"),
    caret: "initial",
  });
  await expect(url).toHaveValue("https://unsaved.example.invalid");

  // The first write succeeds, then confirmation fails. Only retry the same revision.
  await chip("公司地址").click();
  await value.fill("Studio 8");
  await quote.fill("Office directory, building A");
  await page.route(
    "**/facts/*/confirm",
    (r) => r.fulfill({ status: 503, json: { error: { code: "UNAVAILABLE" } } }),
    { times: 1 },
  );
  await editor.locator("button[value=confirm]").click();
  await expect(editor.getByRole("alert")).toContainText("候选已保存");
  await editor.getByRole("button", { name: "确认已保存的候选" }).click();
  await expect(chip("公司地址")).toHaveCount(0);
  expect(posts.filter((p) => p === "/api/v1/facts")).toHaveLength(3);
  expect(posts.at(-1)).toEqual(posts.at(-2));

  // A failed GET must not lose the successful write, reset deployment fields
  // or cause the new candidate to be posted again on reload.
  await chip("交期").click();
  await editor.locator("select").selectOption(items[2].id);
  await value.fill("5 days");
  await quote.fill("Dispatch policy");
  await page.route(
    "**/buyer-readiness",
    (r) => r.fulfill({ status: 503, json: { error: { code: "UNAVAILABLE" } } }),
    { times: 1 },
  );
  await editor.getByRole("button", { name: "保存为候选" }).click();
  await expect(card.getByRole("alert")).toContainText("检查结果未更新");
  await card.getByRole("button", { name: "重新加载" }).click();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await expect(card.locator("progress")).toHaveJSProperty("value", 13);
  await expect(url).toHaveValue("https://unsaved.example.invalid");
  expect(posts.filter((p) => p === "/api/v1/facts")).toHaveLength(4);

  const member = await browser.newPage({ baseURL: origin });
  try {
    member.setDefaultTimeout(12000);
    await login(member, member.request, "Lumen Editor");
    const me = await call(member, "GET", "/auth/me");
    const invite = await call(page, "POST", "/invitations", {
      email: me.user.email,
      role: "editor",
    });
    const mail = await call(member, "GET", "/dev/mail/" + invite.devReceipt);
    const token = new URL(mail.text).searchParams.get("token");
    const org = await call(member, "POST", "/invitations/accept", { token });
    await call(
      member,
      "POST",
      "/organizations/" + org.organizationId + "/select",
      {},
    );
    await member.evaluate(() =>
      localStorage.setItem("globalsite_locale", "en"),
    );
    await openPublish(member, path);
    const moq = member.locator(".sn-gap-chip", {
      hasText: "Minimum order quantity",
    });
    await moq.click();
    const form = member.locator(".sn-gap-editor");
    await expect(form.locator("button[value=confirm]")).toHaveCount(0);
    await form.locator("select").selectOption(items[0].id);
    await form.locator("input").fill("10 units");
    await form.locator("textarea").fill("Price sheet for Arc One");
    await form.getByRole("button", { name: "Save candidate" }).click();
    await expect(member.locator(".sn-gap-success")).toContainText(
      "administrator must confirm",
    );
    await expect(moq).toContainText("×2");
    await expect(member.locator(".sn-gap-card progress")).toHaveJSProperty(
      "value",
      13,
    );
    const facts = (await call(page, "GET", "/facts?subjectId=" + items[0].id))
      .items;
    expect(facts).toHaveLength(1);
    expect(facts[0].status).toBe("candidate");
    await call(page, "PATCH", "/members/" + invite.id, { role: "viewer" });
    await openPublish(member, path);
    await moq.click();
    await expect(form).toContainText("Ask an editor");
    await expect(
      form.locator("input,textarea,select,button[type=submit]"),
    ).toHaveCount(0);
  } finally {
    await member.close();
  }
});
