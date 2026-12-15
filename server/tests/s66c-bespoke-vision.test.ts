import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyBespokeSectionPatches,
  extractSectionSnippet,
  localBespokePolish,
  parseBespokePatchEnvelope,
  replaceSectionSnippet,
  selectBespokePatchTargets,
  shouldRollbackBespokePatch,
} from "../src/services/agents/bespoke-patch.service";
import type { Aesthetics } from "../src/services/creative-critique.service";
import type { Snapshot } from "../src/services/static-template.service";
import type {
  AgentCaptureData,
  AgentSnapshotFact,
  PageInput,
} from "../src/services/agents/types";

const ASSET_ID = "660000000000000000000001";
const FACT_ID = "660000000000000000000011";

function sampleBespokePage(): PageInput {
  return {
    title: "Nordkapp Seating",
    metaDescription: "Architectural aluminum seating for public spaces.",
    refs: [{ factId: FACT_ID, revision: 1 }],
    blocks: [],
    bespokeSource: {
      version: "bespoke-v1",
      html: [
        `<section data-section-id="hero" class="nk-hero"><div class="inner"><h1>Architectural Seating</h1><p>MOQ <span data-fact-ref="${FACT_ID}:1">{{fact:${FACT_ID}}}</span>.</p><img src="asset://${ASSET_ID}" alt="Bench" /></div></section>`,
        `<section data-section-id="craft" class="nk-craft"><h2>Material Craft</h2><p>Powder-coated marine aluminum built for outdoor longevity.</p></section>`,
        `<section data-section-id="rfq" class="nk-rfq"><div data-gs-inquiry-mount="true"></div></section>`,
      ].join("\n"),
      css: `.nk-hero { padding: 6rem 2rem; } .nk-craft { padding: 4rem 2rem; }`,
      sections: [
        { id: "hero", label: "Hero", role: "hero" },
        { id: "craft", label: "Craft", role: "section" },
        { id: "rfq", label: "RFQ", role: "inquiry" },
      ],
    },
  };
}

function sampleFacts(): AgentSnapshotFact[] {
  return [
    {
      id: FACT_ID,
      subjectType: "organization",
      subjectId: null,
      type: "company.moq",
      value: "10",
      unit: "units",
      status: "confirmed",
      revision: 1,
    },
  ];
}

function sampleSnapshot(page: PageInput): Snapshot {
  return {
    site: {
      id: "660000000000000000000077",
      name: "Nordkapp",
      renderMode: "bespoke",
      language: "en",
      brandColor: "#14532d",
      bespokeDesignSystem: {
        version: "bespoke-v1",
        designManifesto: "Nordic daylight minimalism.",
        brandCss: ":root { --ink: #111; --bg: #faf9f5; }",
        headerHtml: "<header><a href='/'>{{brand-mark}}</a></header>",
        footerHtml: "<footer><p>Nordkapp</p></footer>",
      },
    },
    pages: [{ path: "/", type: "home", title: page.title, blocks: [], bespokeSource: page.bespokeSource }],
    products: [],
    facts: sampleFacts().map((f) => ({
      id: f.id,
      type: f.type,
      value: f.value,
      unit: f.unit,
      status: f.status,
      revision: f.revision,
    })),
    settings: { canonicalBaseUrl: "https://review.invalid" },
    assets: { [ASSET_ID]: { path: "/assets/" + ASSET_ID, width: 1200, height: 800 } },
    createdAt: "2026-12-15T00:00:00Z",
  };
}

