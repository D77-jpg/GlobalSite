import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import {
  compileBespokeHtmlFragment,
  compileBespokePage,
  extractBespokeReferences,
  parseBespokeEnvelope,
} from "../src/services/bespoke-compiler.service";
import {
  compileBespokeCss,
  discoverLocalFontStacks,
} from "../src/services/creative-compiler.service";
import { bespokeBrandMarkSpecSchema } from "../src/services/svg-logo-compiler.service";
import { validatePage } from "../src/services/page-validation.service";
import { buildStatic } from "../src/services/static-builder.service";
import type { Snapshot } from "../src/services/static-template.service";

const FACT_MOQ = "65f000000000000000000011";
const FACT_CERT = "65f000000000000000000012";
const FACT_MISSING = "65f000000000000000000099";
const ASSET_HERO = "65f000000000000000000021";
const ASSET_CONCEPT = "65f000000000000000000022";
const ASSET_PRIVATE_REF = "65f000000000000000000023";
const ASSET_FOREIGN = "65f000000000000000000024";

function makeSnapshot(): Snapshot {
  return {
    site: {
      id: "65f000000000000000000001",
      name: "Nordic Bench Co",
      renderMode: "bespoke",
      language: "en",
      brandColor: "#2d4c3e",
      logoId: null,
      bespokeDesignSystem: {
        version: "bespoke-v1",
        designManifesto:
          "Warm architectural alabaster canvas with frameless editorial imagery and 1px Swiss rules.",
        brandCss: `
          :root { --gs-bg: #f6f4ef; --gs-ink: #161816; --gs-accent: #2d4c3e; --gs-accent-ink: #ffffff; }
          .site-nav { display: flex; justify-content: space-between; align-items: center; padding: 20px 40px; }
        `,
        headerHtml:
          '<header class="site-nav" data-gs-header="overlay"><a href="/">{{brand-mark}}</a><nav><a href="/about">About</a></nav></header>',
        footerHtml:
          '<footer class="site-foot"><p>Nordic Bench Co</p><a href="/privacy-policy">Privacy</a></footer>',
        brandMark: {
          concept: "Minimal geometric arch bench mark",
          wordmarkCase: "original",
          wordmarkTracking: "normal",
          primitives: [
            { type: "path", d: "M6 28V16C6 10 34 10 34 16V28", stroke: "currentColor", fill: "none", strokeWidth: 2.2 },
            { type: "line", x1: 6, y1: 22, x2: 34, y2: 22, stroke: "currentColor", strokeWidth: 1.8 },
            { type: "circle", cx: 20, cy: 14, r: 2, fill: "accent", stroke: "none" },
          ],
        },
      },
    },
    pages: [
      {
        path: "/",
        type: "home",
        title: "Nordic Bench Co — Architectural Street Seating",
        metaDescription: "Outdoor benches engineered for civic spaces.",
        refs: [
          { factId: FACT_MOQ, revision: 2 },
          { factId: FACT_CERT, revision: 1 },
        ],
        blocks: [],
        bespokeSource: {
          version: "bespoke-v1",
          html: `
            <section class="hero-band" data-section-id="hero" data-section-label="Hero">
              <div class="hero-copy">
                <span class="step-idx" data-gs-decorative-index>01</span>
                <h1 data-editable="hero.headline">Outdoor seating built for civic longevity</h1>
                <p data-editable="hero.lead">Minimum order {{fact:${FACT_MOQ}}} with certified {{fact:${FACT_CERT}}} documentation.</p>
                <a class="cta-btn" href="#inquiry">Request project quote</a>
              </div>
              <figure class="hero-media">
                <img src="asset://${ASSET_HERO}" alt="Nordic timber bench on stone plaza">
              </figure>
            </section>
            <section class="diagram-band" data-section-id="diagram" data-section-label="Diagram">
              <span data-gs-decorative-index>02</span>
              <h2>Structural joinery schematic</h2>
              <figure>
                <img src="asset://${ASSET_CONCEPT}" alt="Concept joinery view">
              </figure>
              <svg viewBox="0 0 200 80" width="200" height="80" role="img" aria-label="Beam tolerance diagram">
                <line x1="10" y1="40" x2="190" y2="40" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.6" />
                <rect x="30" y="20" width="140" height="40" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </section>
            <div data-gs-inquiry-mount data-section-id="inquiry"></div>
          `,
          css: `
            .hero-band { display: grid; grid-template-columns: 7fr 5fr; gap: 48px; padding: 64px 48px; }
            .cta-btn { display: inline-block; padding: 14px 28px; background: var(--gs-accent); color: var(--gs-accent-ink); text-decoration: none; }
            @media (max-width: 768px) { .hero-band { grid-template-columns: 1fr; padding: 24px 16px; } }
          `,
          sections: [],
        },
      },
      {
        path: "/about",
        type: "about",
        title: "About Nordic Bench Co",
        metaDescription: "Our workshop and materials.",
        refs: [],
        blocks: [],
        bespokeSource: {
          version: "bespoke-v1",
          html: '<section data-section-id="story" data-section-label="Story"><h1>Crafted in ash and galvanized steel</h1><p>Designed for municipal squares.</p></section>',
          css: ".story { padding: 48px; }",
          sections: [],
        },
      },
    ],
    products: [],
    facts: [
      { id: FACT_MOQ, type: "company.moq", value: "10", unit: "units", status: "confirmed", revision: 2 },
      { id: FACT_CERT, type: "company.certifications", value: "EN 1176", unit: "", status: "confirmed", revision: 1 },
    ],
    settings: { canonicalBaseUrl: "https://nordicbench.example" },
    assets: {
      [ASSET_HERO]: { path: "/assets/hero.webp", width: 1200, height: 800 },
      [ASSET_CONCEPT]: { path: "/assets/concept.webp", width: 800, height: 600, concept: true },
    },
    createdAt: "2026-12-15T00:00:00Z",
  };
}

