import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  block,
  composition as compositionInput,
  pageInput,
} from "../src/validators/sites.validator";
import {
  renderStaticPage,
  pageLayout,
  type Snapshot,
} from "../src/services/static-template.service";
import { mime } from "../src/services/cloudflare-pages.service";
import { buildStatic } from "../src/services/static-builder.service";
import { renderB2BBlock } from "../src/services/b2b-template.service";
import { sectionClasses } from "../src/services/section-design.service";
import { validatePage } from "../src/services/page-validation.service";
import {
  creativeDesignSchema,
  compileEditorialLayout,
  compileCreativeDesign,
  enforceAccessibleTokens,
  contrastRatio,
} from "../src/services/creative-compiler.service";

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
const design = {
  purpose: "process",
  frame: "split",
  ratio: "landscape",
  fit: "cover",
  focus: "center",
  density: "comfortable",
} as const;
const factId = "1234567890abcdef12345678";
const refs = [{ factId, revision: 3 }];
const evidence = {
  id: factId,
  status: "confirmed",
  revision: 3,
  subjectType: "organization",
  type: "company.capabilities",
  value: "Precision machining, Cutting depth 12 mm, Optical inspection",
};
const item = {
  title: "Machining",
  body: "Precision machining",
  assetId: null,
  alt: "",
  href: null,
  refs,
};
const base = {
  key: "machining",
  heading: "Machining",
  body: "Precision machining",
  alt: "",
  assetId: null,
  refs,
  faq: [],
  table: null,
};
const blocks = [
  block.parse({
    ...base,
    key: "processes",
    type: "capability-tabs",
    design: { ...design, gridRatio: "sticky-split", surfaceStyle: "hairline" },
    items: [item, { ...item, title: "Inspection", body: "Optical inspection" }],
  }),
  block.parse({
    ...base,
    key: "feature",
    type: "editorial-feature",
    design: {
      ...design,
      gridRatio: "asymmetric-7-5",
      surfaceStyle: "frameless",
      mediaTreatment: "editorial-caption",
    },
    items: [item],
  }),
  block.parse({
    ...base,
    key: "depth",
    type: "engineering-diagram",
    design: { ...design, gridRatio: "balanced", surfaceStyle: "tonal-band" },
    table: {
      columns: ["Process", "Depth"],
      rows: [["Cutting depth", "12 mm"]],
    },
    items: [item],
  }),
];
function editorial(): Snapshot {
  const s = sample();
  s.site.designDirection = {
    composition: {
      ...composition,
      pack: "precision",
      headerBehavior: "transparent-overlay",
      rhythmCadence: "airy-gallery",
      surfaceStyle: "soft-card",
    },
  };
  s.pages[0].blocks = structuredClone(blocks);
  return s;
}

test("S65-A DSL maps only approved surfaces, grids, media and composition options", () => {
  for (const surfaceStyle of [
    "frameless",
    "hairline",
    "soft-card",
    "tonal-band",
  ]) {
    for (const gridRatio of [
      "balanced",
      "asymmetric-7-5",
      "asymmetric-5-7",
      "asymmetric-8-4",
      "editorial-narrow",
      "full-bleed",
      "sticky-split",
    ]) {
      for (const mediaTreatment of [
        "bleed",
        "inset",
        "editorial-caption",
        "studio-clean",
      ]) {
        const classes = sectionClasses({
          ...design,
          surfaceStyle,
          gridRatio,
          mediaTreatment,
        });
        assert(
          classes.endsWith(
            " surface-" +
              surfaceStyle +
              " grid-" +
              gridRatio +
              " media-tx-" +
              mediaTreatment,
          ),
        );
      }
    }
    for (const headerBehavior of ["solid", "transparent-overlay"]) {
      for (const rhythmCadence of [
        "airy-gallery",
        "balanced-editorial",
        "dense-engineering",
      ]) {
        assert(
          compositionInput.safeParse({
            ...composition,
            surfaceStyle,
            headerBehavior,
            rhythmCadence,
          }).success,
        );
      }
    }
  }
  assert.equal(
    sectionClasses({ ...design, gridRatio: 'split" onload="bad' }),
    "",
  );
  assert(
    !compositionInput.safeParse({ ...composition, headerBehavior: "script" })
      .success,
  );
  assert(
    !block.safeParse({ ...blocks[2], body: "<svg onload='bad()'/>" }).success,
  );
  assert(!block.safeParse({ ...blocks[2], svg: "<path/>" }).success);
  assert(!block.safeParse({ ...blocks[2], table: null, items: [] }).success);
  assert(!block.safeParse({ ...blocks[0], items: [] }).success);
  assert(
    !block.safeParse({ ...blocks[1], items: Array(4).fill(item) }).success,
  );
});