function makeCapture(opts: {
  overflowPx?: number;
  brokenImages?: number;
  ctaVisible?: boolean;
}): AgentCaptureData {
  const ov = opts.overflowPx ?? 0;
  const br = opts.brokenImages ?? 0;
  const cta = opts.ctaVisible ?? true;
  return {
    artifactKey: "art-1",
    metrics: [
      { width: 375, overflow: ov > 0, brokenImages: br },
      { width: 768, overflow: false, brokenImages: 0 },
      { width: 1440, overflow: false, brokenImages: 0 },
    ],
    guardrails: [
      {
        label: "desktop",
        width: 1440,
        height: 900,
        horizontalOverflowPx: 0,
        heroHeightPx: 720,
        heroImgHeightPx: 500,
        ctaVisibleAboveFold: cta,
        trustBarHasEllipsis: false,
        emptyQuoteBarVisible: false,
        previewInvalidInFooter: false,
        maxSectionPaddingPx: 80,
        navLinkWrapped: false,
        brokenImages: 0,
      },
      {
        label: "mobile",
        width: 390,
        height: 844,
        horizontalOverflowPx: ov,
        heroHeightPx: 620,
        heroImgHeightPx: 320,
        ctaVisibleAboveFold: cta,
        trustBarHasEllipsis: false,
        emptyQuoteBarVisible: false,
        previewInvalidInFooter: false,
        maxSectionPaddingPx: 64,
        navLinkWrapped: false,
        brokenImages: br,
      },
    ],
  };
}

test("S66-C: AST section snippet extraction & replacement touches ONLY targeted section", () => {
  const page = sampleBespokePage();
  const originalHtml = page.bespokeSource!.html;
  const craftBefore = extractSectionSnippet(originalHtml, "craft")!.html;
  const rfqBefore = extractSectionSnippet(originalHtml, "rfq")!.html;

  const updated = replaceSectionSnippet(
    originalHtml,
    "hero",
    `<section data-section-id="hero" class="nk-hero nk-tight"><div class="inner"><h1>Refined Architectural Seating</h1><img src="asset://${ASSET_ID}" alt="Bench" /></div></section>`,
  );
  assert.ok(updated);
  assert.ok(updated.includes("Refined Architectural Seating"));
  assert.equal(extractSectionSnippet(updated, "craft")!.html, craftBefore);
  assert.equal(extractSectionSnippet(updated, "rfq")!.html, rfqBefore);
});

test("S66-C: parseBespokePatchEnvelope caps at 2 sections per round", () => {
  const raw = [
    "<<<PATCH_SECTION:hero>>>",
    '<section data-section-id="hero"><h1>One</h1></section>',
    "<<<PATCH_SECTION:craft>>>",
    '<section data-section-id="craft"><h2>Two</h2></section>',
    "<<<PATCH_SECTION:rfq>>>",
    '<section data-section-id="rfq"><h2>Three Ignored</h2></section>',
    "<<<PATCH_CSS>>>",
    ".nk-hero { padding: 3rem 2rem; }",
  ].join("\n");
  const parsed = parseBespokePatchEnvelope(raw);
  assert.deepEqual(Object.keys(parsed.sections), ["hero", "craft"]);
  assert.ok(parsed.patchCss.includes("padding: 3rem 2rem"));
});

