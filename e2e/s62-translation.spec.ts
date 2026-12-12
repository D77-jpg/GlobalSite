import { expect, test } from "@playwright/test";
import { gotoWorkspace, login } from "./helpers/site-login";

test("S62 locale drafts require consent and share real task progress", async ({
  page,
  request,
  baseURL,
}) => {
  test.skip(
    baseURL !== "http://127.0.0.1:5188",
    "Isolated stack with external AI disabled",
  );
  test.setTimeout(150000);
  await login(page, request, "S62 Studio");
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === "gs_csrf",
  )!.value;
  async function seed(method: "POST" | "PUT", path: string, data: object) {
    const response = await page.request.fetch("/api/v1" + path, {
      method,
      data,
      headers: { Origin: baseURL!, "X-CSRF-Token": csrf },
    });
    expect(response.ok(), path + " " + response.status()).toBe(true);
    return (await response.json()).data;
  }
  const source = await seed("POST", "/sites", {
    name: "Atelier Export",
    templateId: "machinery",
    targetMarkets: ["Germany"],
    language: "en",
    brandColor: "#14242b",
    logoId: null,
    productIds: [],
  });
  const path = "/sites/" + source.id;
  await seed("PUT", path + "/plan", {
    revision: source.planRevision,
    nodes: [
      {
        key: "home",
        type: "home",
        path: "/",
        title: "Atelier Export",
        parentKey: null,
        productId: null,
        keywords: [],
        intent: "source",
      },
    ],
    keywords: [],
    clusters: [],
  });
  await seed("POST", path + "/pages", { nodeKey: "home" });
  await gotoWorkspace(page, "/sites");
  const panel = page.locator(".sn-translate");
  await expect(page.locator(".sn-geo-clone-row select")).toHaveValue("de");
  await expect(panel).toHaveCount(0);
  const clone = page.waitForResponse((r) => r.url().endsWith("/clone-locale"));
  await page.locator(".sn-geo-clone-row button").click();
  const target = (await (await clone).json()).data.site;
  const consent = panel.getByRole("checkbox");
  const start = panel.getByRole("button", {
    name: /翻译分站草稿|Translate drafts/,
  });
  await expect(consent).toBeEnabled();
  await expect(start).toBeDisabled();
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      (t) => localStorage.setItem("globalsite_studio_theme", t),
      theme,
    );
    await gotoWorkspace(page, "/sites");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [375, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width < 400 ? 844 : 900 });
      await expect(consent).toBeEnabled();
      await consent.check();
      await expect(start).toBeEnabled();
      await start.scrollIntoViewIfNeeded();
      await expect(start).toBeInViewport({ ratio: 0.95 });
      await expect(consent).toBeInViewport();
      expect(
        await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      ).toBe(true);
      // Browser checkbox interaction can leave an empty style attribute.
      expect(await panel.locator('[style]:not([style=""])').count()).toBe(0);
      await page.screenshot({
        path: ".cache/s62/" + theme + "-" + width + ".png",
      });
      await consent.uncheck();
      await expect(start).toBeDisabled();
    }
  }
  await consent.check();
  const job = page.waitForResponse((r) =>
    r.url().endsWith("/" + target.id + "/translate-drafts"),
  );
  await start.click();
  const response = await job;
  expect(response.status()).toBe(202);
  expect(response.request().postDataJSON()).toEqual({ consent: true });
  expect(response.request().headers()["idempotency-key"]).toBeTruthy();
  await expect(panel.getByRole("status")).toContainText(/已暂停|Paused/, {
    timeout: 30000,
  });
  await expect(consent).not.toBeChecked();
  await panel.getByRole("button", { name: /查看任务|View tasks/ }).click();
  const row = page
    .locator(".sn-runs-grid .sn-list-card")
    .filter({ hasText: /翻译分站草稿|Translate drafts/ });
  await expect(row).toContainText(/已暂停|Paused/);
  await expect(row).toContainText("0/1");
});
