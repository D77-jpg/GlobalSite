import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  brandMarkSpecSchema,
  compileBrandWordmarkSvg,
  compileFaviconSvg,
} from "../src/services/svg-logo-compiler.service";
import { wordmarkSvg, faviconSvg } from "../src/services/brand-mark.service";
import {
  creativeDesignSchema,
  compileCreativeDesign,
  contrastRatio,
  lightingMoodSchema,
} from "../src/services/creative-compiler.service";
import {
  renderStaticPage,
  type Snapshot,
} from "../src/services/static-template.service";
import { buildStatic } from "../src/services/static-builder.service";
import {
  buildImagePrompt,
  imageBrief,
} from "../src/services/image-studio.service";
import {
  buildVisualAnchor,
  productForSlot,
  planImageSlots,
} from "../src/services/agents/auto-images";
import type {
  AgentSnapshotFact,
  AgentInputSnapshot,
  AgentStepUnit,
} from "../src/services/agents/types";
import { normalizeNullableAxes } from "../src/services/agents/validation";
import type { PageInput } from "../src/validators/sites.validator";
const composition = {
  version: "v1",
  typography: "technical",
  palette: "graphite",
  navigation: "capabilities",
  productLayout: "rows",
} as const;
function sample(): Snapshot {
  return {
    site: {
      name: "Alto Works",
      templateId: "machinery",
      language: "en",
      brandColor: "#165648",
      buyerProfile: { businessModel: "wholesale" },
      designDirection: { composition },
    },
    pages: [
      {
        type: "home",
        path: "/",
        title: "Precision machining",
        metaDescription: "Explore machining processes and inspection.",
        presentation: { primaryActionTarget: "inquiry" },
        blocks: [
          {
            key: "methods",
            type: "text",
            heading: "Machining",
            body: "Discuss your drawing with our team.",
          },
        ],
      },
    ],
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: "https://example.invalid" },
    createdAt: "2026-12-12T00:00:00Z",
  };
}
const mark = brandMarkSpecSchema.parse({
  viewBox: "0 0 40 40",
  concept: "Private twin folded peaks",
  wordmarkCase: "original",
  wordmarkTracking: "tight",
  primitives: [
    { type: "path", d: "M4 32L18 6H25L11 32Z" },
    { type: "polygon", points: "16,32 26,13 36,32 29,32 26,26 23,32" },
  ],
});
const creative = creativeDesignSchema.parse({
  version: "creative-v1",
  conceptName: "Fold",
  moodSummary: "Precision in daylight.",
  lightingMood: "nordic-daylight",
  brandMark: mark,
  tokens: {
    bgCanvas: "#f6f7f9",
    bgSurface: "#ffffff",
    bgContrast: "#101622",
    inkPrimary: "#0f172a",
    inkSecondary: "#475569",
    inkOnContrast: "#ffffff",
    accent: "#0f766e",
    accentInk: "#ffffff",
    hairline: "#ccddee",
    displayFont: "space-grotesk",
    bodyFont: "inter",
  },
});

test("S65-B strict geometry rejects injected attributes, script text, external paints and malformed paths", () => {
  const good = { type: "path", d: "M5 5L20 33L35 5Z" };
  for (const bad of [
    { ...good, onclick: "alert(1)" },
    { ...good, style: "fill:red" },
    { ...good, href: "//evil.invalid" },
    { ...good, fill: "url(#x)" },
    { ...good, strokeWidth: 4 },
    { type: "image", href: "javascript:alert(1)" },
    ...[
      'M7 7"/><script>',
      "M5 5L4 5;alert(1)",
      "M10 10L",
      "L10 10",
      "M5 5,,,L7 8Z",
      "M6 6L20 20Z",
      "M4 4L20 21L22 23Z1",
    ].map((d) => ({ type: "path", d })),
  ]) {
    const invalid = { ...mark, primitives: [good, bad] };
    assert.equal(
      brandMarkSpecSchema.safeParse(invalid).success,
      false,
      JSON.stringify(bad),
    );
    assert.equal(compileBrandWordmarkSvg("Alto", invalid), wordmarkSvg("Alto"));
    assert.equal(compileFaviconSvg(invalid, "#876543"), faviconSvg("#876543"));
  }
  for (const invalid of [
    { viewBox: "0 0 80 80" },
    { accentColor: "#000000;opacity:0" },
    { concept: "<svg/>" },
    { primitives: [] },
    { primitives: Array(7).fill(good) },
  ])
    assert.equal(
      brandMarkSpecSchema.safeParse({ ...mark, ...invalid }).success,
      false,
    );
  const page = {
    presentation: {
      creative: {
        ...creative,
        brandMark: {
          ...mark,
          primitives: [{ ...good, style: "display:none" }],
        },
      },
    },
  };
  const clean = normalizeNullableAxes({ page }) as { page: typeof page };
  assert.equal(clean.page.presentation.creative.brandMark, undefined);
  assert.equal(
    clean.page.presentation.creative.lightingMood,
    "nordic-daylight",
  );
});