test("S65-A explicit page controls and new blocks opt in independently of a pack", () => {
  const s = sample();
  const p = s.pages[0];
  assert.doesNotMatch(renderStaticPage(s, p), /\bs65\b/);
  p.presentation = {
    ...p.presentation,
    composition: {
      ...composition,
      headerBehavior: "solid",
      rhythmCadence: "dense-engineering",
      surfaceStyle: "hairline",
    },
  };
  assert.match(
    renderStaticPage(s, p),
    /rhythm-dense-engineering surface-hairline header-solid/,
  );
  delete p.presentation.composition;
  p.blocks[0].design = { ...design, gridRatio: "full-bleed" };
  assert.match(renderStaticPage(s, p), /\bs65-home\b/);
  s.site.designDirection = null;
  p.blocks = [{ ...blocks[0], design: undefined }];
  const html = renderStaticPage(s, p);
  assert.match(html, /s65-home rhythm-balanced-editorial/);
  assert.doesNotMatch(html, /<style\b|\sstyle=|<script(?! src=)/);
});

test("S65-A pack-only Arabic pages avoid Latin preloads and unused editorial grids", async () => {
  const s = sample();
  s.site.language = "ar";
  s.site.designDirection = { composition: { ...composition, pack: "precision" } };
  const home = s.pages[0];
  assert.equal(pageLayout(s, home)?.extended, false);
  const { files } = await buildStatic(s);
  const html = Buffer.from(files["index.html"]).toString();
  assert.match(html, /lang="ar" dir="rtl"/);
  assert.doesNotMatch(html, /<link rel="preload"[^>]*as="font"/);
  const css = Buffer.from(files["assets/site.css"]).toString();
  assert.match(css, /Noto Sans Arabic/);
  assert.match(css, /--s65-title-home:/);
  assert.doesNotMatch(css, /grid-sticky-split/);
  home.blocks = structuredClone(blocks);
  assert.equal(pageLayout(s, home)?.extended, true);
});

test("S65-A native panels, editorial captions and static SVG retain X-Ray anchors and escape text", () => {
  const s = editorial(),
    home = s.pages[0];
  home.blocks[1].assetId = "photo";
  home.blocks[1].alt = 'Precision & "detail"';
  s.assets.photo = { path: "/assets/photo.webp", width: 800, height: 600 };
  const html = renderStaticPage(s, home, { canvas: true });
  for (const b of blocks) {
    assert(html.includes('id="block-' + b.key + '"'));
    for (const field of ["heading", "body"])
      assert(
        html.includes('data-canvas-field="block:' + b.key + ":" + field + '"'),
      );
  }
  assert.match(html, /data-canvas-field="block:feature:image"/);
  assert.match(
    html,
    /<figcaption>Precision &amp; &quot;detail&quot;<\/figcaption>/,
  );
  assert.match(html, /<details open><summary>Machining<\/summary>/);
  assert.match(html, /<details><summary>Inspection<\/summary>/);
  assert.match(
    html,
    /<svg [^>]*role="img"[^>]*>.*<circle[^>]*>.*12 mm.*<\/svg>/s,
  );
  assert.match(
    html,
    /s65-home rhythm-airy-gallery surface-soft-card header-transparent-overlay/,
  );
  const malicious = renderB2BBlock(s, home, {
    ...blocks[2],
    table: null,
    items: [
      {
        ...item,
        title: "</text><script>bad()</script>",
        body: "<svg/>",
        href: "javascript:bad()",
      },
    ],
  })!;
  assert.doesNotMatch(
    malicious,
    /<script|javascript:|<svg\/>|foreignObject|<style|\sstyle=/i,
  );
  assert.match(malicious, /&lt;svg\/&gt;/);
  const longCode = "MICROMETER-12345678901234567890";
  const longDiagram = renderB2BBlock(s, home, {
    ...blocks[2],
    table: null,
    items: [{ ...item, body: longCode }],
  })!;
  assert(longDiagram.includes("<dd>" + longCode + "</dd>"));
  assert.doesNotMatch(longDiagram, /MICROMETER-\d+…/);
});

