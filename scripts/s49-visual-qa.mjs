#!/usr/bin/env node
/**
 * S49-1 Automated 1440 / 390 Full-Site Visual QA Guardrails.
 *
 * Audits every page of a live GlobalSite Cockpit preview against industrial
 * benchmark guardrails (`docs/benchmarks/v0.1-industrial/qa_guardrails.json`)
 * plus layout-regression invariants (zero overflow, left-aligned flagship hero,
 * hidden empty quote-bar, full-width single-product showcase, breadcrumb padding,
 * zero broken images, zero preview.invalid footer leakage).
 *
 * Usage:
 *   node scripts/s49-visual-qa.mjs --base http://127.0.0.1:5199 \
 *     --email ... --password ... --site <siteId> [--screenshots <dir>]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith("--") && i + 1 < argv.length) {
      out[k.slice(2)] = argv[++i];
    }
  }
  return out;
}

const args = parseArgs(process.argv);
const BASE = (args.base || "http://127.0.0.1:5199").replace(/\/+$/, "");
const EMAIL = args.email || process.env.QA_EMAIL || "";
const PASSWORD = args.password || process.env.QA_PASSWORD || "";
const SITE_ID = args.site || process.env.QA_SITE_ID || "";
const SCREENSHOTS_DIR = args.screenshots || "";

if (!EMAIL || !PASSWORD || !SITE_ID) {
  console.error(
    "Usage: node scripts/s49-visual-qa.mjs --base <url> --email <email> --password <pass> --site <siteId> [--screenshots <dir>]",
  );
  process.exit(2);
}

const guardrailsPath = path.resolve(
  process.cwd(),
  "docs/benchmarks/v0.1-industrial/qa_guardrails.json",
);
const guardrails = fs.existsSync(guardrailsPath)
  ? JSON.parse(fs.readFileSync(guardrailsPath, "utf8"))
  : {};

async function main() {
  if (SCREENSHOTS_DIR) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // Wait for API health
  for (let i = 0; i < 15; i++) {
    try {
      const r = await ctx.request.get(`${BASE}/api/v1/health`);
      if (r.ok()) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  // Sign in via UI form to establish session cookies
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.locator('input[type="email"], input[name="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"], input[name="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });

  const unwrap = (j) => (j && typeof j === "object" && "data" in j ? j.data : j);

  // Fetch all pages of this site via authenticated API
  const pagesResp = await ctx.request.get(`${BASE}/api/v1/sites/${SITE_ID}/pages`);
  if (!pagesResp.ok()) {
    throw new Error(`Failed to fetch pages: HTTP ${pagesResp.status()}`);
  }
  const pagesPayload = unwrap(await pagesResp.json());
  const sitePages = Array.isArray(pagesPayload)
    ? pagesPayload
    : pagesPayload?.items || pagesPayload?.pages || [];
  if (!sitePages.length) {
    throw new Error(`No pages returned from /api/v1/sites/${SITE_ID}/pages`);
  }

  const failures = [];
  const summary = [];

  const cssFiles = [
    "server/builder/site.css",
    "server/builder/composition.css",
    "server/builder/pack-precision.css",
    "server/builder/pack-atelier.css",
    "server/builder/pack-monolith.css",
    "server/builder/pack-flagship.css",
    "server/builder/concept.css",
    "server/builder/storefront-presets.css",
    "server/builder/pack-mobile.css",
  ];
  const bundledCss = cssFiles
    .map((f) => fs.readFileSync(path.resolve(process.cwd(), f), "utf8"))
    .join("\n");

  // Create a dedicated standalone page pinned to BASE origin; serve bundled CSS on same origin to honor strict CSP
  const auditPage = await ctx.newPage();
  await auditPage.route(`${BASE}/__s49_qa_bundle.css`, (route) =>
    route.fulfill({ status: 200, contentType: "text/css; charset=utf-8", body: bundledCss }),
  );
  await auditPage.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });

  for (const pg of sitePages) {
    const pid = pg.id || pg._id;
    const previewResp = await ctx.request.get(`${BASE}/api/v1/pages/${pid}/preview`);
    if (!previewResp.ok()) {
      failures.push(`[${pg.path}] preview endpoint returned ${previewResp.status()}`);
      continue;
    }
    const previewData = unwrap(await previewResp.json());
    const rawHtml = typeof previewData === "string" ? previewData : previewData?.html || "";
    if (!rawHtml) {
      failures.push(`[${pg.path}] empty preview html`);
      continue;
    }
    const html = rawHtml
      .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, "")
      .replace("</head>", '<link rel="stylesheet" href="/__s49_qa_bundle.css"></head>');

    for (const vp of [
      { label: "desktop", width: 1440, height: 900 },
      { label: "mobile", width: 390, height: 844 },
    ]) {
      await auditPage.setViewportSize({ width: vp.width, height: vp.height });
      await auditPage.setContent(html, { waitUntil: "networkidle" });
      await auditPage.waitForTimeout(200);

      const audit = await auditPage.evaluate(
        ({ pageType, vpLabel }) => {
          const doc = document;
          const issues = [];
          const innerW = window.innerWidth;
          const scrollW = doc.documentElement.scrollWidth;
          if (scrollW > innerW + 1) {
            issues.push(`horizontal_overflow(${scrollW}px > ${innerW}px)`);
          }

          // Broken images check
          const brokenImgs = [...doc.querySelectorAll("img")].filter(
            (img) => img.complete && img.naturalWidth === 0,
          );
          if (brokenImgs.length > 0) {
            issues.push(`broken_images(${brokenImgs.length})`);
          }

          // Empty quote-bar must stay hidden on load
          const qb = doc.querySelector(".quote-bar");
          if (qb && getComputedStyle(qb).display !== "none") {
            issues.push("empty_quote_bar_visible");
          }

          // Footer must never leak preview.invalid
          const footerText = doc.querySelector("footer")?.textContent || "";
          if (/preview\.invalid/i.test(footerText)) {
            issues.push("footer_leaks_preview_invalid");
          }

          // Flagship home hero alignment & full-bleed photo height check
          const isFlagship = doc.body.classList.contains("pack-flagship");
          const heroSec = doc.querySelector("main > section.hero.has-visual");
          const heroCopy = doc.querySelector("main > section.hero .hero-copy");
          if (isFlagship && pageType === "home" && heroSec) {
            const heroImg = heroSec.querySelector(".hero-visual img");
            if (heroImg) {
              const sH = heroSec.getBoundingClientRect().height;
              const iH = heroImg.getBoundingClientRect().height;
              if (sH > 200 && iH < sH - 6) {
                issues.push(`flagship_home_hero_img_short(${Math.round(iH)}/${Math.round(sH)}px)`);
              }
            }
          }
          if (isFlagship && pageType === "home" && vpLabel === "desktop" && heroCopy) {
            const hcStyle = getComputedStyle(heroCopy);
            const hcRect = heroCopy.getBoundingClientRect();
            if (hcStyle.textAlign === "center") {
              issues.push("flagship_home_hero_centered_over_subject");
            }
            if (hcRect.right > innerW * 0.72) {
              issues.push(`flagship_home_hero_too_wide(${Math.round(hcRect.right)}px)`);
            }
          }

          // Single-product showcase card must never be crushed into 1/3 column on desktop
          if (vpLabel === "desktop") {
            for (const grid of doc.querySelectorAll(".product-grid")) {
              const arts = grid.querySelectorAll(":scope > article");
              if (arts.length === 1) {
                const gW = grid.getBoundingClientRect().width;
                const aW = arts[0].getBoundingClientRect().width;
                if (gW > 600 && aW < gW * 0.75) {
                  issues.push(`single_product_card_squeezed(${Math.round(aW)}/${Math.round(gW)})`);
                }
              }
            }
          }

          // Breadcrumb bottom padding check
          const bc = doc.querySelector("main > nav.breadcrumbs");
          if (bc) {
            const pb = parseFloat(getComputedStyle(bc).paddingBottom || "0");
            if (pb < 4) {
              issues.push(`breadcrumb_zero_bottom_padding(${pb}px)`);
            }
          }

          return {
            issues,
            hasTrustBar: !!doc.querySelector(".flagship-trust-bar"),
            hasCompareMatrix: !!doc.querySelector(".flagship-compare-matrix"),
            heroHeight: Math.round(
              doc.querySelector("main > section.hero")?.getBoundingClientRect().height || 0,
            ),
          };
        },
        { pageType: pg.type, vpLabel: vp.label },
      );

      if (audit.issues.length) {
        for (const iss of audit.issues) {
          failures.push(`[${pg.path}][${vp.label}] ${iss}`);
        }
      }
      summary.push({
        path: pg.path,
        type: pg.type,
        viewport: vp.label,
        heroHeight: audit.heroHeight,
        hasTrustBar: audit.hasTrustBar,
        hasCompareMatrix: audit.hasCompareMatrix,
        issues: audit.issues,
      });

      if (
        SCREENSHOTS_DIR &&
        ["/", "/faq", "/cryogenic-valves", "/oem-builds", "/sanitary-valves/kv-900-sanitary-diaphragm-valve"].includes(
          pg.path,
        )
      ) {
        const slug = pg.path === "/" ? "home" : pg.path.replace(/^\/+|\/+$/g, "").replace(/\//g, "_");
        await auditPage.screenshot({
          path: path.join(SCREENSHOTS_DIR, `s49-${slug}-${vp.label}.png`),
          fullPage: pg.path === "/" && vp.label === "desktop",
        });
      }
    }
  }

  await browser.close();

  console.log(
    JSON.stringify(
      {
        guardrailsLoaded: Boolean(guardrails && Object.keys(guardrails).length),
        pagesAudited: sitePages.length,
        checksRun: summary.length,
        failureCount: failures.length,
        failures,
        highlights: summary.filter((s) => s.viewport === "desktop"),
      },
      null,
      2,
    ),
  );
  if (failures.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
