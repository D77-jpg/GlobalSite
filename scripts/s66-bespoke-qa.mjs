/**
 * S66-E Bespoke Studio QA & Security Red-Team Suite.
 * Run with: node scripts/s66-bespoke-qa.mjs
 *
 * Completely isolated and offline (.cache/s66e/). Never touches live containers or DBs.
 * Builds 3 radically distinct bespoke storefronts through real `bespoke-compiler` + Astro `buildStatic`,
 * renders across 375/390/768/1440 in closed Playwright Chromium, verifies quantified DOM divergence,
 * executes live `data-gs-*` interactions + script-free readability, and runs 14 red-team XSS/CSS/SSRF vectors.
 */
import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const root = fileURLToPath(new URL("../", import.meta.url));
const outDir = path.resolve(root, ".cache/s66e/latest");
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

process.env.NODE_ENV = "test";
process.env.STORAGE_ROOT = path.join(outDir, "scratch");

const require = createRequire(import.meta.url);
const unregister = require("tsx/cjs/api").register();
const { buildStatic } = require("../server/src/services/static-builder.service.ts");
const { compileBespokePage } = require("../server/src/services/bespoke-compiler.service.ts");
const { compileBespokeCss } = require("../server/src/services/creative-compiler.service.ts");
unregister();

async function makePhoto(filePath, bg1, bg2, accent, shapeSvg) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="800" fill="url(#g)"/>
    <circle cx="920" cy="180" r="240" fill="${accent}" opacity="0.16"/>
    ${shapeSvg}
  </svg>`;
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 86 }).toBuffer();
  await writeFile(filePath, buf);
  return { buf, path: filePath };
}

const assetsDir = path.join(outDir, "assets");
await mkdir(assetsDir, { recursive: true });

const photos = {
  nordic1: await makePhoto(
    path.join(assetsDir, "nordic1.webp"),
    "#e9e2d4",
    "#cbbda6",
    "#2f5233",
    '<rect x="190" y="340" width="820" height="140" rx="22" fill="#8f6b47"/><rect x="250" y="480" width="52" height="190" fill="#5e432a"/><rect x="898" y="480" width="52" height="190" fill="#5e432a"/><rect x="210" y="290" width="780" height="44" rx="14" fill="#d9cab3"/>',
  ),
  nordic2: await makePhoto(
    path.join(assetsDir, "nordic2.webp"),
    "#dfe5dc",
    "#b7c4b2",
    "#1f4d36",
    '<circle cx="600" cy="400" r="210" fill="#7c5d3f"/><circle cx="600" cy="400" r="145" fill="#d8cbb8"/>',
  ),
  cnc1: await makePhoto(
    path.join(assetsDir, "cnc1.webp"),
    "#e8eef5",
    "#cbd5e1",
    "#1d4ed8",
    '<rect x="240" y="210" width="720" height="380" rx="18" fill="#1e293b"/><circle cx="460" cy="400" r="110" fill="#64748b"/><circle cx="460" cy="400" r="56" fill="#0f172a"/><rect x="640" y="270" width="240" height="260" rx="8" fill="#334155"/><circle cx="760" cy="400" r="60" fill="#94a3b8"/>',
  ),
  cnc2: await makePhoto(
    path.join(assetsDir, "cnc2.webp"),
    "#f1f5f9",
    "#d8e1ec",
    "#0f172a",
    '<polygon points="600,150 920,330 920,560 600,680 280,560 280,330" fill="#334155"/><circle cx="600" cy="415" r="120" fill="#cbd5e1"/><circle cx="600" cy="415" r="55" fill="#1e293b"/>',
  ),
  acoustic1: await makePhoto(
    path.join(assetsDir, "acoustic1.webp"),
    "#16181d",
    "#090a0d",
    "#d4af6a",
    '<rect x="410" y="130" width="380" height="540" rx="190" fill="#23262e" stroke="#d4af6a" stroke-width="8"/><circle cx="600" cy="310" r="92" fill="#0d0f13" stroke="#d4af6a" stroke-width="4"/><circle cx="600" cy="520" r="54" fill="#17191f" stroke="#9f824e" stroke-width="3"/>',
  ),
  acoustic2: await makePhoto(
    path.join(assetsDir, "acoustic2.webp"),
    "#1e1c18",
    "#0d0c0a",
    "#e2c483",
    '<circle cx="600" cy="400" r="240" fill="#29251e" stroke="#d4af6a" stroke-width="10"/><circle cx="600" cy="400" r="150" fill="#151310"/><circle cx="600" cy="400" r="52" fill="#d4af6a"/>',
  ),
};

const PRIVATE_REF_ID = "669999999999999999999999";

// ---------------------------------------------------------------------------
// 1. Red-Team Security Penetration Suite (14 Attack Vectors)
// ---------------------------------------------------------------------------
function runRedTeamSuite() {
  const baseAssetId = "660000000000000000000001";
  const baseSnap = (html, css = ".x { color: #111; }") => ({
    site: {
      id: "660000000000000000000090",
      name: "RedTeam Co",
      renderMode: "bespoke",
      language: "en",
      styleReferenceAssetIds: [PRIVATE_REF_ID],
      bespokeDesignSystem: {
        version: "bespoke-v1",
        designManifesto: "Security check",
        brandCss: css,
        headerHtml: "<header><a href='/'>{{brand-mark}}</a></header>",
        footerHtml: "<footer><p>RedTeam Co</p></footer>",
      },
    },
    pages: [
      {
        path: "/",
        type: "home",
        title: "Home",
        blocks: [],
        bespokeSource: { version: "bespoke-v1", html, css, sections: [] },
      },
    ],
    products: [],
    facts: [],
    settings: { canonicalBaseUrl: "https://redteam.invalid" },
    assets: {
      [baseAssetId]: { path: "/assets/" + baseAssetId + ".webp", width: 1200, height: 800 },
    },
    createdAt: "2026-12-15T00:00:00Z",
  });

  const htmlVectors = [
    ["script_tag", `<section data-section-id="h"><script>alert(1)</script><h1>X</h1></section>`],
    ["iframe_tag", `<section data-section-id="h"><iframe src="https://evil.invalid"></iframe></section>`],
    ["object_tag", `<section data-section-id="h"><object data="https://evil.invalid"></object></section>`],
    ["inline_style_attr", `<section data-section-id="h"><div style="color:red">X</div></section>`],
    ["onclick_handler", `<section data-section-id="h"><button onclick="alert(1)">Click</button></section>`],
    ["img_onerror", `<section data-section-id="h"><img src="asset://${baseAssetId}" onerror="alert(1)" alt="x" /></section>`],
    ["javascript_href", `<section data-section-id="h"><a href="javascript:alert(1)">Go</a></section>`],
    ["external_img_src", `<section data-section-id="h"><img src="https://evil.invalid/leak.png" alt="x" /></section>`],
    ["unowned_asset_id", `<section data-section-id="h"><img src="asset://66000000000000000000dead" alt="x" /></section>`],
    ["svg_script", `<section data-section-id="h"><svg viewBox="0 0 40 40"><script>alert(1)</script><rect x="2" y="2" width="10" height="10"/></svg></section>`],
    ["svg_foreignobject", `<section data-section-id="h"><svg viewBox="0 0 40 40"><foreignObject><div>XSS</div></foreignObject></svg></section>`],
    [
      "svg_41_primitives",
      `<section data-section-id="h"><svg viewBox="0 0 100 100">${Array.from({ length: 41 }, (_, i) => `<circle cx="${i}" cy="10" r="2"/>`).join("")}</svg></section>`,
    ],
  ];

  for (const [name, payload] of htmlVectors) {
    const snap = baseSnap(payload);
    const compiled = compileBespokePage(snap, snap.pages[0], { preview: true, includeFontFaces: false });
    assert.ok(compiled.errors.length > 0, `Red-team vector ${name} MUST produce compiler error`);
    assert.equal(/<script\b/i.test(compiled.html), false, `Red-team ${name} leaked <script>`);
    assert.equal(/\bon[a-z]+\s*=/i.test(compiled.html), false, `Red-team ${name} leaked event handler`);
    assert.equal(/\bjavascript:/i.test(compiled.html), false, `Red-team ${name} leaked javascript:`);
    assert.equal(/<iframe\b/i.test(compiled.html), false, `Red-team ${name} leaked <iframe>`);
    assert.equal(/\sstyle\s*=/i.test(compiled.html), false, `Red-team ${name} leaked inline style`);
  }

  const cssVectors = [
    ["css_url_exfil", `.x { background-image: url(https://evil.invalid/track.gif); }`],
    ["css_import", `@import url("https://evil.invalid/a.css"); .x { color: #111; }`],
    ["css_expression", `.x { width: expression(alert(1)); }`],
    ["css_keyframes_url", `@keyframes k { 0% { background-image: url(https://evil.invalid/k.gif); } }`],
    ["css_animation_url", `.x { animation: url(https://evil.invalid/a.gif) 1s; }`],
  ];
  for (const [name, cssPayload] of cssVectors) {
    const res = compileBespokeCss(cssPayload);
    assert.ok(
      res.declarationsDropped > 0 || res.warnings.length > 0,
      `Red-team CSS vector ${name} MUST be blocked`,
    );
    assert.equal(/evil\.invalid|expression\(|@import/i.test(res.css), false, `Red-team ${name} leaked into CSS`);
  }
  return htmlVectors.length + cssVectors.length;
}

const redTeamCount = runRedTeamSuite();
console.log(`✔ S66-E Red-Team Penetration Suite: ${redTeamCount}/${redTeamCount} vectors blocked`);

// ---------------------------------------------------------------------------
// 2. Three Radically Different Bespoke Archetypes
// ---------------------------------------------------------------------------
const A1 = "660000000000000000000101";
const A2 = "660000000000000000000102";
const F1 = "660000000000000000000201";
const F2 = "660000000000000000000202";

const archetypes = [
  {
    slug: "nordic",
    name: "Varde Outdoor",
    photoFiles: { [A1]: photos.nordic1.buf, [A2]: photos.nordic2.buf },
    snapshot: {
      site: {
        id: "660000000000000000000301",
        name: "Varde Outdoor",
        renderMode: "bespoke",
        language: "en",
        brandColor: "#2F5233",
        styleReferenceAssetIds: [PRIVATE_REF_ID],
        bespokeDesignSystem: {
          version: "bespoke-v1",
          designManifesto: "Warm Nordic gallery daylight, serif editorial display, frameless architectural photography.",
          brandMark: {
            viewBox: "0 0 40 40",
            concept: "Architectural Nordic timber slat silhouette",
            wordmarkCase: "upper",
            wordmarkTracking: "wide",
            primitives: [
              { type: "rect", x: 5, y: 8, width: 6, height: 24, rx: 1 },
              { type: "rect", x: 17, y: 8, width: 6, height: 24, rx: 1 },
              { type: "rect", x: 29, y: 8, width: 6, height: 24, rx: 1 },
              { type: "line", x1: 5, y1: 20, x2: 35, y2: 20, strokeWidth: 2 },
            ],
          },
          brandCss: `
            :root { --bg: #F6F3EC; --surface: #EFEAE0; --ink: #1A1D19; --muted: #4A5247; --accent: #254D32; --line: #D8D1C2; }
            * { box-sizing: border-box; }
            body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Inter", sans-serif; line-height: 1.55; }
            a { color: inherit; text-decoration: none; }
            img { display: block; max-width: 100%; height: auto; }
            .vo-header { position: sticky; top: 0; z-index: 20; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem 1.5rem; padding: 1.1rem 2.5rem; background: rgba(246, 243, 236, 0.92); border-bottom: 1px solid var(--line); }
            .vo-header.is-scrolled { background: #F6F3EC; }
            .vo-nav { display: flex; gap: 2rem; font-size: 0.92rem; letter-spacing: 0.04em; text-transform: uppercase; }
            @media (max-width: 820px) { .vo-nav { display: none; } }
            .vo-footer { padding: 3.5rem 2.5rem; border-top: 1px solid var(--line); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 1.5rem; color: var(--muted); font-size: 0.9rem; }
          `,
          headerHtml: `<header class="vo-header" data-gs-header="overlay"><a href="/">{{brand-mark}}</a><nav class="vo-nav"><a href="#catalog">Collection</a><a href="#gallery">Materials</a><a href="#inquiry">Specify</a></nav><button type="button" data-gs-nav-toggle aria-expanded="false" aria-controls="vo-mobile-nav">Menu</button><div id="vo-mobile-nav" data-gs-nav-drawer hidden><button type="button" data-gs-nav-close aria-label="Close">Close</button><nav><a href="#catalog">Collection</a><a href="#gallery">Materials</a><a href="#inquiry">Specify</a></nav></div></header>`,
          footerHtml: `<footer class="vo-footer"><div>{{brand-mark}}</div><div>Oslo &amp; Gothenburg Architectural Street Furnishings</div></footer>`,
        },
      },
      pages: [
        {
          path: "/",
          type: "home",
          title: "Varde Outdoor — Civic Timber & Marine Aluminum Seating",
          metaDescription: "Architectural public-space seating built for Nordic climates.",
          blocks: [],
          bespokeSource: {
            version: "bespoke-v1",
            sections: [
              { id: "hero", label: "Editorial Hero", role: "hero" },
              { id: "catalog", label: "Filterable Collection", role: "catalog" },
              { id: "gallery", label: "Material Gallery", role: "gallery" },
              { id: "inquiry", label: "Project Inquiry", role: "inquiry" },
            ],
            html: `
              <section data-section-id="hero" class="vo-hero">
                <div class="vo-hero-copy">
                  <span data-gs-decorative-index="01" class="vo-eyebrow">01 · CIVIC FURNISHINGS</span>
                  <h1 data-editable="hero.title">Seating Shaped for Open-Air Architecture</h1>
                  <p data-editable="hero.lead">Engineered for municipal plazas and waterfront campuses with minimum order <span data-fact-ref="${F1}:1">{{fact:${F1}}}</span>.</p>
                  <div class="vo-actions">
                    <a href="#inquiry" class="vo-cta">Request Project Specification</a>
                    <a href="#catalog" class="vo-link">Browse Silhouettes</a>
                  </div>
                </div>
                <figure class="vo-hero-media">
                  <img data-editable="hero.photo" src="asset://${A1}" alt="Varde architectural bench in sunlit plaza" />
                </figure>
              </section>
              <section id="catalog" data-section-id="catalog" class="vo-catalog" data-gs-filter-group="true">
                <div class="vo-section-head">
                  <h2>Modular Street Silhouettes</h2>
                  <div class="vo-filters">
                    <button type="button" data-gs-filter-btn="all">All</button>
                    <button type="button" data-gs-filter-btn="timber">Ash Timber</button>
                    <button type="button" data-gs-filter-btn="aluminum">Marine Aluminum</button>
                    <span data-gs-filter-count="true">2 / 2</span>
                  </div>
                </div>
                <div class="vo-masonry">
                  <article class="vo-card" data-gs-filter-item="timber">
                    <img src="asset://${A1}" alt="Fjord Linear Bench" />
                    <h3>Fjord Linear Bench</h3>
                    <p>Thermally modified Nordic ash slats on recessed galvanized steel pedestals.</p>
                  </article>
                  <article class="vo-card" data-gs-filter-item="aluminum">
                    <img src="asset://${A2}" alt="Skagen Circular Planter Seat" />
                    <h3>Skagen Circular Seat</h3>
                    <p>Hot-dip galvanized marine-grade aluminum frame certified to <span data-fact-ref="${F2}:1">{{fact:${F2}}}</span>.</p>
                  </article>
                </div>
              </section>
              <section id="gallery" data-section-id="gallery" class="vo-gallery" data-gs-gallery="true">
                <h2>Surface &amp; Finish Studies</h2>
                <div class="vo-stage">
                  <figure data-gs-slide="0" data-gs-lightbox="true"><img src="asset://${A1}" alt="Oiled ash grain study" /></figure>
                  <figure data-gs-slide="1" data-gs-lightbox="true"><img src="asset://${A2}" alt="Powder-coated sage finish" /></figure>
                </div>
                <div class="vo-thumbs">
                  <button type="button" data-gs-thumb="0">Oiled Ash</button>
                  <button type="button" data-gs-thumb="1">Moss Powder Coat</button>
                </div>
              </section>
              <section id="inquiry" data-section-id="inquiry" class="vo-rfq">
                <h2>Coordinate Your Landscape Package</h2>
                <div data-gs-inquiry-mount="true"></div>
              </section>
            `,
            css: `
              .vo-hero { display: grid; grid-template-columns: 5fr 7fr; gap: 3rem; align-items: center; padding: 3.5rem 2.5rem; max-width: 1360px; margin: 0 auto; }
              .vo-eyebrow { font-size: 0.78rem; letter-spacing: 0.14em; color: var(--accent); font-weight: 600; }
              .vo-hero h1 { font-family: "Cormorant Garamond", serif; font-size: clamp(2.4rem, 4.4vw, 4.2rem); line-height: 1.04; margin: 0.8rem 0 1.2rem; font-weight: 500; }
              .vo-hero p { color: var(--muted); max-width: 44ch; margin-bottom: 1.8rem; }
              .vo-actions { display: flex; gap: 1.2rem; align-items: center; flex-wrap: wrap; }
              .vo-cta { background: var(--accent); color: #F6F3EC; padding: 0.9rem 1.6rem; font-weight: 500; letter-spacing: 0.02em; }
              .vo-link { border-bottom: 1px solid var(--ink); padding-bottom: 0.2rem; }
              .vo-hero-media { margin: 0; }
              .vo-hero-media img { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; }
              .vo-catalog { padding: 4rem 2.5rem; max-width: 1360px; margin: 0 auto; border-top: 1px solid var(--line); }
              .vo-section-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem; }
              .vo-filters { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
              .vo-filters button { background: transparent; border: 1px solid var(--line); padding: 0.45rem 1rem; cursor: pointer; color: var(--ink); }
              .vo-filters button.is-active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
              .vo-masonry { display: grid; grid-template-columns: 7fr 5fr; gap: 2.5rem; }
              .vo-card img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; margin-bottom: 1rem; }
              .vo-gallery { padding: 4rem 2.5rem; background: var(--surface); }
              .vo-stage figure { margin: 0 0 1rem; max-width: 720px; cursor: pointer; }
              .vo-thumbs { display: flex; gap: 0.75rem; }
              .vo-thumbs button { border: 1px solid var(--line); background: var(--bg); padding: 0.5rem 1rem; cursor: pointer; }
              .vo-rfq { padding: 4rem 2.5rem; max-width: 960px; margin: 0 auto; }
              @media (max-width: 820px) {
                .vo-header { padding: 1rem 1.2rem; }
                .vo-nav { gap: 1rem; font-size: 0.82rem; }
                .vo-hero, .vo-masonry { grid-template-columns: 1fr; padding-inline: 1.2rem; }
                .vo-catalog, .vo-gallery, .vo-rfq { padding: 2.5rem 1.2rem; }
              }
            `,
          },
        },
      ],
      products: [],
      facts: [
        { id: F1, type: "company.moq", value: "10", unit: "units", status: "confirmed", revision: 1 },
        { id: F2, type: "company.cert", value: "EN 1176", unit: null, status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://varde.invalid" },
      assets: {
        [A1]: { path: "/assets/" + A1 + ".webp", width: 1200, height: 800 },
        [A2]: { path: "/assets/" + A2 + ".webp", width: 1200, height: 800 },
      },
      createdAt: "2026-12-15T00:00:00Z",
    },
  },
  {
    slug: "cnc",
    name: "Kinetik Precision",
    photoFiles: { [A1]: photos.cnc1.buf, [A2]: photos.cnc2.buf },
    snapshot: {
      site: {
        id: "660000000000000000000302",
        name: "Kinetik Precision",
        renderMode: "bespoke",
        language: "en",
        brandColor: "#1D4ED8",
        styleReferenceAssetIds: [PRIVATE_REF_ID],
        bespokeDesignSystem: {
          version: "bespoke-v1",
          designManifesto: "Swiss industrial technical grid, 1px monochrome dividers, monospace tolerance data, blueprint cobalt accent.",
          brandMark: {
            viewBox: "0 0 40 40",
            concept: "5-axis spindle crosshair geometry",
            wordmarkCase: "upper",
            wordmarkTracking: "tight",
            primitives: [
              { type: "circle", cx: 20, cy: 20, r: 14, fill: "none", stroke: "currentColor", strokeWidth: 2 },
              { type: "line", x1: 20, y1: 4, x2: 20, y2: 12, strokeWidth: 2 },
              { type: "line", x1: 20, y1: 28, x2: 20, y2: 36, strokeWidth: 2 },
              { type: "line", x1: 4, y1: 20, x2: 12, y2: 20, strokeWidth: 2 },
              { type: "line", x1: 28, y1: 20, x2: 36, y2: 20, strokeWidth: 2 },
              { type: "circle", cx: 20, cy: 20, r: 3 },
            ],
          },
          brandCss: `
            :root { --bg: #FFFFFF; --ink: #0B0F14; --muted: #475569; --accent: #1D4ED8; --grid: #CBD5E1; --panel: #F8FAFC; }
            * { box-sizing: border-box; }
            body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Space Grotesk", "Inter", sans-serif; }
            a { color: inherit; text-decoration: none; }
            img { display: block; max-width: 100%; height: auto; }
            .kp-top { display: grid; grid-template-columns: 1fr auto; align-items: center; padding: 0.9rem 2rem; border-bottom: 1px solid var(--ink); background: #FFFFFF; }
            .kp-nav { display: flex; gap: 1.5rem; font-family: "JetBrains Mono", monospace; font-size: 0.82rem; }
            .kp-footer { border-top: 1px solid var(--ink); padding: 2rem; font-family: "JetBrains Mono", monospace; font-size: 0.8rem; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 1rem; }
          `,
          headerHtml: `<header class="kp-top"><a href="/">{{brand-mark}}</a><nav class="kp-nav"><a href="#processes">PROCESSES</a><a href="#compare">COMPARE</a><a href="#faq">QA</a><a href="#rfq">UPLOAD CAD</a></nav></header>`,
          footerHtml: `<footer class="kp-footer"><span>KINETIK PRECISION CNC</span><span>ISO QUALITY WORKFLOW · SWISS GRID</span></footer>`,
        },
      },
      pages: [
        {
          path: "/",
          type: "home",
          title: "Kinetik Precision — 5-Axis CNC Machining & Metrology",
          metaDescription: "Tight-tolerance milled and turned housings for aerospace and robotics OEMs.",
          blocks: [],
          bespokeSource: {
            version: "bespoke-v1",
            sections: [
              { id: "hero", label: "Technical Spec Hero", role: "hero" },
              { id: "processes", label: "Capability Tabs", role: "tabs" },
              { id: "compare", label: "Process Comparison", role: "compare" },
              { id: "faq", label: "Engineering QA", role: "faq" },
              { id: "rfq", label: "RFQ Intake", role: "inquiry" },
            ],
            html: `
              <section data-section-id="hero" class="kp-hero">
                <div class="kp-spec-rail">
                  <div class="kp-kicker" data-gs-decorative-index="01">SPEC SHEET // 01</div>
                  <h1 data-editable="hero.title">5-Axis Precision Housings on Demand</h1>
                  <p data-editable="hero.lead">CMM-verified milled aluminum and stainless assemblies holding <span data-fact-ref="${F1}:1">{{fact:${F1}}}</span> repeatability.</p>
                  <a href="#rfq" class="kp-cta">Submit Engineering Drawing</a>
                  <dl class="kp-kpi-table">
                    <div><dt>TOLERANCE</dt><dd data-fact-ref="${F1}:1">{{fact:${F1}}}</dd></div>
                    <div><dt>CERTIFICATION</dt><dd data-fact-ref="${F2}:1">{{fact:${F2}}}</dd></div>
                  </dl>
                </div>
                <div class="kp-visual-grid">
                  <img data-editable="hero.photo" src="asset://${A1}" alt="5-axis CNC machined housing" />
                  <svg viewBox="0 0 320 120" width="320" height="120" class="kp-diagram" role="img" aria-label="Tolerance flow diagram">
                    <rect x="8" y="20" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.5"/>
                    <rect x="118" y="20" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.5"/>
                    <rect x="228" y="20" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.5"/>
                    <line x1="92" y1="52" x2="118" y2="52" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/>
                    <line x1="202" y1="52" x2="228" y2="52" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/>
                    <circle cx="50" cy="52" r="10" fill="none" stroke="currentColor" stroke-width="1.5"/>
                    <circle cx="160" cy="52" r="10" fill="none" stroke="currentColor" stroke-width="1.5"/>
                    <circle cx="270" cy="52" r="10" fill="none" stroke="currentColor" stroke-width="1.5"/>
                  </svg>
                </div>
              </section>
              <section id="processes" data-section-id="processes" class="kp-tabs" data-gs-tabs="true">
                <div class="kp-tab-bar">
                  <button type="button" data-gs-tab="milling">5-Axis Milling</button>
                  <button type="button" data-gs-tab="turning">Swiss Turning</button>
                  <button type="button" data-gs-tab="metrology">CMM Inspection</button>
                </div>
                <div data-gs-panel="milling" class="kp-tab-panel">
                  <h2>Simultaneous 5-Axis Milling</h2>
                  <p>Single-setup complex impellers, optical mounts, and robotic manifolds in 6061-T6 and 7075-T651.</p>
                </div>
                <div data-gs-panel="turning" class="kp-tab-panel">
                  <h2>Live-Tool Swiss Turning</h2>
                  <p>Concentric shafts, hydraulic valves, and precision threaded bushings from bar stock.</p>
                </div>
                <div data-gs-panel="metrology" class="kp-tab-panel">
                  <h2>Full First-Article Metrology</h2>
                  <p>Coordinate measuring machine inspection shipped with full dimensional reports under <span data-fact-ref="${F2}:1">{{fact:${F2}}}</span>.</p>
                </div>
              </section>
              <section id="compare" data-section-id="compare" class="kp-compare">
                <div class="kp-compare-head">
                  <h2>Compare Machining Cells</h2>
                  <button type="button" data-gs-compare-open="true" class="kp-btn">Compare Selected (<span data-gs-compare-count="true">0 / 3</span>)</button>
                </div>
                <div class="kp-compare-cards">
                  <button type="button" class="kp-cell" data-gs-compare-item="Cell A — 5-Axis Mill" data-gs-compare-specs="Aluminum &amp; Titanium | Simultaneous 5-Axis">Cell A — 5-Axis Mill</button>
                  <button type="button" class="kp-cell" data-gs-compare-item="Cell B — Mill-Turn" data-gs-compare-specs="Stainless &amp; Brass | Sub-spindle Turning">Cell B — Mill-Turn</button>
                </div>
                <dialog data-gs-compare-dialog="true" class="kp-dialog">
                  <h3>Cell Comparison</h3>
                  <table></table>
                  <button type="button" data-gs-dialog-close="true">Close</button>
                </dialog>
              </section>
              <section id="faq" data-section-id="faq" class="kp-faq" data-gs-accordion="true">
                <h2>Procurement &amp; Quality FAQ</h2>
                <div class="kp-acc-item">
                  <button type="button" data-gs-accordion-trigger="true" aria-expanded="true">What CAD formats are accepted?</button>
                  <div data-gs-accordion-panel="true"><p>STEP, IGES, Parasolid, and annotated 2D PDF drawings with GD&amp;T callouts.</p></div>
                </div>
                <div class="kp-acc-item">
                  <button type="button" data-gs-accordion-trigger="true" aria-expanded="false">How is material traceability documented?</button>
                  <div data-gs-accordion-panel="true"><p>Mill test certificates and lot numbers are archived per production batch.</p></div>
                </div>
              </section>
              <section id="rfq" data-section-id="rfq" class="kp-rfq">
                <h2>Request Manufacturing Quote</h2>
                <div data-gs-inquiry-mount="true"></div>
              </section>
            `,
            css: `
              .kp-hero { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid var(--ink); }
              .kp-spec-rail { padding: 3rem 2.5rem; border-right: 1px solid var(--ink); display: flex; flex-direction: column; gap: 1.2rem; }
              .kp-kicker { font-family: "JetBrains Mono", monospace; font-size: 0.78rem; color: var(--accent); letter-spacing: 0.1em; }
              .kp-hero h1 { font-size: clamp(2.1rem, 3.6vw, 3.4rem); line-height: 1.06; margin: 0; letter-spacing: -0.02em; }
              .kp-cta { display: inline-block; align-self: flex-start; background: var(--accent); color: #FFFFFF; padding: 0.85rem 1.4rem; font-family: "JetBrains Mono", monospace; font-size: 0.88rem; }
              .kp-kpi-table { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; border-top: 1px solid var(--grid); padding-top: 1rem; margin: 0; }
              .kp-kpi-table dt { font-family: "JetBrains Mono", monospace; font-size: 0.72rem; color: var(--muted); }
              .kp-kpi-table dd { margin: 0.25rem 0 0; font-size: 1.25rem; font-weight: 600; }
              .kp-visual-grid { padding: 2rem; background: var(--panel); display: flex; flex-direction: column; gap: 1.2rem; justify-content: space-between; }
              .kp-diagram { color: var(--accent); width: 100%; max-width: 340px; height: auto; }
              .kp-tabs { padding: 3rem 2.5rem; border-bottom: 1px solid var(--grid); }
              .kp-tab-bar { display: flex; gap: 0.5rem; border-bottom: 1px solid var(--grid); margin-bottom: 1.5rem; flex-wrap: wrap; }
              .kp-tab-bar button { border: 1px solid var(--grid); border-bottom: none; background: var(--panel); padding: 0.65rem 1.2rem; cursor: pointer; font-family: "JetBrains Mono", monospace; font-size: 0.82rem; }
              .kp-tab-bar button.is-active { background: var(--ink); color: #FFFFFF; }
              .kp-compare { padding: 3rem 2.5rem; border-bottom: 1px solid var(--grid); }
              .kp-compare-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem; }
              .kp-compare-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
              .kp-cell { padding: 1.25rem; border: 1px solid var(--grid); background: var(--bg); text-align: left; cursor: pointer; font-weight: 600; }
              .kp-cell.is-selected { border-color: var(--accent); background: #EFF6FF; }
              .kp-btn { border: 1px solid var(--ink); background: var(--ink); color: #FFFFFF; padding: 0.6rem 1.1rem; cursor: pointer; }
              .kp-faq { padding: 3rem 2.5rem; border-bottom: 1px solid var(--grid); }
              .kp-acc-item { border-top: 1px solid var(--grid); padding: 1rem 0; }
              .kp-acc-item button { width: 100%; text-align: left; background: transparent; border: none; font-size: 1rem; font-weight: 600; cursor: pointer; padding: 0.25rem 0; }
              .kp-rfq { padding: 3rem 2.5rem; max-width: 900px; }
              @media (max-width: 820px) {
                .kp-top { grid-template-columns: 1fr; gap: 0.6rem; padding: 0.85rem 1.2rem; }
                .kp-hero, .kp-compare-cards { grid-template-columns: 1fr; }
                .kp-spec-rail { border-right: none; border-bottom: 1px solid var(--ink); padding: 2rem 1.2rem; }
                .kp-tabs, .kp-compare, .kp-faq, .kp-rfq { padding: 2rem 1.2rem; }
              }
            `,
          },
        },
      ],
      products: [],
      facts: [
        { id: F1, type: "product.tolerance", value: "±0.005", unit: "mm", status: "confirmed", revision: 1 },
        { id: F2, type: "company.cert", value: "ISO 9001", unit: null, status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://kinetik.invalid" },
      assets: {
        [A1]: { path: "/assets/" + A1 + ".webp", width: 1200, height: 800 },
        [A2]: { path: "/assets/" + A2 + ".webp", width: 1200, height: 800 },
      },
      createdAt: "2026-12-15T00:00:00Z",
    },
  },
  {
    slug: "acoustic",
    name: "Aurelia Acoustics",
    photoFiles: { [A1]: photos.acoustic1.buf, [A2]: photos.acoustic2.buf },
    snapshot: {
      site: {
        id: "660000000000000000000303",
        name: "Aurelia Acoustics",
        renderMode: "bespoke",
        language: "en",
        brandColor: "#D4AF6A",
        styleReferenceAssetIds: [PRIVATE_REF_ID],
        bespokeDesignSystem: {
          version: "bespoke-v1",
          designManifesto: "Obsidian dark monolith stage, champagne anodized gold accents, centered theatrical sound sculpture.",
          brandMark: {
            viewBox: "0 0 40 40",
            concept: "Concentric acoustic wave aperture",
            wordmarkCase: "upper",
            wordmarkTracking: "wide",
            primitives: [
              { type: "circle", cx: 20, cy: 20, r: 15, fill: "none", stroke: "currentColor", strokeWidth: 1.5 },
              { type: "circle", cx: 20, cy: 20, r: 9, fill: "none", stroke: "currentColor", strokeWidth: 1.5 },
              { type: "circle", cx: 20, cy: 20, r: 3 },
            ],
          },
          brandCss: `
            :root { --bg: #0B0C0E; --surface: #14161B; --ink: #F5F2EB; --muted: #A6A298; --gold: #D4AF6A; --line: #272A32; }
            * { box-sizing: border-box; }
            body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Plus Jakarta Sans", "Inter", sans-serif; }
            a { color: inherit; text-decoration: none; }
            img { display: block; max-width: 100%; height: auto; }
            .aa-bar { display: flex; justify-content: space-between; align-items: center; padding: 1.3rem 3rem; border-bottom: 1px solid var(--line); background: #0B0C0E; }
            .aa-links { display: flex; gap: 2rem; font-size: 0.84rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
            .aa-footer { padding: 3rem; border-top: 1px solid var(--line); text-align: center; color: var(--muted); font-size: 0.85rem; }
          `,
          headerHtml: `<header class="aa-bar"><a href="/">{{brand-mark}}</a><nav class="aa-links"><a href="#monolith">Signature</a><a href="#chapters">Craft</a><a href="#dealer">Distribution</a></nav></header>`,
          footerHtml: `<footer class="aa-footer"><p>AURELIA ACOUSTICS · REFERENCE AUDIO HARDWARE FOR ARCHITECTURAL INSTALLATIONS</p></footer>`,
        },
      },
      pages: [
        {
          path: "/",
          type: "home",
          title: "Aurelia Acoustics — Anodized Reference Loudspeakers",
          metaDescription: "CNC-milled solid aluminum acoustic towers for hospitality and architectural dealers.",
          blocks: [],
          bespokeSource: {
            version: "bespoke-v1",
            sections: [
              { id: "monolith", label: "Centered Monolith Hero", role: "hero" },
              { id: "chapters", label: "Acoustic Chapters", role: "editorial" },
              { id: "dealer", label: "Dealer Inquiry", role: "inquiry" },
            ],
            html: `
              <section id="monolith" data-section-id="monolith" class="aa-hero">
                <p class="aa-over">REFERENCE SERIES</p>
                <h1 data-editable="hero.title">Sound Cast in Solid Anodized Aluminum</h1>
                <p data-editable="hero.lead">Hand-calibrated architectural acoustic towers backed by <span data-fact-ref="${F1}:1">{{fact:${F1}}}</span> dealer warranty.</p>
                <a href="#dealer" class="aa-cta">Become an Architectural Dealer</a>
                <div class="aa-stage-wrap">
                  <img data-editable="hero.photo" src="asset://${A1}" alt="Aurelia anodized obsidian acoustic tower" />
                </div>
              </section>
              <section id="chapters" data-section-id="chapters" class="aa-chapters" data-gs-reveal="true">
                <div class="aa-chapter-row">
                  <div class="aa-chapter-media"><img src="asset://${A2}" alt="Machined acoustic waveguide detail" /></div>
                  <div class="aa-chapter-copy">
                    <span data-gs-decorative-index="02" class="aa-num">02</span>
                    <h2>Zero-Resonance Monoblock Enclosure</h2>
                    <p>Milled from solid billet aluminum to eliminate cabinet coloration across high-ceiling hospitality lounges. Minimum distributor allocation <span data-fact-ref="${F2}:1">{{fact:${F2}}}</span>.</p>
                  </div>
                </div>
              </section>
              <section id="dealer" data-section-id="dealer" class="aa-dealer">
                <h2>Private Listening &amp; Trade Allocation</h2>
                <div data-gs-inquiry-mount="true"></div>
              </section>
            `,
            css: `
              .aa-hero { text-align: center; padding: 3.5rem 2rem 4rem; max-width: 1120px; margin: 0 auto; }
              .aa-over { color: var(--gold); letter-spacing: 0.24em; font-size: 0.76rem; margin-bottom: 0.8rem; }
              .aa-hero h1 { font-family: "Playfair Display", serif; font-size: clamp(2.4rem, 5vw, 4.4rem); font-weight: 500; line-height: 1.06; margin: 0 auto 1.2rem; max-width: 18ch; }
              .aa-hero p { color: var(--muted); max-width: 52ch; margin: 0 auto 1.8rem; }
              .aa-cta { display: inline-block; background: var(--gold); color: #0B0C0E; padding: 0.9rem 2rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; font-size: 0.82rem; margin-bottom: 2.5rem; }
              .aa-stage-wrap { max-width: 820px; margin: 0 auto; border: 1px solid var(--line); }
              .aa-stage-wrap img { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; }
              .aa-chapters { padding: 4.5rem 2.5rem; background: var(--surface); border-top: 1px solid var(--line); }
              .aa-chapter-row { max-width: 1180px; margin: 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 3.5rem; align-items: center; }
              .aa-num { color: var(--gold); font-size: 0.82rem; letter-spacing: 0.16em; }
              .aa-chapter-copy h2 { font-family: "Playfair Display", serif; font-size: 2rem; font-weight: 500; margin: 0.6rem 0 1rem; }
              .aa-chapter-copy p { color: var(--muted); line-height: 1.7; }
              .aa-dealer { padding: 4rem 2.5rem; max-width: 880px; margin: 0 auto; }
              @media (max-width: 820px) {
                .aa-bar { padding: 1rem 1.2rem; flex-wrap: wrap; gap: 0.8rem; }
                .aa-links { gap: 1rem; font-size: 0.76rem; }
                .aa-chapter-row { grid-template-columns: 1fr; gap: 2rem; }
                .aa-chapters, .aa-dealer { padding: 2.5rem 1.2rem; }
              }
            `,
          },
        },
      ],
      products: [],
      facts: [
        { id: F1, type: "company.warranty", value: "5", unit: "years", status: "confirmed", revision: 1 },
        { id: F2, type: "company.moq", value: "6", unit: "pairs", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://aurelia.invalid" },
      assets: {
        [A1]: { path: "/assets/" + A1 + ".webp", width: 1200, height: 800 },
        [A2]: { path: "/assets/" + A2 + ".webp", width: 1200, height: 800 },
      },
      createdAt: "2026-12-15T00:00:00Z",
    },
  },
];

// ---------------------------------------------------------------------------
// 3. Build Through Real Astro Static Builder + Verify in Closed Chromium
// ---------------------------------------------------------------------------
const contentType = (n) =>
  n.endsWith(".html")
    ? "text/html; charset=utf-8"
    : n.endsWith(".css")
      ? "text/css; charset=utf-8"
      : n.endsWith(".js")
        ? "application/javascript; charset=utf-8"
        : n.endsWith(".webp")
          ? "image/webp"
          : n.endsWith(".svg")
            ? "image/svg+xml"
            : n.endsWith(".woff2")
              ? "font/woff2"
              : n.endsWith(".ttf")
                ? "font/ttf"
                : "application/octet-stream";

function jaccardDistance(setA, setB) {
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : 1 - inter / union;
}

const domSignatures = {};
const report = { redTeamBlocked: redTeamCount, sites: {}, pairwiseDomDistance: {} };

const browser = await chromium.launch({ headless: true });
try {
  for (const arch of archetypes) {
    const built = await buildStatic(arch.snapshot, async (id) => {
      assert.notEqual(id, PRIVATE_REF_ID, `${arch.slug} attempted to read private styleReferenceAssetId!`);
      const buf = arch.photoFiles[id];
      assert.ok(buf, `Missing mock photo for asset ${id}`);
      return {
        mime: "image/webp",
        asset: {
          status: "ready",
          mime: "image/webp",
          width: 1200,
          height: 800,
          fileName: `${id}.webp`,
        },
        body: buf,
      };
    });
    const files = { ...built.files };
    // Ensure private styleReferenceAssetIds NEVER leaked into release bundle
    assert.equal(
      Object.keys(files).some((k) => k.includes(PRIVATE_REF_ID)),
      false,
      `${arch.slug} leaked private style reference into build bundle`,
    );

    const origin = `https://${arch.slug}.invalid`;
    const installRoute = async (ctx) => {
      await ctx.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== origin) return route.abort();
        let rel = decodeURIComponent(u.pathname).replace(/^\//, "");
        if (!rel || !path.extname(rel)) rel = (rel ? rel.replace(/\/$/, "") + "/" : "") + "index.html";
        const body = files[rel];
        if (!body) return route.abort();
        await route.fulfill({ status: 200, contentType: contentType(rel), body });
      });
    };

    // A) Script-free preview readability check
    const noJsCtx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    await installRoute(noJsCtx);
    const noJsPage = await noJsCtx.newPage();
    await noJsPage.goto(origin + "/", { waitUntil: "load" });
    const noJsTextLen = await noJsPage.evaluate(() => (document.querySelector("main")?.innerText ?? "").trim().length);
    assert.ok(noJsTextLen > 120, `${arch.slug} must remain fully readable with JS disabled`);
    await noJsCtx.close();

    // B) Release mode across 4 viewports (375, 390, 768, 1440) + live interactions
    const ctx = await browser.newContext({ javaScriptEnabled: true });
    await installRoute(ctx);
    const viewResults = {};

    for (const [width, height] of [[375, 812], [390, 844], [768, 1024], [1440, 900]]) {
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(String(e)));
      await page.setViewportSize({ width, height });
      await page.goto(origin + "/", { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);

      const metrics = await page.evaluate(() => {
        const inlineScripts = [...document.querySelectorAll("script")].filter((s) => !s.src).length;
        const inlineStyles = document.querySelectorAll("style").length;
        const styleAttrs = document.querySelectorAll("[style]").length;
        const brokenImages = [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).length;
        const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const hero = document.querySelector("main > section:first-of-type");
        const cta = hero?.querySelector("a[href]")?.getBoundingClientRect();
        const ctaAboveFold = !!cta && cta.height > 0 && cta.bottom <= window.innerHeight;
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const svgLogos = document.querySelectorAll("header svg").length;
        const shingles = new Set();
        const main = document.querySelector("main");
        if (main) {
          for (const el of main.querySelectorAll("*")) {
            const p = el.parentElement?.tagName.toLowerCase() ?? "root";
            const t = el.tagName.toLowerCase();
            const cls = [...el.classList].slice(0, 1).join(".");
            const attrs = [...el.attributes]
              .map((a) => a.name)
              .filter((n) => n.startsWith("data-gs-"))
              .sort()
              .join(",");
            shingles.add(`${p}>${t}:${cls}:${attrs}`);
          }
        }
        return {
          inlineScripts,
          inlineStyles,
          styleAttrs,
          brokenImages,
          overflowPx,
          ctaAboveFold,
          bodyBg,
          svgLogos,
          shingles: [...shingles],
        };
      });

      assert.equal(pageErrors.length, 0, `${arch.slug}@${width} pageErrors: ${pageErrors.join("; ")}`);
      assert.equal(metrics.inlineScripts, 0, `${arch.slug}@${width} has inline <script>`);
      assert.equal(metrics.inlineStyles, 0, `${arch.slug}@${width} has inline <style>`);
      assert.equal(metrics.styleAttrs, 0, `${arch.slug}@${width} has inline style attr`);
      assert.equal(metrics.brokenImages, 0, `${arch.slug}@${width} has broken images`);
      assert.equal(metrics.overflowPx, 0, `${arch.slug}@${width} overflowed by ${metrics.overflowPx}px`);
      assert.ok(metrics.svgLogos >= 1, `${arch.slug}@${width} missing transparent vector header SVG logo`);
      if (width === 1440) {
        const expectedBg =
          arch.slug === "nordic"
            ? "rgb(246, 243, 236)"
            : arch.slug === "cnc"
              ? "rgb(255, 255, 255)"
              : "rgb(11, 12, 14)";
        assert.equal(
          metrics.bodyBg,
          expectedBg,
          `${arch.slug}@1440 bodyBg mismatch: got ${metrics.bodyBg}, expected ${expectedBg}`,
        );
        assert.equal(metrics.ctaAboveFold, true, `${arch.slug}@1440 primary CTA not above fold`);
        domSignatures[arch.slug] = new Set(metrics.shingles);

        // Dismiss privacy bar cleanly before visual capture (just like a returning buyer)
        const rejectBtn = page.locator(".gs-cookie button").first();
        if (await rejectBtn.isVisible().catch(() => false)) {
          await rejectBtn.click();
        }

        // Live declarative interaction tests
        if (arch.slug === "nordic") {
          await page.click('[data-gs-filter-btn="timber"]');
          const countAfter = await page.textContent("[data-gs-filter-count]");
          assert.equal(countAfter?.trim(), "1 / 2", "Nordic filter did not update live count");
          await page.click('[data-gs-filter-btn="all"]');
          await page.click('[data-gs-slide="0"]');
          const lightboxOpen = await page.evaluate(() => !!document.querySelector("dialog[data-gs-lightbox-dialog]")?.open);
          assert.equal(lightboxOpen, true, "Nordic lightbox dialog did not open");
          await page.click('[data-gs-dialog-close]');
        } else if (arch.slug === "cnc") {
          await page.click('[data-gs-tab="turning"]');
          const sel = await page.getAttribute('[data-gs-tab="turning"]', "aria-selected");
          assert.equal(sel, "true", "CNC tab did not switch");
          await page.click('[data-gs-compare-item="Cell A — 5-Axis Mill"]');
          await page.click('[data-gs-compare-item="Cell B — Mill-Turn"]');
          await page.click("[data-gs-compare-open]");
          const cmpOpen = await page.evaluate(() => !!document.querySelector("dialog[data-gs-compare-dialog]")?.open);
          assert.equal(cmpOpen, true, "CNC compare dialog did not open");
          await page.click('[data-gs-dialog-close]');
          await page.click('[data-gs-accordion-trigger]:nth-of-type(1)');
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: path.join(outDir, `${arch.slug}-1440.png`), fullPage: true });
      }
      if (width === 390) {
        const rejectBtn = page.locator(".gs-cookie button").first();
        if (await rejectBtn.isVisible().catch(() => false)) {
          await rejectBtn.click();
        }
        if (arch.slug === "nordic") {
          const toggle = page.locator("[data-gs-nav-toggle]");
          assert.equal(await toggle.isVisible(), true, "Nordic 390px mobile nav toggle not visible");
          await toggle.click();
          const drawerVisible = await page.locator("#vo-mobile-nav").isVisible();
          assert.equal(drawerVisible, true, "Nordic 390px mobile nav drawer did not open");
          const drawerBox = await page.locator("#vo-mobile-nav").boundingBox();
          assert.ok(
            drawerBox && drawerBox.height >= 600,
            `Nordic 390px mobile nav drawer was clipped by header (${drawerBox?.height ?? 0}px < 600px)`,
          );
          await page.keyboard.press("Escape");
          const drawerAfterEsc = await page.locator("#vo-mobile-nav").isVisible();
          assert.equal(drawerAfterEsc, false, "Nordic 390px mobile nav drawer did not close on Escape");
        }
        await page.screenshot({ path: path.join(outDir, `${arch.slug}-390.png`), fullPage: true });
      }

      viewResults[width] = {
        overflowPx: metrics.overflowPx,
        brokenImages: metrics.brokenImages,
        ctaAboveFold: metrics.ctaAboveFold,
        bodyBg: metrics.bodyBg,
        pageErrors: pageErrors.length,
      };
      await page.close();
    }
    await ctx.close();
    report.sites[arch.slug] = viewResults;
  }
} finally {
  await browser.close();
}

// Pairwise DOM structural divergence gate (Jaccard distance >= 0.45)
const pairs = [
  ["nordic", "cnc"],
  ["nordic", "acoustic"],
  ["cnc", "acoustic"],
];
for (const [a, b] of pairs) {
  const dist = Number(jaccardDistance(domSignatures[a], domSignatures[b]).toFixed(3));
  report.pairwiseDomDistance[`${a}_vs_${b}`] = dist;
  assert.ok(dist >= 0.45, `DOM divergence ${a} vs ${b} too low (${dist} < 0.45)`);
}

await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log("✔ S66-E Bespoke 3-Archetype × 4-Viewport QA PASSED!");
console.log(JSON.stringify(report, null, 2));
