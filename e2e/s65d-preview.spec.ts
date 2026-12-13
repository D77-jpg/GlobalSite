import { expect, test } from "@playwright/test";
import { createServer } from "vite";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderStaticPage } from "../server/src/services/static-template.service";
import { furnished } from "../server/tests/s65d-fixture";

// Exercise the editor's real URL imports and iframe policy, without a login,
// an application port, a production database or any outgoing requests.
test("S65-D trusted private preview keeps all panels visible in the script-free editor iframe", async ({
  page,
}) => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { trustedPreview } = await vite.ssrLoadModule(
      "/web/src/trusted-preview.ts",
    );
    const s = furnished();
    const html = renderStaticPage(s, s.pages[2], {
      canvas: true,
      preview: true,
    });
    const source = trustedPreview(html, { hideScrollbar: true });
    expect(source).toContain("editorial-v2.css");
    expect(source).not.toMatch(
      /<script\b|<style\b|\sstyle=|storefront-interact\.js/,
    );
    const rejected: string[] = [];
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === "https://editor.invalid") {
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><iframe title="Preview" sandbox="allow-same-origin" frameborder="0"></iframe>',
          });
        if (
          /^\/(?:server\/builder\/[\w-]+|web\/src\/ui\/preview-mobile)\.css$/.test(
            url.pathname,
          )
        )
          return route.fulfill({
            contentType: "text/css",
            body: await readFile(path.resolve(url.pathname.slice(1))),
          });
        if (url.pathname.endsWith(".webp"))
          return route.fulfill({
            contentType: "image/webp",
            body: await readFile("server/demo/verona-media/arc-one-front.webp"),
          });
        if (url.pathname.endsWith(".woff2"))
          return route.fulfill({
            contentType: "font/woff2",
            body: await readFile("server/builder/fonts/inter-500.woff2"),
          });
      }
      rejected.push(url.pathname);
      return route.abort();
    });
    await page.goto("https://editor.invalid/");
    await page
      .locator("iframe")
      .evaluate((frame: HTMLIFrameElement, src: string) => {
        frame.height = "900";
        frame.srcdoc = src;
      }, source);
    const preview = page.frameLocator("iframe");
    await expect(preview.locator(".sf-panel:visible")).toHaveCount(4);
    await expect(
      preview.locator(".sf-view:visible,.sf-zoom:visible,.pdp-thumbs:visible"),
    ).toHaveCount(0);
    await expect(preview.locator("[data-canvas-field=headline]")).toHaveText(
      "Forma One",
    );
    await expect(preview.locator(".sf-gallery")).toBeVisible();
    await expect(preview.locator(".sf-decision .cta")).toBeVisible();
    for (const width of [375, 390, 768, 1440]) {
      await page
        .locator("iframe")
        .evaluate(
          (frame: HTMLIFrameElement, width: number) =>
            (frame.width = String(width)),
          width,
        );
      await expect
        .poll(() =>
          preview
            .locator("body")
            .evaluate((el) => el.ownerDocument.documentElement.scrollWidth),
        )
        .toBe(width);
      const columns = await preview
        .locator(".sf-product")
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
        );
      expect(columns).toBe(width >= 1000 ? 2 : 1);
    }
    expect(rejected).toEqual([]);
  } finally {
    await vite.close();
  }
});
