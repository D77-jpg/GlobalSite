import { test, expect } from "@playwright/test";
import { gotoWorkspace, login } from "./helpers/site-login";
import { randomUUID } from "node:crypto";

test("S64 version review without a session, page feedback, consent and revocation", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(200000);
  await login(page, request);
  const origin = process.env.E2E_BASE_URL ?? "http://localhost:5080";
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )!.value;
  async function call(method: string, path: string, data?: unknown) {
    const response = await page.request.fetch("/api/v1" + path, {
      method,
      headers: {
        Origin: origin,
        "X-CSRF-Token": csrf,
        "Idempotency-Key": randomUUID(),
      },
      data,
    });
    expect(response.ok(), path + " " + response.status()).toBeTruthy();
    return (await response.json()).data;
  }
  let site = await call("POST", "/sites", {
    name: "Atlas Works",
    templateId: "machinery",
    targetMarkets: ["UK"],
    language: "en",
    brandColor: "#16634a",
    logoId: null,
    productIds: [],
  });
  const nodes = ["home", "about"].map((key, i) => ({
    key,
    type: key,
    path: i ? "/about" : "/",
    title: i ? "About Atlas Works" : "Industrial sourcing",
    parentKey: i ? "home" : null,
    productId: null,
    keywords: [],
    intent: "source",
  }));
  const base = "/sites/" + site.id;
  site = await call("PUT", base + "/plan", {
    revision: site.planRevision,
    nodes,
    keywords: [],
    clusters: [],
  });
  await call("POST", base + "/plan/confirm", { revision: site.planRevision });
  const ids = [];
  for (const node of nodes) {
    let p = await call("POST", base + "/pages", { nodeKey: node.key });
    ids.push(p.id);
    p = await call("PATCH", "/pages/" + p.id, {
      revision: p.revision,
      data: {
        title: node.title,
        metaDescription:
          "Explore project options and get help preparing your purchasing brief.",
        refs: [],
        blocks: [
          {
            key: "overview",
            type: "text",
            heading: "Purchasing support",
            body: "Share your project requirements and intended market with our team. Ask about available product options and specify the information you need before making a purchase. Our team can review your application and discuss the materials, design and packaging details that matter to your project. Review product details with your team before ordering. Include a drawing or sample description so that your purchasing team can compare each available option.",
            table: null,
            faq: [],
            assetId: null,
            alt: "",
            refs: [],
          },
        ],
      },
    });
    await call("POST", "/pages/" + p.id + "/approve", { revision: p.revision });
  }
  await call("PUT", base + "/publishing-settings", {
    revision: 0,
    canonicalBaseUrl: "https://atlas.example.invalid",
    accountId: null,
    projectName: null,
    productionBranch: "main",
    domain: null,
  });
  expect((await call("GET", base + "/preflight")).issues).toEqual([]);
  const version = await call("POST", base + "/builds", {});
  await expect
    .poll(
      async () => (await call("GET", "/site-versions/" + version.id)).status,
      { timeout: 90000 },
    )
    .toBe("ready");
  await gotoWorkspace(page, base + "/cockpit");
  await page.locator(".sp-publish-btn").click();
  await page.getByRole("tab", { name: /已生成版本/ }).click();
  await page.getByRole("button", { name: "分享预览" }).click();
  const create = page.getByRole("button", { name: "生成链接" });
  await expect(create).toBeEnabled();
  const sizes = [
    [375, 812],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(create).toBeInViewport();
    expect(
      await create.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath("share-" + width + ".png") });
  }
  await create.click();
  const url = await page.getByLabel("分享链接").inputValue();
  const guest = await browser.newContext({ locale: "en-US" });
  try {
    const viewer = await guest.newPage();
    let outside = false;
    viewer.on("request", (r) => {
      if (r.url().startsWith("http") && !r.url().startsWith(origin + "/review"))
        outside = true;
    });
    const response = await viewer.goto(url);
    expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    const frame = viewer.frameLocator("iframe");
    await expect(frame.locator("h1")).toHaveText(nodes[0].title);
    await expect(frame.locator("form,script,[data-preview-token]")).toHaveCount(
      0,
    );
    expect(
      await frame
        .locator("body")
        .evaluate((el) => getComputedStyle(el).marginTop),
    ).toBe("0px");
    expect(
      await frame
        .locator("html")
        .evaluate((el) =>
          getComputedStyle(el).getPropertyValue("--brand").trim(),
        ),
    ).toBe("#16634a");
    await viewer.locator("#page").selectOption("1");
    await expect(frame.locator("h1")).toHaveText(nodes[1].title);
    await viewer.locator("#toggle").click();
    const note = "Shorten the introduction and emphasize purchasing support.";
    await viewer.locator("textarea").fill(note);
    await viewer.locator("#page").selectOption("0");
    await expect(frame.locator("h1")).toHaveText(nodes[0].title);
    await viewer.locator("#toggle").click();
    await expect(viewer.locator("textarea")).toHaveValue("");
    await viewer.locator("#page").selectOption("1");
    await expect(frame.locator("h1")).toHaveText(nodes[1].title);
    await viewer.locator("#toggle").click();
    await expect(viewer.locator("textarea")).toHaveValue(note);
    for (const [width, height] of sizes) {
      await viewer.setViewportSize({ width, height });
      await expect(viewer.locator("#send")).toBeInViewport();
      await expect(viewer.locator("iframe")).toBeInViewport();
      expect(
        await viewer.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await viewer.screenshot({
        path: info.outputPath("review-" + width + ".png"),
      });
    }
    await viewer.locator("#send").click();
    await expect(viewer.locator("#message")).toHaveText(/Feedback sent/);
    expect(outside).toBe(false);
    expect(await guest.cookies()).toHaveLength(0);
    await page.getByRole("button", { name: "撤销", exact: true }).click();
    await expect(page.getByText("链接已撤销。")).toBeVisible();
    // The already open review must close on revalidation, even before a reload.
    await viewer.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(viewer.locator("#state")).toHaveText(/unavailable/);
    await expect(viewer.locator("iframe")).toBeHidden();
    await viewer.reload();
    await expect(viewer.locator("#state")).toHaveText(/unavailable/);
    await expect(viewer.locator("iframe")).toBeHidden();
    await gotoWorkspace(page, base + "/cockpit");
    await page.getByRole("button", { name: "评审意见" }).click();
    await expect(page.locator(".sn-feedback-list")).toContainText(note);
    await page.screenshot({ path: info.outputPath("cockpit.png") });
    await page.locator(".sp-consent-inline input").check();
    await page.getByRole("button", { name: "转为精修指令" }).click();
    await expect(page.locator(".sp-composer-input")).toHaveValue(note);
    await expect(page.locator(".sp-consent-inline input")).not.toBeChecked();
    expect(new URL(page.url()).searchParams.get("page")).toBe(ids[1]);
    expect((await call("GET", "/pages/" + ids[1])).status).toBe("approved");
    await page.locator(".sp-hud .theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "评审意见" }).click();
    await expect(page.locator(".sn-feedback-list")).toContainText(note);
    await expect(
      page.getByRole("button", { name: "转为精修指令" }),
    ).toBeInViewport();
    await page.screenshot({ path: info.outputPath("cockpit-light.png") });
  } finally {
    await guest.close();
  }
});