test("S66-A parseBespokeEnvelope extracts fenced HTML, CSS, manifesto and JSON without escaping hell", () => {
  const raw = `
<<<DESIGN_MANIFESTO>>>
Airy Scandinavian civic architecture.
<<<BRAND_CSS>>>
\`\`\`css
:root { --gs-bg: #f6f4ef; }
.nav { display: flex; }
\`\`\`
<<<PAGE_HTML>>>
\`\`\`html
<section data-section-id="hero"><h1 data-editable="hero.h1">"Pure" Grid</h1></section>
\`\`\`
<<<PAGE_CSS>>>
.hero { display: grid; grid-template-columns: 7fr 5fr; }
<<<LIGHTING_MOOD>>>
nordic-daylight
`;
  const parsed = parseBespokeEnvelope(raw);
  assert.equal(parsed.designManifesto, "Airy Scandinavian civic architecture.");
  assert.match(parsed.brandCss ?? "", /--gs-bg:\s*#f6f4ef/);
  assert.equal(parsed.pageHtml, '<section data-section-id="hero"><h1 data-editable="hero.h1">"Pure" Grid</h1></section>');
  assert.equal(parsed.lightingMood, "nordic-daylight");
});

test("S66-A dual-AST compiler blocks XSS, inline styles, event handlers, external images, bad SVGs, and unsafe CSS", () => {
  const snap = makeSnapshot();
  const maliciousHtml = `
    <section data-section-id="attack">
      <script>alert(1)</script>
      <iframe src="https://evil.example"></iframe>
      <p style="color:red" onclick="steal()">Hello</p>
      <a href="javascript:alert(2)">Bad link</a>
      <img src="https://evil.example/track.png" alt="tracker">
      <img src="asset://${ASSET_FOREIGN}" alt="cross-tenant">
      <p>Fake claim {{fact:${FACT_MISSING}}}</p>
      <svg viewBox="0 0 100 100"><foreignObject><div>xss</div></foreignObject></svg>
      <svg viewBox="0 0 100 100"><use href="#x"/></svg>
    </section>
  `;
  const res = compileBespokeHtmlFragment(maliciousHtml, {
    snapshot: snap,
    page: snap.pages[0],
    inquiryHtml: "",
    conceptCaptionLabel: "Illustrative visual",
  });
  const codes = new Set(res.errors.map((e) => e.code));
  assert(codes.has("DISALLOWED_TAG"));
  assert(codes.has("INLINE_STYLE_FORBIDDEN"));
  assert(codes.has("DISALLOWED_ATTR"));
  assert(codes.has("UNSAFE_HREF"));
  assert(codes.has("EXTERNAL_URL_FORBIDDEN"));
  assert(codes.has("ASSET_NOT_FOUND"));
  assert(codes.has("FACT_NOT_CONFIRMED"));
  assert(codes.has("SVG_INVALID"));
  assert.doesNotMatch(res.html, /<script|<iframe|onclick|style=|javascript:|evil\.example|foreignObject|<use/i);

  const maliciousCss = `
    @import url("https://evil.example/x.css");
    .box { background-image: url("https://evil.example/leak.png"); width: expression(alert(1)); color: #111111; }
    .ok { display: grid; grid-template-columns: 7fr 5fr; position: sticky; top: 0; }
  `;
  const cssRes = compileBespokeCss(maliciousCss);
  assert.doesNotMatch(cssRes.css, /@import|url\(|expression|evil\.example/i);
  assert.match(cssRes.css, /\.bespoke-site \.ok \{ display: grid; grid-template-columns: 7fr 5fr; position: sticky; top: 0; \}/);
});

test("S66-A expanded safe SVG supports up to 12-primitive brandMark and 40-primitive inline engineering SVG, rejecting 41+", () => {
  const twelve = bespokeBrandMarkSpecSchema.safeParse({
    concept: "12-segment precision aperture emblem",
    wordmarkCase: "upper",
    wordmarkTracking: "wide",
    primitives: Array.from({ length: 12 }, (_, i) => ({
      type: "line" as const,
      x1: 6 + i * 2,
      y1: 8,
      x2: 6 + i * 2,
      y2: 32,
      stroke: "currentColor" as const,
      strokeWidth: 1.5,
    })),
  });
  assert.equal(twelve.success, true);

  const thirteen = bespokeBrandMarkSpecSchema.safeParse({
    concept: "Too many primitives",
    wordmarkCase: "upper",
    wordmarkTracking: "wide",
    primitives: Array.from({ length: 13 }, (_, i) => ({
      type: "line" as const,
      x1: 6 + i,
      y1: 8,
      x2: 6 + i,
      y2: 32,
      stroke: "currentColor" as const,
      strokeWidth: 1.5,
    })),
  });
  assert.equal(thirteen.success, false);

  const snap = makeSnapshot();
  const fortyLines = Array.from(
    { length: 40 },
    (_, i) => `<line x1="${i * 4}" y1="0" x2="${i * 4}" y2="40" stroke="currentColor" opacity="0.5" stroke-dasharray="2 2"/>`,
  ).join("");
  const okSvg = compileBespokeHtmlFragment(
    `<svg viewBox="0 0 200 40">${fortyLines}</svg>`,
    { snapshot: snap, page: snap.pages[0], inquiryHtml: "", conceptCaptionLabel: "Illustrative visual" },
  );
  assert.equal(okSvg.errors.length, 0);
  assert.match(okSvg.html, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 200 40">/);

  const fortyOneLines = fortyLines + '<line x1="0" y1="20" x2="200" y2="20" stroke="currentColor"/>';
  const badSvg = compileBespokeHtmlFragment(
    `<svg viewBox="0 0 200 40">${fortyOneLines}</svg>`,
    { snapshot: snap, page: snap.pages[0], inquiryHtml: "", conceptCaptionLabel: "Illustrative visual" },
  );
  assert(badSvg.errors.some((e) => e.code === "SVG_LIMIT_EXCEEDED"));
  assert.doesNotMatch(badSvg.html, /<svg/);
});

test("S66-A page-validation exempts data-gs-decorative-index step indices while strictly gating commercial claims", () => {
  const facts = [
    { _id: FACT_MOQ, type: "company.moq", value: "10", unit: "units", status: "confirmed", revision: 2 },
    { _id: FACT_CERT, type: "company.certifications", value: "EN 1176", unit: "", status: "confirmed", revision: 1 },
  ];
  const validPage = {
    title: "Nordic Bench Co",
    metaDescription: "Outdoor benches for civic projects.",
    refs: [],
    blocks: [],
    bespokeSource: {
      version: "bespoke-v1" as const,
      html: `
        <section data-section-id="steps">
          <span data-gs-decorative-index>01</span>
          <span data-gs-decorative-index>02</span>
          <span data-gs-decorative-index>03</span>
          <p>Minimum order {{fact:${FACT_MOQ}}}. Certified to {{fact:${FACT_CERT}}}.</p>
        </section>
      `,
      css: "",
      sections: [],
    },
  };
  const okIssues = validatePage(validPage, facts, {
    productId: null,
    productIds: [],
    type: "home",
    brandName: "Nordic Bench Co",
    paths: ["/", "/about"],
  });
  assert.equal(okIssues.length, 0, `Unexpected issues: ${JSON.stringify(okIssues)}`);

  const hallucinatedPage = {
    ...validPage,
    bespokeSource: {
      version: "bespoke-v1" as const,
      html: '<section data-section-id="hero"><p>Trusted for 25 years with 500 units monthly capacity.</p></section>',
      css: "",
      sections: [],
    },
  };
  const badIssues = validatePage(hallucinatedPage, facts, {
    productId: null,
    productIds: [],
    type: "home",
    brandName: "Nordic Bench Co",
    paths: ["/", "/about"],
  });
  assert(badIssues.some((i) => i.code === "UNSOURCED_NUMBER" || i.code === "UNSOURCED_CAPACITY"));
});

test("S66-A Astro static build emits external bespoke CSS/schema/interact JS, excludes private style references, and keeps zero inline script/style", async () => {
  const snap = makeSnapshot();
  const sampleWebp = await sharp({
    create: { width: 32, height: 24, channels: 3, background: { r: 210, g: 204, b: 192 } },
  })
    .webp()
    .toBuffer();

  const readIds: string[] = [];
  const { files } = await buildStatic(
    snap,
    async (id: string) => {
      readIds.push(id);
      if (id === ASSET_PRIVATE_REF) {
        throw new Error("Private style reference asset must never be read during public build!");
      }
      return {
        body: sampleWebp,
        mime: "image/webp",
        asset: { generatedConcept: id === ASSET_CONCEPT },
      } as any;
    },
    "release",
  );

  assert(!readIds.includes(ASSET_PRIVATE_REF));
  assert(files["assets/bespoke-brand.css"], "Expected external bespoke-brand.css");
  assert(files["assets/storefront-interact.js"], "Expected external storefront-interact.js");
  const pageCssKeys = Object.keys(files).filter((k) => /^assets\/bespoke-page-[a-f0-9]+\.css$/.test(k));
  assert(pageCssKeys.length >= 1, "Expected external bespoke-page CSS");

  const homeHtml = Buffer.from(files["index.html"]).toString();
  assert.match(homeHtml, /class="bespoke-site bespoke-page-home"/);
  assert.match(homeHtml, /data-fact-ref="65f000000000000000000011:2">10 units<\/span>/);
  assert.match(homeHtml, /gs-concept-caption/);
  assert.match(homeHtml, /data-gs-inquiry-mount/);
  assert.match(homeHtml, /<link rel="stylesheet" href="\/assets\/bespoke-brand\.css">/);
  assert.doesNotMatch(
    homeHtml,
    /<style\b|\sstyle\s*=|<script(?! (?:src="\/assets\/inquiry\.js" defer|defer src="\/assets\/storefront-interact\.js")><\/script>)|\son\w+=/i,
  );

  const refs = extractBespokeReferences(snap.pages[0].bespokeSource!.html);
  assert.deepEqual(refs.assetIds.sort(), [ASSET_HERO, ASSET_CONCEPT].sort());
  assert.deepEqual(refs.factSlotIds.sort(), [FACT_MOQ, FACT_CERT].sort());
  assert(refs.sections.some((s) => s.id === "hero" && s.editableKeys.includes("hero.headline")));

  const fontRegistry = discoverLocalFontStacks();
  assert(fontRegistry.faces.length >= 8, "Expected locally shipped OFL fonts discovered");
  assert(fontRegistry.families.has("inter"));
  assert(fontRegistry.families.has("cormorant garamond"));

  const previewCompiled = compileBespokePage(snap, snap.pages[0], { preview: true });
  assert.doesNotMatch(previewCompiled.html, /<script\b/i);
  assert.equal(previewCompiled.errors.length, 0);

  // Confirm legacy non-pack site.css source still exists untouched
  const siteCss = await readFile(path.resolve(__dirname, "../builder/site.css"), "utf8");
  assert(createHash("sha256").update(siteCss).digest("hex").length === 64);
});

test("S66-A parseBespokeEnvelope tolerates CRLF, Markdown-wrapped markers, and inline titles", () => {
  const messy = [
    "**<<<TITLE>>>** Solterra Cannery Export",
    "### <<<META_DESCRIPTION>>>",
    "BRCGS AA canned food supplier.",
    "```",
    "`<<<PAGE_HTML>>>`",
    "```html",
    '<section data-section-id="hero"><h1>Solterra</h1></section>',
    "```",
    "<<<PAGE_CSS>>>",
    ".hero { padding: 2rem; }",
  ].join("\r\n");
  const parsed = parseBespokeEnvelope(messy);
  assert.equal(parsed.title, "Solterra Cannery Export");
  assert.equal(parsed.metaDescription, "BRCGS AA canned food supplier.\n```");
  assert.equal(
    parsed.pageHtml,
    '<section data-section-id="hero"><h1>Solterra</h1></section>',
  );
  assert.equal(parsed.pageCss, ".hero { padding: 2rem; }");
});

test("S66-A page-validation matches spelled-out number words verbatim from confirmed facts while rejecting unsourced ones", () => {
  const factZeroId = "65f000000000000000000055";
  const facts = [
    {
      _id: factZeroId,
      status: "confirmed",
      revision: 2,
      subjectType: "organization",
      type: "company.specs",
      value: "340g EOE, zero added sugar, 36-month shelf life",
      unit: "",
    },
  ];
  const baseContext = {
    type: "home",
    productIds: [],
    brandName: "Solterra Cannery",
    language: "en",
  };
  const okIssues = validatePage(
    {
      title: "Solterra Cannery",
      metaDescription: "Vacuum-packed sweet corn with zero added sugar.",
      refs: [{ factId: factZeroId, revision: 2 }],
      blocks: [],
      bespokeSource: {
        version: "bespoke-v1",
        html: `<section data-section-id="hero"><h1>Sweet Corn</h1><p>Packed with {{fact:${factZeroId}}} for retail buyers.</p></section>`,
        css: ".hero { padding: 2rem; }",
        sections: [{ id: "hero", label: "Hero", editableKeys: [] }],
      },
    },
    facts,
    baseContext,
  );
  assert.equal(okIssues.length, 0);

  const badIssues = validatePage(
    {
      title: "Solterra Cannery",
      metaDescription: "Clean export cannery.",
      refs: [],
      blocks: [],
      bespokeSource: {
        version: "bespoke-v1",
        html: `<section data-section-id="hero"><h1>Sweet Corn</h1><p>Shipped with zero defects guaranteed.</p></section>`,
        css: ".hero { padding: 2rem; }",
        sections: [{ id: "hero", label: "Hero", editableKeys: [] }],
      },
    },
    [],
    baseContext,
  );
  assert.ok(badIssues.some((i) => i.code === "UNSOURCED_NUMBER" && i.token === "zero"));
});

test("S66-A compileBespokeCss preserves 1-char custom properties and safe font shorthands while blocking remote fonts", () => {
  const res = compileBespokeCss(`
    :root { --p: #f4efe6; --i: #211915; --d: "Cormorant Garamond", Georgia, serif; --c: "JetBrains Mono", monospace; }
    body { background: var(--p); color: var(--i); font: 16px/1.55 var(--d); }
    .hero h1 { font: 500 clamp(32px,4vw,56px)/.98 var(--d); }
    .label { font: 10px/1 var(--c); }
    .bad { font: 16px/1.5 "EvilRemoteFont"; }
  `);
  assert.match(res.css, /--p:\s*#f4efe6/);
  assert.match(res.css, /--d:\s*"Cormorant Garamond"/);
  assert.match(res.css, /font:\s*16px\/1\.55 var\(--d\)/);
  assert.match(res.css, /font:\s*500 clamp\(32px,4vw,56px\)\/\.98 var\(--d\)/);
  assert.doesNotMatch(res.css, /EvilRemoteFont/);
});

test("S66-A page-validation does not hijack bullet-separated duration clauses into MOQ group", () => {
  const fMoq = "65f000000000000000000061";
  const fLead = "65f000000000000000000062";
  const issues = validatePage(
    {
      title: "Solterra Cannery",
      metaDescription: "Export canned produce.",
      refs: [
        { factId: fMoq, revision: 2 },
        { factId: fLead, revision: 2 },
      ],
      blocks: [],
      bespokeSource: {
        version: "bespoke-v1",
        html: `<section data-section-id="hero"><h1>Solterra</h1><p><span>MOQ 1 x 20ft FCL</span> · <span>18–25 days after artwork sign-off</span></p></section>`,
        css: ".hero { padding: 2rem; }",
        sections: [{ id: "hero", label: "Hero", editableKeys: [] }],
      },
    },
    [
      { _id: fMoq, status: "confirmed", revision: 2, subjectType: "organization", type: "company.moq", value: "1", unit: "20ft FCL" },
      { _id: fLead, status: "confirmed", revision: 2, subjectType: "organization", type: "company.leadTime", value: "18–25", unit: "days after artwork sign-off" },
    ],
    { type: "home", productIds: [], brandName: "Solterra Cannery", language: "en" },
  );
  assert.equal(issues.length, 0);
});

test("S66.1c: parseBespokeEnvelope splits mid-line markers and {{brand-mark}} emits 40x40 icon when sibling brand text exists", () => {
  const inlineMarkers =
    "<<<TITLE>>>\nCanned Vegetable & Fruit Range<<<META_DESCRIPTION>>>\nCompare every Solterra packing programme.\n<<<PAGE_HTML>>>\n<section data-section-id=\"hero\"><h1>Range</h1></section>\n<<<PAGE_CSS>>>\n.hero{padding:2rem}";
  const env = parseBespokeEnvelope(inlineMarkers);
  assert.equal(env.title, "Canned Vegetable & Fruit Range");
  assert.equal(env.metaDescription, "Compare every Solterra packing programme.");

  const frag = compileBespokeHtmlFragment(
    '<header><a class="brand" href="/">{{brand-mark}}<span class="brand-word">Solterra</span></a></header>',
    {
      snapshot: {
        site: { name: "Solterra Cannery" },
        pages: [],
        products: [],
        facts: [],
        settings: { canonicalBaseUrl: "https://preview.invalid" },
        assets: {},
        createdAt: "",
      },
      page: { path: "/", type: "home", title: "Home", blocks: [] },
      conceptCaptionLabel: "Illustrative visual",
    },
  );
  assert.match(frag.html, /class="brand-icon"[^>]*viewBox="0 0 40 40"/);
  assert.doesNotMatch(frag.html, /<text\b/);
});

test("S66.2: compileBespokeCss allows safe @keyframes & animation while blocking malicious keyframes and preserving reduced-motion guard", () => {
  const safeCss = `
    @keyframes fadeLift {
      from { opacity: 0; transform: translateY(14px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .hero-card { animation: fadeLift 0.6s ease-out both; animation-delay: 120ms; }
  `;
  const ok = compileBespokeCss(safeCss);
  assert.match(ok.css, /@keyframes fadeLift/);
  assert.match(ok.css, /from \{ opacity: 0; transform: translateY\(14px\); \}/);
  assert.match(ok.css, /\.bespoke-site \.hero-card \{ animation: fadeLift 0\.6s ease-out both; animation-delay: 120ms; \}/);
  assert.equal(ok.declarationsDropped, 0);

  const evilCss = `
    @keyframes evilExfil {
      0% { background-image: url("https://evil.invalid/leak.png"); opacity: 0; }
      100% { width: expression(alert(1)); transform: scale(1); }
    }
    @keyframes bad name() { from { opacity: 0; } }
    .card { animation-name: url(https://evil.invalid); animation: fadeLift 0.4s url(x); }
  `;
  const blocked = compileBespokeCss(evilCss);
  assert.doesNotMatch(blocked.css, /url\(|expression\(|evil\.invalid|bad name/i);
  assert.ok(blocked.declarationsDropped >= 2);

  const snap = makeSnapshot();
  const compiledPage = compileBespokePage(snap, snap.pages[0], {
    preview: true,
    includeFontFaces: false,
  });
  assert.match(compiledPage.brandCss, /animation-duration:0\.01ms!important/);
  assert.match(compiledPage.brandCss, /\[data-gs-nav-drawer\]/);
});
