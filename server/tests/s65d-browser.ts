// Run separately with Playwright Chromium installed. Serve only the actual
// immutable Astro output over an intercepted local origin, never a live tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { buildStatic } from "../src/services/static-builder.service";
import { furnished } from "./s65d-fixture";
const folder = path.resolve(__dirname, "../../.cache/s65d/screens");
const names: Record<string, string> = {
  photo0: "arc-one-front",
  photo1: "arc-dual-front",
  photo2: "arc-trio-front",
  photo3: "frame-filter-front",
  side: "arc-one-angle",
};
async function assets(id: string, variant?: string) {
  if (id === "pdf" && variant) throw Error("not an image");
  const body =
    id === "pdf"
      ? Buffer.from("%PDF-1.4\n%%EOF")
      : await fs.readFile(
          path.resolve(__dirname, "../demo/verona-media", names[id] + ".webp"),
        );
  return {
    body,
    mime: id === "pdf" ? "application/pdf" : "image/webp",
    asset: { generatedConcept: false } as never,
  };
}
test("S65-D real Astro pages are responsive, operable and readable without JavaScript", async () => {
  await fs.mkdir(folder, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const problems: string[] = [];
  try {
    for (const pack of ["flagship", "precision", "atelier", "monolith"]) {
      const s = furnished(pack);
      const { files } = await buildStatic(s, assets);
      const context = await browser.newContext({ reducedMotion: "reduce" });
      const requests: string[] = [];
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        const key =
          u.pathname.slice(1) + (u.pathname.endsWith("/") ? "index.html" : "");
        const data = files[key];
        if (u.origin !== "https://storefront.invalid" || !data) {
          problems.push(key);
          return route.abort();
        }
        const mime: Record<string, string> = {
          css: "text/css",
          js: "text/javascript",
          html: "text/html",
          webp: "image/webp",
          svg: "image/svg+xml",
          woff2: "font/woff2",
        };
        requests.push(key);
        await route.fulfill({
          body: Buffer.from(data),
          contentType:
            mime[key.split(".").at(-1)!] || "application/octet-stream",
        });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(4500);
      page.on("pageerror", (err) => problems.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") problems.push(msg.text());
      });
      for (const width of [375, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: width < 500 ? 812 : 950 });
        for (const slug of [
          "models",
          "models/1",
          "factory",
          "about",
          "records",
          "oem",
        ]) {
          const label = pack + "-" + slug.replace("/", "-") + "-" + width;
          await page.goto("https://storefront.invalid/" + slug + "/");
          const choice = page.locator('[data-cookie-choice="necessary"]');
          if (await choice.isVisible()) await choice.click();
          await page.evaluate(() => document.fonts.ready);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          );
          if (overflow) problems.push(label + " overflow " + overflow);
          assert.equal(await page.locator("h1:visible").count(), 1, label);
          if (pack === "flagship" || (width === 375 && slug === "models/1"))
            await page.screenshot({ path: path.join(folder, label + ".png") });
          if (slug === "models") {
            assert.equal(
              await page
                .locator(".sf-facets button")
                .filter({ hasText: "Countertop" })
                .count(),
              1,
              label,
            );
            const cards = page.locator(".sf-catalog .product-card:visible");
            const before = requests.filter(
              (k) => k.endsWith(".js") || k.endsWith(".html"),
            ).length;
            await page
              .getByRole("button", { name: "Countertop", exact: true })
              .click();
            assert.equal(await cards.count(), 2, label);
            await page.locator(".sf-tools input").fill("Forma 1");
            assert.equal(await cards.count(), 1, label);
            await page.locator(".sf-tools input").fill("");
            await page.locator(".sf-facets button").first().click();
            await page.locator('[data-view="list"]').click();
            assert.equal(await cards.count(), 4, label);
            const boxes = page.locator("[data-sf-model]");
            for (let i = 0; i < 3; i++) await boxes.nth(i).check();
            assert.ok(await boxes.nth(3).isDisabled(), label);
            await page.locator(".sf-tools [data-sf-open]").click();
            assert.equal(
              await page.locator("dialog[open] thead th").count(),
              4,
              label,
            );
            assert.match(
              await page.locator("dialog[open] tbody").innerText(),
              /640 mm/,
            );
            const scroller = page.locator("dialog[open] .sf-scroll");
            if (width < 500) {
              assert.ok(
                await scroller.evaluate((el) => {
                  el.scrollLeft = el.scrollWidth;
                  const cells = el.querySelectorAll("thead th");
                  const first = cells[0].getBoundingClientRect();
                  const last = cells[cells.length - 1].getBoundingClientRect();
                  const readable =
                    first.right <= last.left + 1 &&
                    last.right <= el.getBoundingClientRect().right + 1;
                  el.scrollLeft = 0;
                  return readable;
                }),
                label + " comparison reaches last model",
              );
            }
            if (pack === "flagship")
              await page.screenshot({
                path: path.join(folder, "compare-" + width + ".png"),
              });
            await page.keyboard.press("Escape");
            await page.locator(".sf-tools [data-sf-open]:focus").waitFor();
            assert.equal(
              requests.filter((k) => k.endsWith(".js") || k.endsWith(".html"))
                .length,
              before,
            );
          }
          if (slug === "models/1") {
            const action = await page
              .locator(".sf-decision .cta")
              .boundingBox();
            if (width < 500)
              assert.ok(
                action && action.y + action.height <= 812,
                label + " mobile inquiry button " + JSON.stringify(action),
              );
            const tabs = page.getByRole("tab");
            assert.equal(await tabs.count(), 4, label);
            assert.equal(await page.getByRole("tabpanel").count(), 1);
            const first = page.locator(".sf-stage figure:visible img");
            const initial = await first.getAttribute("src");
            const n = requests.length;
            await page.locator("[data-pdp-thumb]").nth(1).click();
            assert.notEqual(await first.getAttribute("src"), initial);
            await page.locator(".sf-zoom").click();
            await page.locator(".sf-lightbox[open] img").waitFor();
            await page.keyboard.press("Escape");
            await page.locator(".sf-zoom:focus").waitFor();
            await first.waitFor();
            assert.equal(await first.count(), 1);
            assert.equal(
              requests.length,
              n,
              "Gallery should only move loaded media",
            );
            await tabs.first().focus();
            await page.keyboard.press("ArrowRight");
            assert.equal(
              await tabs.nth(1).getAttribute("aria-selected"),
              "true",
            );
            await page.keyboard.press("End");
            assert.equal(
              await tabs.last().getAttribute("aria-selected"),
              "true",
            );
            await page.keyboard.press("Home");
            assert.equal(
              await tabs.first().getAttribute("aria-selected"),
              "true",
            );
            await page.evaluate(() => window.scrollTo(0, 460));
            await page.locator("body.sf-scrolled").waitFor();
            assert.equal(await page.locator(".sf-enter").count(), 0);
            if (width === 1440) {
              const g = await page.locator(".sf-gallery").boundingBox();
              const d = await page.locator(".sf-decision").boundingBox();
              assert.ok(g && d && g.x + g.width <= d.x + 1, label);
            }
          }
          if (
            pack === "flagship" &&
            ["about", "factory", "records"].includes(slug)
          ) {
            await page
              .locator(
                slug === "factory" ? ".capability-tabs" : ".trust-dossier",
              )
              .scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(folder, label + "-detail.png"),
            });
          }
          if (slug === "factory" || slug === "oem") {
            await page.getByRole("tab", { name: "Assembly" }).click();
            assert.match(
              await page.getByRole("tabpanel").innerText(),
              /agreed drawings/,
            );
          }
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            ),
            0,
            label + " after actions",
          );
        }
        console.log(pack, width, "6 pages checked");
      }
      if (pack === "flagship") {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.goto("https://storefront.invalid/models/1/");
        await page.locator(".sf-tabs").scrollIntoViewIfNeeded();
        await page.locator(".sf-enter").first().waitFor();
        await page.route("**/*.js", (route) =>
          route.fulfill({ body: "", contentType: "text/javascript" }),
        );
        await page.goto("https://storefront.invalid/models/1/");
        assert.equal(await page.locator(".sf-panel:visible").count(), 4);
        assert.equal(await page.locator(".sf-stage figure:visible").count(), 2);
        assert.equal(await page.locator(".sf-zoom:visible").count(), 0);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(problems, []);
});