test("S65-A block, item, diagram and caption claims require current, scoped confirmed evidence", () => {
  const data = pageInput.parse({
    title: "Capabilities",
    metaDescription: "Explore our processes.",
    refs: [],
    blocks,
  });
  const ctx = {
    type: "home",
    productIds: [],
    allowDemoFacts: true,
    identifiers: ["AX-999"],
  };
  const issues = (page = data) => validatePage(page, [evidence], ctx);
  assert.deepEqual(issues(), []);
  for (const [i, b] of data.blocks.entries()) {
    for (const field of ["heading", "body", "alt"] as const) {
      const copy = structuredClone(data);
      copy.blocks[i][field] += " 999 mm";
      assert(
        issues(copy).some((v) => v.field === "blocks." + b.key + "." + field),
      );
    }
    const copy = structuredClone(data);
    copy.blocks[i].items![0].refs = [];
    assert(
      issues(copy).some(
        (v) =>
          v.field === "blocks." + b.key + ".items.0" &&
          v.code === "UNSOURCED_DETAIL",
      ),
    );
    const missing = structuredClone(data);
    missing.blocks[i].refs = [];
    assert(
      issues(missing).some(
        (v) => v.blockKey === b.key && v.code === "UNSOURCED_DETAIL",
      ),
    );
  }
  const altered = structuredClone(data);
  altered.blocks[2].table!.rows[0][1] = "78 mm";
  altered.blocks[2].table!.columns[0] = "AX-999";
  altered.blocks[1].body = "Unrelated claims about titanium welding";
  const blocked = issues(altered);
  for (const field of ["depth.table.1", "depth.table.0", "feature.body"])
    assert(
      blocked.some((v) => v.field === "blocks." + field),
      field,
    );
  for (const change of [
    { revision: 4 },
    { status: "candidate" },
    { demoOnly: true },
  ])
    assert(
      validatePage(data, [{ ...evidence, ...change }], ctx).some(
        (v) => v.code === "FACT_REFERENCE_STALE",
      ),
    );
  assert(
    validatePage(
      data,
      [{ ...evidence, subjectType: "product", subjectId: "other" }],
      ctx,
    ).some((v) => v.code === "FACT_SUBJECT_MISMATCH"),
  );
});