test("S66-C: applyBespokeSectionPatches accepts safe patch and rejects unauthorized section, XSS, CSS url(), and unsourced numbers", () => {
  const page = sampleBespokePage();
  const snap = sampleSnapshot(page);
  const facts = sampleFacts();
  const ctx = {
    type: "home",
    brandName: "Nordkapp",
    language: "en",
    paths: ["/"],
    productIds: [],
  };

  // 1. Valid surgical patch on hero only
  const goodRaw = `
<<<PATCH_SECTION:hero>>>
<section data-section-id="hero" class="nk-hero"><div class="inner"><h1>Sculpted Nordic Seating</h1><p>Minimum order <span data-fact-ref="${FACT_ID}:1">{{fact:${FACT_ID}}}</span>.</p><img src="asset://${ASSET_ID}" alt="Bench" /></div></section>
<<<PATCH_CSS>>>
.nk-hero { padding: 3.5rem 2rem; }
`;
  const okRes = applyBespokeSectionPatches(page, { rawEnvelope: goodRaw }, ["hero"], snap, facts, ctx);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.deepEqual(okRes.patchedSections, ["hero"]);
    assert.ok(okRes.page.bespokeSource!.html.includes("Sculpted Nordic Seating"));
    // Unrelated craft section untouched
    assert.ok(okRes.page.bespokeSource!.html.includes("Powder-coated marine aluminum"));
  }

  // 2. Unauthorized section target rejected
  const unallowedRaw = `<<<PATCH_SECTION:craft>>>\n<section data-section-id="craft"><h2>Changed</h2></section>`;
  const r2 = applyBespokeSectionPatches(page, unallowedRaw, ["hero"], snap, facts, ctx);
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.ok(r2.reason.startsWith("UNALLOWED_SECTION:"));

  // 3. XSS payload rejected by Dual-AST compiler
  const xssRaw = `<<<PATCH_SECTION:hero>>>\n<section data-section-id="hero"><script>alert(1)</script><h1>Bad</h1></section>`;
  const r3 = applyBespokeSectionPatches(page, xssRaw, ["hero"], snap, facts, ctx);
  assert.equal(r3.ok, false);
  if (!r3.ok) assert.ok(r3.reason.startsWith("COMPILER_ERROR:"));

  // 4. Unsafe CSS url() rejected
  const badCssRaw = `<<<PATCH_CSS>>>\n.nk-hero { background-image: url(https://evil.invalid/x.png); }`;
  const r4 = applyBespokeSectionPatches(page, badCssRaw, ["hero"], snap, facts, ctx);
  assert.equal(r4.ok, false);
  if (!r4.ok) assert.ok(r4.reason.startsWith("CSS_REJECTED:"));

  // 5. Unsourced number rejected by fact validation
  const badFactRaw = `<<<PATCH_SECTION:hero>>>\n<section data-section-id="hero"><h1>Hero</h1><p>Backed by 25 years warranty and 9000 tons capacity.</p></section>`;
  const r5 = applyBespokeSectionPatches(page, badFactRaw, ["hero"], snap, facts, ctx);
  assert.equal(r5.ok, false);
  if (!r5.ok) assert.ok(r5.reason.startsWith("VALIDATION_ERROR:"));
});

test("S66-C: shouldRollbackBespokePatch rolls back regressions and approves improvements", () => {
  const before = makeCapture({ overflowPx: 12, brokenImages: 0, ctaVisible: true });
  const improved = makeCapture({ overflowPx: 0, brokenImages: 0, ctaVisible: true });
  const worseOverflow = makeCapture({ overflowPx: 28, brokenImages: 0, ctaVisible: true });
  const lostCta = makeCapture({ overflowPx: 0, brokenImages: 0, ctaVisible: false });
  const brokenImg = makeCapture({ overflowPx: 0, brokenImages: 1, ctaVisible: true });

  assert.equal(shouldRollbackBespokePatch(before, improved, 76, 88), false);
  assert.equal(shouldRollbackBespokePatch(before, worseOverflow), true);
  assert.equal(shouldRollbackBespokePatch(before, lostCta), true);
  assert.equal(shouldRollbackBespokePatch(before, brokenImg), true);
  assert.equal(shouldRollbackBespokePatch(before, improved, 88, 80), true);
});

test("S66-C: selectBespokePatchTargets & localBespokePolish enforce 2-section / 2-round bounds", () => {
  const page = sampleBespokePage();
  const card: Aesthetics = {
    scores: { brand: 80, hero: 70, typography: 75, surfaces: 82, imagery: 84, mobile: 72 },
    total: 77,
    corrections: [
      { dimension: "hero", target: "hero", action: "framing", severity: "error", instruction: "Tighten hero" },
      { dimension: "typography", target: "craft", action: "spacing", severity: "warning", instruction: "Adjust rhythm" },
      { dimension: "mobile", target: "rfq", action: "spacing", severity: "warning", instruction: "Ignored 3rd" },
    ],
  };
  const targets = selectBespokePatchTargets(page, card);
  assert.deepEqual(targets, ["hero", "craft"]);

  const overflowCap = makeCapture({ overflowPx: 18 });
  const r1 = localBespokePolish(page, overflowCap, 1);
  assert.ok(r1?.bespokeSource?.css.includes("s66-guard-1"));
  const r2 = localBespokePolish(r1!, overflowCap, 2);
  assert.ok(r2?.bespokeSource?.css.includes("s66-guard-2"));
  const r3 = localBespokePolish(r2!, overflowCap, 3);
  assert.equal(r3, null);
});
