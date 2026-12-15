// Trusted isolated artifact reviewer. Browser requests are fulfilled only from this immutable bundle.
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
const root = path.resolve(process.argv[2]);
const input = JSON.parse(
  await fs.readFile(path.join(root, "input.json"), "utf8"),
);
const contentType = (n) =>
  n.endsWith(".html")
    ? "text/html"
    : n.endsWith(".css")
      ? "text/css"
      : n.endsWith(".webp")
        ? "image/webp"
        : n.endsWith(".woff2")
          ? "font/woff2"
          : n.endsWith(".ttf")
            ? "font/ttf"
            : "application/octet-stream";
const browser = await chromium.launch({
  headless: true,
  args: [
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--disable-background-networking",
    "--disable-component-update",
  ],
});
try {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://review.invalid" || url.search) {
      await route.abort();
      return;
    }
    let file = decodeURIComponent(url.pathname).replace(/^\//, "");
    if (!path.extname(file))
      file = (file ? file.replace(/\/$/, "") + "/" : "") + "index.html";
    if (!input.files.includes(file)) {
      await route.abort();
      return;
    }
    const target = path.resolve(root, "files", file);
    if (!target.startsWith(path.join(root, "files") + path.sep)) {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: contentType(file),
      body: await fs.readFile(target),
    });
  });
  const metrics = [];
  const guardrails = [];
  for (const width of [375, 768, 1440, 390]) {
    const page = await context.newPage();
    await page.setViewportSize({
      width,
      height: width === 1440 ? 900 : width === 390 ? 844 : 1000,
    });
    await page.goto("https://review.invalid" + input.pagePath, {
      waitUntil: "load",
      timeout: 15000,
    });
    await page.evaluate(() => document.fonts.ready);
    const m = await page.evaluate(() => {
      const main = document.querySelector("main"),
        text = main?.innerText ?? "";
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        height: document.documentElement.scrollHeight,
        words: text.split(/\s+/).filter(Boolean).length,
        headings: [...document.querySelectorAll("h1,h2")].map(
          (n) => n.textContent,
        ),
        brokenImages: [...document.images].filter(
          (n) => !n.complete || !n.naturalWidth,
        ).length,
        // S35 acceptance fix: rendered image count and labelled AI illustrations.
        images: document.images.length,
        conceptImages: document.querySelectorAll(".concept-note").length +
          document.querySelectorAll(".gs-concept-caption").length,
        // S36 review fix: the header repeats its links in the collapsed mobile
        // menu. Read links only from navigation containers rendered at this
        // width (not display:none, not inside a closed menu, hidden, inert or
        // aria-hidden), once per href and label. When no container is shown
        // (closed mobile menu) the unique set of all header links is used.
        navigation: (() => {
          const navs = [...document.querySelectorAll("header nav,.main-nav")];
          const shown = navs.filter(
            (n) =>
              n.getClientRects().length > 0 &&
              !n.closest("[hidden],[inert],[aria-hidden='true']"),
          );
          const seen = new Set();
          return (shown.length ? shown : navs)
            .flatMap((n) => [...n.querySelectorAll("a")])
            .map((n) => ({
              label: n.textContent.trim(),
              href: n.getAttribute("href"),
            }))
            .filter((l) => {
              const key = l.href + "\u0000" + l.label;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });
        })(),
        sections: [...document.querySelectorAll("main>section")].map((n) => {
          const box = n.getBoundingClientRect();
          return {
            id: n.getAttribute("data-section-id") || n.id,
            height: Math.round(box.height),
            words: (n.innerText ?? "").split(/\s+/).filter(Boolean).length,
            images: n.querySelectorAll("img").length,
            broken: [...n.querySelectorAll("img")].filter(
              (img) => !img.complete || !img.naturalWidth,
            ).length,
            concepts: n.querySelectorAll(".concept-note, .gs-concept-caption")
              .length,
            frame: [...n.classList].find((c) => c.startsWith("frame-")) ?? null,
            media: [...n.querySelectorAll("img")].map((img) => {
              const r = img.getBoundingClientRect(),
                css = getComputedStyle(img);
              return {
                naturalRatio: img.naturalWidth / Math.max(1, img.naturalHeight),
                displayRatio: r.width / Math.max(1, r.height),
                fit: css.objectFit,
              };
            }),
          };
        }),
        repeatedHeadings: [...document.querySelectorAll("main h2")]
          .map((n) => n.textContent.trim().toLowerCase())
          .filter((v, i, a) => a.indexOf(v) !== i),
        discoverySections: document.querySelectorAll(
          "main>.catalog-section,main>.block-category-grid,main>.block-product-grid",
        ).length,
        blankSections: [...document.querySelectorAll("main>section")].filter(
          (n) =>
            (n.innerText ?? "").trim().length < 20 && !n.querySelector("img"),
        ).length,
      };
    });
    if (m.height > 14000) throw Error("REVIEW_TOO_TALL");
    if (width === 1440 || width === 390) {
      guardrails.push(
        await page.evaluate(() => {
          const hero =
            document.querySelector("main .hero") ??
            document.querySelector('main [data-section-id="hero"]') ??
            document.querySelector("main > section:first-of-type");
          const cta = (
            hero?.querySelector(".cta") ??
            hero?.querySelector("a[href], button")
          )?.getBoundingClientRect();
          const quote = document.querySelector(".quote-bar");
          const all = (selector) => [...document.querySelectorAll(selector)];
          return {
            label: innerWidth === 390 ? "mobile" : "desktop",
            width: innerWidth,
            height: innerHeight,
            brokenImages: [...document.images].filter(
              (img) => !img.complete || !img.naturalWidth,
            ).length,
            horizontalOverflowPx: Math.max(
              0,
              document.documentElement.scrollWidth - innerWidth,
            ),
            heroHeightPx: hero?.clientHeight ?? 0,
            heroImgHeightPx: hero?.querySelector("img")?.clientHeight ?? 0,
            ctaVisibleAboveFold:
              !!cta && cta.height > 0 && cta.bottom <= innerHeight,
            trustBarHasEllipsis: all(
              ".trust-bar *, .flagship-trust-bar *",
            ).some(
              (el) =>
                getComputedStyle(el).textOverflow === "ellipsis" &&
                el.scrollWidth > el.clientWidth,
            ),
            emptyQuoteBarVisible:
              !!quote?.clientHeight && !quote.innerText.trim(),
            previewInvalidInFooter: !!document
              .querySelector("footer")
              ?.innerText.includes("preview.invalid"),
            maxSectionPaddingPx: Math.max(
              0,
              ...all("main > section").flatMap((el) => {
                const css = getComputedStyle(el);
                return [
                  parseFloat(css.paddingTop),
                  parseFloat(css.paddingBottom),
                ];
              }),
            ),
            navLinkWrapped: all(".desktop-nav a, header nav a").some(
              (el) =>
                el.clientHeight >
                parseFloat(getComputedStyle(el).lineHeight) * 1.8,
            ),
          };
        }),
      );
      if (width === 1440)
        await page.screenshot({
          path: path.join(root, "fold.jpg"),
          type: "jpeg",
          quality: 82,
        });
    }
    await page.screenshot({
      path: path.join(root, String(width) + ".jpg"),
      type: "jpeg",
      quality: 72,
      // A horizontally overflowing element must not widen the image past
      // the requested viewport or hide the defect from the visual reviewer.
      fullPage: true,
      clip: { x: 0, y: 0, width, height: m.height },
    });
    if (width !== 390) metrics.push({ width, ...m });
    await page.close();
  }
  await fs.writeFile(
    path.join(root, "guardrails.json"),
    JSON.stringify(guardrails),
  );
  await fs.writeFile(path.join(root, "report.json"), JSON.stringify(metrics));
  await context.close();
} finally {
  await browser.close();
}