test("S65-A AA palette fallback covers every gray and bounds both type scales", () => {
  for (let i = 0; i < 256; i++) {
    const gray = "#" + i.toString(16).padStart(2, "0").repeat(3);
    const creative = creativeDesignSchema.parse({
      version: "creative-v1",
      conceptName: "Grid",
      moodSummary: "Gray palette",
      tokens: {
        bgCanvas: gray,
        bgSurface: gray,
        bgContrast: gray,
        inkPrimary: gray,
        inkSecondary: gray,
        inkOnContrast: gray,
        accent: gray,
        accentInk: gray,
        hairline: gray,
        displayFont: "inter",
        bodyFont: "inter",
      },
    });
    if (i === 127) {
      const compiled = compileCreativeDesign({
        ...creative,
        bespokeCss: '.s65-section{--s65-title:80rem;--sheet-ink:#999999;--tracks:300vw;gap:1rem;background:url(x)}.s65-copy::after{content:"500 kg"}',
      });
      assert(compiled);
      assert.match(compiled.css, /gap: 1rem/);
      assert.doesNotMatch(compiled.css, /80rem|--sheet-ink|300vw|url\(|500 kg/);
    }
    const { tokens } = enforceAccessibleTokens(creative.tokens);
    for (const ink of [
      tokens.inkPrimary,
      tokens.inkSecondary,
      tokens.inkOnContrast,
      tokens.accentInk,
    ])
      assert(contrastRatio(ink, gray) >= 4.5, gray + " " + ink);
    const layout = compileEditorialLayout(
      "airy-gallery",
      "red;}body{background:url(x)",
      creative,
    );
    const surface = layout.css.match(/--s65-on-surface:(#[a-f0-9]{6})/i)![1];
    assert(contrastRatio(surface, gray) >= 4.5);
    assert.doesNotMatch(layout.css, /url\(|background:/i);
  }
  for (const rhythm of [
    "airy-gallery",
    "balanced-editorial",
    "dense-engineering",
  ]) {
    const { css } = compileEditorialLayout(rhythm, "#777777", null);
    for (const [type, limit] of [
      ["home", 3.6],
      ["inner", 2.85],
    ] as const) {
      const size = css.split("--s65-title-" + type + ":")[1].split(";")[0];
      assert(Number(size.match(/, ([\d.]+)rem\)$/)![1]) <= limit);
    }
  }
});

test("S65-A Astro emits external CSS and structured data with no inline style or script", async () => {
  const s = editorial();
  s.pages.push({
    ...structuredClone(s.pages[0]),
    path: "/process/",
    type: "about",
    title: "Process",
  });
  const { files } = await buildStatic(s);
  const css = Buffer.from(files["assets/site.css"]).toString();
  assert.match(css, /\.grid-sticky-split\s*\{[^}]*--tracks:\s*4fr 8fr/);
  assert.match(css, /\.grid-editorial-narrow\s*\{[^}]*max-width:\s*48rem !important/);
  assert.match(css, /\.grid-full-bleed:not\(\.hero\)\s*\{[^}]*width:\s*100cqi/);
  for (const surface of ["frameless", "hairline", "soft-card", "tonal-band"]) {
    assert(css.includes("section.surface-" + surface));
  }
  assert.equal(css.match(/--s65-title-home:/g)?.length, 1);
  assert.doesNotMatch(css, /hyphens:\s*auto/i);
  for (const path of ["index.html", "process/index.html"]) {
    const html = Buffer.from(files[path]).toString();
    assert.match(html, path === "index.html" ? /s65-home/ : /s65-inner/);
    assert.doesNotMatch(
      html,
      /<style\b|\sstyle\s*=|<script(?! (?:src="\/assets\/inquiry\.js" defer|defer src="\/assets\/storefront-interact\.js")><\/script>)|\son\w+=/i,
    );
    const schema = html.match(
      /href="\/(assets\/schema-[a-f0-9]+\.jsonld)"/,
    )![1];
    assert.match(mime(schema), /^application\/ld\+json/);
    const graph = JSON.parse(Buffer.from(files[schema]).toString());
    assert(Array.isArray(graph) && graph.length > 0);
    assert(
      graph.every(
        (node) => node["@context"] === "https://schema.org" && node["@type"],
      ),
    );
    assert.match(html, /block-engineering-diagram/);
  }
});

test("S65-A legacy HTML and site.css match pre-change build bytes without pack or v2 fields", async () => {
  // Generated with this exact fixture before S65-A, main 3347793.
  const sha = (v: string | Uint8Array) =>
    createHash("sha256").update(v).digest("hex");
  const s = sample();
  const { files } = await buildStatic(s);
  const html =
    "33a9ad65f4c8e10ea42c54daa1efefe929bced213db82d4f90cf90e5687f1ff8";
  assert.equal(sha(renderStaticPage(s, s.pages[0])), html);
  assert.equal(sha(files["index.html"]), html);
  // The legacy minifier collapses consecutive LF, but not CRLF, blank lines.
  // Select the pinned digest from the source checkout, never from the output.
  const source = await readFile(
    path.resolve(__dirname, "../builder/site.css"),
    "utf8",
  );
  const expectedCss = source.includes("\r\n")
    ? "612e5db5f2740787b17a8c96b60431861c876f6f57de4f54d4230e66991a227a"
    : "af6100ebc2fcbe173818effbcf17221c52f6c6bca372cf92da20aef993fc3c48";
  assert.equal(sha(files["assets/site.css"]), expectedCss);
  s.site.designDirection = null;
  assert.equal(
    sha(renderStaticPage(s, s.pages[0])),
    "63b0717de3673fd37e82bf7d052115348df414b729aec8a7fed6cfe6b6e768c3",
  );
});