test("S65-B strict model responses omit only nullable optional paint fields, API writes stay strict", () => {
  const rectangle = { type: "rect", x: 8, y: 8, width: 24, height: 24 };
  const raw = {
    ...mark,
    viewBox: null,
    accentColor: null,
    primitives: [
      { ...rectangle, fill: null, stroke: null, strokeWidth: null, rx: null },
    ],
  };
  assert.equal(brandMarkSpecSchema.safeParse(raw).success, false);
  const normalized = normalizeNullableAxes({
    page: { presentation: { creative: { ...creative, brandMark: raw } } },
  }) as { page: { presentation: { creative: typeof creative } } };
  assert.deepEqual(
    normalized.page.presentation.creative.brandMark?.primitives,
    [rectangle],
  );
  assert.ok(
    creativeDesignSchema.safeParse(normalized.page.presentation.creative)
      .success,
  );
});

test("S65-B geometry bounds include strokes, radii, relative commands, reflected controls and arc extrema", () => {
  const valid = (p: unknown) =>
    brandMarkSpecSchema.safeParse({ ...mark, primitives: [p] }).success;
  assert.ok(valid({ type: "circle", cx: 20, cy: 20, r: 16 }));
  assert.ok(valid({ type: "rect", x: 4, y: 4, width: 32, height: 32, rx: 4 }));
  assert.ok(
    valid({ type: "line", x1: 5, y1: 5, x2: 35, y2: 35, strokeWidth: 2 }),
  );
  assert.ok(valid({ type: "polygon", points: "4,4 36,4 4,36" }));
  for (const d of [
    "M4 4H36V36H4Z",
    "m5 5l30 0v30z",
    "M10 20A10 10 0 1 1 30 20Z",
    "M6 20Q10 8 18 20T30 20Z",
  ])
    assert.ok(valid({ type: "path", d }), d);
  for (const p of [
    { type: "circle", cx: 20, cy: 20, r: 16, stroke: "currentColor" },
    { type: "circle", cx: 8, cy: 20, r: 5 },
    { type: "rect", x: 5, y: 5, width: 32, height: 16 },
    { type: "line", x1: 4, y1: 4, x2: 36, y2: 36 },
    { type: "polygon", points: "4,5 8,9 38,26" },
    { type: "polygon", points: "4,5 8,9 10,12 7" },
    ...[
      "M5 5l20 0 14 25Z",
      "M5 5H36v32Z",
      "M5 5Q20 40 30 30Z",
      "M6 20Q10 8 30 20T32 20Z",
      "M6 20C10 6 14 8 28 20S30 24 32 26Z",
      "M10 20A20 20 0 1 1 30 20Z",
    ].map((d) => ({ type: "path", d })),
  ])
    assert.equal(valid(p), false, JSON.stringify(p));
});

test("S65-B transparent currentColor wordmark escapes the brand and keeps unscaled glyphs", () => {
  const svg = compileBrandWordmarkSvg("a & <b>", {
    ...mark,
    wordmarkCase: "upper",
    wordmarkTracking: "wide",
  });
  assert.match(svg, /viewBox="0 0 40 40"/);
  assert.match(svg, /letter-spacing="1.8">A &amp; &lt;B&gt;/);
  assert.match(svg, /fill="currentColor"/);
  assert.doesNotMatch(
    svg,
    /script|<style|style=|textLength|lengthAdjust|<rect|<image|<b>|Private twin/i,
  );
  assert.equal(compileBrandWordmarkSvg("Alto", undefined), wordmarkSvg("Alto"));
});

