import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  compileBespokeHtmlFragment,
  compileBespokePage,
} from "../src/services/bespoke-compiler.service";
import {
  compileBespokeCss,
  discoverLocalFontStacks,
} from "../src/services/creative-compiler.service";
import { vectorizeMonochromeLogo } from "../src/services/logo-vectorizer.service";
import { analyzeImageBufferPhotometry } from "../src/services/media-photometry.service";
import {
  compileBrandIconSvg,
  compileFaviconSvg,
  compileVectorEmblemSvg,
  vectorEmblemSpecSchema,
} from "../src/services/svg-logo-compiler.service";
import type { Snapshot } from "../src/services/static-template.service";

test("S68-A: expanded self-hosted Western OFL foundry exposes all 16 font families and passes CSS compiler", () => {
  const { faces, families } = discoverLocalFontStacks();
  assert.ok(faces.length >= 50, `Expected >= 50 self-hosted font faces, got ${faces.length}`);
  for (const expected of [
    "oswald",
    "syne",
    "archivo",
    "outfit",
    "dm sans",
    "manrope",
    "playfair display",
    "instrument serif",
    "inter",
    "barlow",
    "cormorant garamond",
    "jetbrains mono",
  ]) {
    assert.ok(families.has(expected), `Missing self-hosted font family: ${expected}`);
  }

  const compiled = compileBespokeCss(`
    :root { --accent: #D97706; }
    h1 { font-family: "Instrument Serif", Georgia, serif; text-wrap: balance; }
    h2 { font-family: "Archivo", sans-serif; border-bottom-color: var(--accent); border-left-color: #111111; }
    body { font-family: "DM Sans", "Manrope", sans-serif; }
    .power { font-family: "Oswald", "Syne", sans-serif; }
    .med { font-family: "Outfit", sans-serif; }
    .lux { font-family: "Playfair Display", Georgia, serif; }
  `);
  assert.equal(compiled.declarationsDropped, 0, `Unexpected dropped CSS: ${compiled.warnings.join("; ")}`);
  assert.match(compiled.css, /"Instrument Serif"/);
  assert.match(compiled.css, /"DM Sans"/);
  assert.match(compiled.css, /border-bottom-color:\s*var\(--accent\)/);
  assert.match(compiled.css, /border-left-color:\s*#111111/);
});

test("S68-A: monochrome logo vectorizer traces concentric ring + chevron into crisp evenodd SVG path", async () => {
  const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="#ffffff"/>
    <circle cx="256" cy="256" r="180" fill="none" stroke="#000000" stroke-width="44"/>
    <polygon points="160,180 256,340 352,180 306,180 256,266 206,180" fill="#000000"/>
  </svg>`;
  const pngBuf = await sharp(Buffer.from(svgSource)).png().toBuffer();

  const traced = await vectorizeMonochromeLogo(pngBuf);
  assert.ok(traced, "Expected valid vectorized emblem");
  assert.equal(traced.viewBox, "0 0 256 256");
  assert.ok(traced.loopCount >= 2, `Expected >= 2 contour loops (ring + hole/chevron), got ${traced.loopCount}`);
  assert.equal(vectorEmblemSpecSchema.safeParse({ viewBox: traced.viewBox, pathD: traced.pathD }).success, true);

  const svgHtml = compileVectorEmblemSvg({ viewBox: traced.viewBox, pathD: traced.pathD });
  assert.ok(svgHtml);
  assert.match(svgHtml, /class="brand-icon gs-brand-emblem"/);
  assert.match(svgHtml, /fill="currentColor" fill-rule="evenodd"/);

  const fav = compileFaviconSvg(null, "#0B1724", true, { viewBox: traced.viewBox, pathD: traced.pathD });
  assert.match(fav, /viewBox="0 0 256 256"/);
  assert.match(fav, /fill-rule="evenodd"/);

  // Reject malicious path injection
  assert.equal(
    vectorEmblemSpecSchema.safeParse({
      viewBox: "0 0 256 256",
      pathD: 'M0 0"><script>alert(1)</script>',
    }).success,
    false,
  );

  // Fallback icon must no longer emit the legacy box+line+circle camera icon
  const fallback = compileBrandIconSvg(null, { expanded: true });
  assert.match(fallback, /viewBox="0 0 40 40"/);
  assert.doesNotMatch(fallback, /<circle cx="20" cy="23"/);
});

test("S68-A: bespoke compiler detects nested brand text wrappers, renders vectorEmblem, and accepts img fetchpriority", () => {
  const vec = {
    viewBox: "0 0 256 256" as const,
    pathD: "M40 40 L216 40 L216 216 L40 216 Z M88 88 L168 88 L168 168 L88 168 Z",
    concept: "Architectural frame mark",
  };
  const snap: Snapshot = {
    site: {
      id: "68a000000000000000000001",
      name: "Valkyrie Foundry",
      renderMode: "bespoke",
      language: "en",
      brandColor: "#D97706",
      logoId: null,
      bespokeDesignSystem: {
        version: "bespoke-v1",
        designManifesto: "Obsidian architectural foundry with sculpted display authority.",
        brandCss: `.brand { display: inline-flex; align-items: center; gap: 12px; }`,
        headerHtml: `<header><a class="brand" href="/"><span class="mark">{{brand-mark}}</span><span class="copy"><span>VALKYRIE FOUNDRY</span></span></a></header>`,
        footerHtml: `<footer><p>Valkyrie Foundry</p></footer>`,
        vectorEmblem: vec,
      },
    },
    pages: [
      {
        path: "/",
        type: "home",
        title: "Valkyrie Foundry",
        blocks: [],
        bespokeSource: {
          version: "bespoke-v1",
          html: `<section data-section-id="hero"><img src="asset://68a000000000000000000002" alt="Gym hero" fetchpriority="high" loading="eager" /><h1>Forged</h1></section>`,
          css: `.hero { min-height: 92svh; }`,
          sections: [],
        },
      },
    ],
    products: [],
    facts: [],
    settings: { canonicalBaseUrl: "https://valkyrie.invalid" },
    assets: {
      "68a000000000000000000002": { path: "/assets/hero.jpg", width: 1536, height: 1024 },
    },
    createdAt: "",
  };

  const compiled = compileBespokePage(snap, snap.pages[0], { preview: true, includeFontFaces: false });
  assert.equal(compiled.errors.length, 0, `Unexpected errors: ${JSON.stringify(compiled.errors)}`);
  assert.match(compiled.html, /class="brand-icon gs-brand-emblem"/);
  assert.doesNotMatch(compiled.html, /class="brand-wordmark"/, "Must NOT duplicate brand wordmark when nested sibling text exists");
  assert.match(compiled.html, /fetchpriority="high"/);

  // Also ensure direct fragment check without vectorEmblem does not duplicate text for nested spans
  const frag = compileBespokeHtmlFragment(
    '<header><a class="brand" href="/"><span class="m">{{brand-mark}}</span><span class="t"><strong>Aurelia</strong></span></a></header>',
    {
      snapshot: snap,
      page: snap.pages[0],
      conceptCaptionLabel: "Illustrative visual",
    },
  );
  assert.match(frag.html, /class="brand-icon"/);
  assert.doesNotMatch(frag.html, /class="brand-wordmark"/);
});

test("S68-A: analyzeImageBufferPhotometry classifies dark-moody, bright-clean, and warm-natural photos accurately", async () => {
  const darkBuf = await sharp({
    create: { width: 1600, height: 900, channels: 3, background: { r: 18, g: 20, b: 24 } },
  }).jpeg().toBuffer();
  const brightBuf = await sharp({
    create: { width: 1600, height: 900, channels: 3, background: { r: 245, g: 248, b: 252 } },
  }).jpeg().toBuffer();
  const warmBuf = await sharp({
    create: { width: 1024, height: 1024, channels: 3, background: { r: 168, g: 148, b: 124 } },
  }).jpeg().toBuffer();

  const d = await analyzeImageBufferPhotometry("id-dark", darkBuf);
  assert.equal(d.visualTone, "dark-moody");
  assert.equal(d.leftSideTone, "dark-left");
  assert.equal(d.orientation, "widescreen");

  const b = await analyzeImageBufferPhotometry("id-bright", brightBuf);
  assert.equal(b.visualTone, "bright-clean");
  assert.equal(b.leftSideTone, "bright-left");
  assert.equal(b.orientation, "widescreen");

  const w = await analyzeImageBufferPhotometry("id-warm", warmBuf);
  assert.equal(w.visualTone, "warm-natural");
  assert.equal(w.orientation, "square");
});