test("S65-B favicon raster at 16px has contrasting strokes on both dark and light backgrounds", async () => {
  for (const bg of ["#ffffff", "#000000"]) {
    const svg = compileFaviconSvg(mark, bg);
    const { data, info } = await sharp(Buffer.from(svg))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 16);
    assert.equal(info.height, 16);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        data[i + 3] === 255 &&
        (bg === "#ffffff" ? data[i] < 100 : data[i] > 155)
      )
        ink++;
    assert.ok(ink >= 30 && ink < 150, "distinct silhouette: " + ink);
  }
});

test("S65-B compiled home identity is shared by inner pages and favicon; uploaded logos take precedence", async () => {
  const s = sample();
  s.site.designDirection!.creative = creative;
  assert.match(
    compileCreativeDesign(creative)!.css,
    /\.brand-wordmark tspan \{ fill: currentColor; text-transform: none;/,
  );
  assert.doesNotMatch(
    compileCreativeDesign({ ...creative, brandMark: undefined })!.css,
    /\.brand-wordmark tspan/,
  );
  s.pages.push({
    ...s.pages[0],
    title: "Who we are",
    path: "/about/",
    type: "about",
  });
  const { files } = await buildStatic(s);
  for (const name of ["index.html", "about/index.html"]) {
    const html = Buffer.from(files[name]).toString();
    assert.equal(html.split("M4 32L18 6H25L11 32Z").length - 1, 2);
    assert.doesNotMatch(html, /Private twin folded peaks/);
  }
  assert.equal(
    Buffer.from(files["favicon.svg"]).toString(),
    compileFaviconSvg(mark, s.site.brandColor),
  );
  s.site.logoId = "custom";
  s.assets.custom = { width: 100, height: 50, path: "/assets/custom.webp" };
  const html = renderStaticPage(s, s.pages[0]);
  assert.match(html, /custom\.webp/);
  assert.doesNotMatch(html, /M4 32L18/);
});

test("S65-B dark canvas never doubles as ink on dark pack headers and footers", () => {
  const dark = {
    ...creative,
    tokens: {
      ...creative.tokens,
      bgCanvas: "#101622",
      bgSurface: "#141923",
      inkPrimary: "#ffffff",
      inkSecondary: "#c0c6cb",
    },
  };
  const css = compileCreativeDesign(dark)!.css;
  for (const [name, background] of [
    ["pp-cream", "#1d1b1a"],
    ["mn-stone", "#101622"],
    ["at-paper", "#101622"],
    ["fl-ink", "#f5f5f5"],
  ]) {
    const colors = [
      ...css.matchAll(new RegExp("--" + name + ": (#[0-9a-f]{6});", "gi")),
    ];
    assert.ok(colors.length >= 2);
    assert.ok(contrastRatio(colors.at(-1)![1], background) >= 4.5, name);
  }
});

test("S65-B six lighting moods and eight hero layouts direct the shot independently and retain text bans", () => {
  const base = {
    subject: "Valve",
    composition: "campaign",
    palette: "obsidian",
    skillId: "industrial-flagship",
  } as const;
  const moods = lightingMoodSchema.options;
  assert.equal(moods.length, 6);
  const cues = [
    /Nordic window/,
    /clinical optical/,
    /Warm gallery/,
    /seamless white/,
    /brushed steel/,
    /Cinematic low-key/,
  ];
  for (const [i, lightingMood] of moods.entries()) {
    for (const composition of ["campaign", "still-life", "detail"] as const) {
      const prompt = buildImagePrompt({
        ...base,
        composition,
        lightingMood,
        heroLayout: "centered-monolith",
      });
      assert.match(prompt, cues[i]);
      assert.match(prompt, /zero letters, zero digits/);
      assert.match(prompt, /watermarks, fake certification/);
      assert.doesNotMatch(prompt, /45%|right third/);
      if (i < 5) assert.doesNotMatch(prompt, /dark|chiaroscuro|basalt/i);
      if (composition === "campaign")
        assert.match(prompt, /Centered sculptural/);
    }
  }
  const editorial = buildImagePrompt({ ...base, heroLayout: "editorial" });
  assert.match(editorial, /environmental portrait.*Nordic window/);
  assert.doesNotMatch(editorial, /45%|chiaroscuro/);
  const layouts = imageBrief.shape.heroLayout.unwrap().options;
  const variants = layouts.map((heroLayout) =>
    buildImagePrompt({ ...base, heroLayout, lightingMood: "nordic-daylight" }),
  );
  assert.equal(new Set(variants).size, 8);
  assert.match(
    variants[layouts.indexOf("editorial")],
    /environmental portrait/,
  );
  assert.doesNotMatch(
    buildImagePrompt({ subject: "Valve", composition: "campaign" }),
    /45%|dark/,
  );
  assert.equal(
    imageBrief.safeParse({ ...base, visualAnchor: "invent a product" }).success,
    false,
  );
});

test("S65-B one deterministic visual anchor per product across hero, linked card, detail and application", () => {
  const p = {
    id: "product-a",
    category: "Valves",
    name: "V",
    revision: 1,
    material: "not-approved",
  };
  const b = { ...p, id: "product-b" };
  const base: AgentSnapshotFact = {
    id: "fact",
    revision: 1,
    type: "product.material",
    value: "316L",
    status: "confirmed",
    subjectType: "product",
    subjectId: p.id,
  };
  const facts = [
    base,
    { ...base, type: "product.finish", value: "satin" },
    { ...base, type: "product.specifications.size", value: "240", unit: "mm" },
    { ...base, value: "secret-a", status: "candidate" },
    { ...base, value: "secret-b", subjectId: b.id },
    { ...base, value: "secret-c", demoOnly: true },
    { ...base, value: "secret-d", type: "product.moq" },
    { ...base, value: "private@example.invalid" },
  ];
  const anchor = buildVisualAnchor(p, facts);
  assert.equal(anchor, buildVisualAnchor(p, [...facts].reverse()));
  assert.match(anchor, /Valves/);
  assert.match(anchor, /316L/);
  assert.match(anchor, /satin/);
  assert.match(anchor, /240 mm/);
  assert.doesNotMatch(anchor, /secret|not-approved|@|product-a/);
  assert.notEqual(anchor, buildVisualAnchor(b, facts));
  const page = {
    title: "Valves",
    blocks: [
      { key: "cards", type: "product-grid", items: [{ href: "/v/" }] },
      { key: "details", type: "gallery", items: [{ title: "Finish" }] },
      { key: "uses", type: "features", items: [{ title: "Flow" }] },
    ],
  } as PageInput;
  const snapshot = {
    site: {
      productIds: [p.id, b.id],
      plan: { nodes: [{ path: "/v/", type: "product", productId: p.id }] },
    },
    products: [b, p],
    facts,
  } as AgentInputSnapshot;
  const slots = planImageSlots(page, {
    max: 5,
    siteName: "Alto",
    productPaths: { "/v/": { name: "V", hasImage: false } },
  });
  assert.equal(slots.length, 4);
  for (const slot of slots) {
    const node =
      slot.kind === "hero"
        ? { type: "home" }
        : { type: "product", productId: slot.kind === "product" ? b.id : p.id };
    const product = productForSlot(
      snapshot,
      { node } as AgentStepUnit,
      page,
      slot,
    );
    assert.equal(product?.id, p.id);
    const prompt = buildImagePrompt({
      ...slot,
      visualAnchor: buildVisualAnchor(product!, facts),
    });
    assert.ok(prompt.includes(anchor));
  }
});

test("S65-B unconfigured non-pack sites retain main HTML, favicon and CSS bytes", async () => {
  const s = sample();
  const sha = (data: string | Uint8Array) =>
    createHash("sha256").update(data).digest("hex");
  const expected =
    "33a9ad65f4c8e10ea42c54daa1efefe929bced213db82d4f90cf90e5687f1ff8";
  assert.equal(sha(renderStaticPage(s, s.pages[0])), expected);
  const { files } = await buildStatic(s);
  assert.equal(sha(files["index.html"]), expected);
  assert.equal(
    Buffer.from(files["favicon.svg"]).toString(),
    faviconSvg(s.site.brandColor),
  );
  const crlf = (
    await fs.readFile(path.resolve(__dirname, "../builder/site.css"), "utf8")
  ).includes("\r\n");
  assert.equal(
    sha(files["assets/site.css"]),
    crlf
      ? "612e5db5f2740787b17a8c96b60431861c876f6f57de4f54d4230e66991a227a"
      : "af6100ebc2fcbe173818effbcf17221c52f6c6bca372cf92da20aef993fc3c48",
  );
  delete s.site.designDirection;
  assert.equal(
    sha(renderStaticPage(s, s.pages[0])),
    "63b0717de3673fd37e82bf7d052115348df414b729aec8a7fed6cfe6b6e768c3",
  );
});
