import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  bespokePageBudget,
  bespokeUnitPrompt,
  isBespokeRun,
  loadBespokeDesignRules,
  parseBespokeAgentOutput,
  selectHomeMovementsForSite,
} from "../src/services/agents/bespoke-prompts";
import { unitPrompt } from "../src/services/agents/prompts";
import {
  prepareBespokeContentPage,
  prepareDesignPage,
  validationFeedback,
} from "../src/services/agents/validation";
import { buildImagePrompt } from "../src/services/image-studio.service";
import { designDirections } from "../src/services/agents/runtime";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

const ASSET_ID = "660000000000000000000001";
const FACT_ID = "660000000000000000000011";
const PROD_ID = "660000000000000000000021";

function makeBespokeRun(overrides: Partial<AgentRunDoc> = {}): AgentRunDoc {
  return {
    _id: "660000000000000000000099" as any,
    organizationId: "660000000000000000000088" as any,
    kind: "site.agent",
    siteId: "660000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "660000000000000000000066" as any,
    requestKey: "req-1",
    requestHash: "hash-1",
    inputSummary: { siteName: "Nordkapp Metal", pages: 2, products: 1, confirmedFacts: 1 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "660000000000000000000077",
        name: "Nordkapp Metal",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["Germany", "Sweden"],
        language: "en",
        brandColor: "#14532d",
        productIds: [PROD_ID],
        businessBrief: "Nordic architectural aluminum seating for public spaces.",
        styleReferenceAssetIds: ["660000000000000000000002"],
        plan: {
          nodes: [
            {
              key: "home",
              path: "/",
              title: "Home",
              type: "home",
              parentKey: null,
              productId: null,
              keywords: ["architectural seating"],
              intent: "source",
            },
            {
              key: "nk-bench",
              path: "/products/nk-bench",
              title: "NK-Bench",
              type: "product",
              parentKey: "home",
              productId: PROD_ID,
              keywords: ["aluminum bench"],
              intent: "source",
            },
          ],
          keywords: [{ term: "architectural seating", intent: "source", cluster: "core" }],
          clusters: [{ key: "core", label: "Core", intent: "source", keywords: ["architectural seating"] }],
        },
        revision: 1,
        planRevision: 1,
      },
      products: [
        {
          id: PROD_ID,
          name: "NK-Bench",
          category: "Seating",
          assetIds: [ASSET_ID],
          revision: 1,
        },
      ],
      facts: [
        {
          id: FACT_ID,
          subjectType: "product",
          subjectId: PROD_ID,
          type: "product.moq",
          value: "12",
          unit: "units",
          status: "confirmed",
          revision: 2,
        },
      ],
      pendingTypes: [],
    },
    steps: [],
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    createdAt: new Date("2026-12-15T00:00:00Z"),
    updatedAt: new Date("2026-12-15T00:00:00Z"),
    ...overrides,
  } as unknown as AgentRunDoc;
}

const VALID_PRIMARY_ENVELOPE = `
<<<TITLE>>>
Nordkapp Metal — Architectural Aluminum Seating
<<<META_DESCRIPTION>>>
Nordic precision seating crafted for civic plazas and transit hubs.
<<<DESIGN_MANIFESTO>>>
Gallery-grade Nordic daylight canvas with hairline grid rules and serif editorial display headings.
<<<LIGHTING_MOOD>>>
nordic-daylight
<<<BRAND_MARK_JSON>>>
{
  "viewBox": "0 0 40 40",
  "concept": "Interlocked aluminum extrusion ribs",
  "wordmarkCase": "upper",
  "wordmarkTracking": "wide",
  "primitives": [
    { "type": "rect", "x": 6, "y": 6, "width": 6, "height": 28, "rx": 1 },
    { "type": "rect", "x": 17, "y": 6, "width": 6, "height": 28, "rx": 1 },
    { "type": "rect", "x": 28, "y": 6, "width": 6, "height": 28, "rx": 1 },
    { "type": "line", "x1": 6, "y1": 20, "x2": 34, "y2": 20, "strokeWidth": 2 },
    { "type": "circle", "cx": 14, "cy": 12, "r": 1.5 },
    { "type": "circle", "cx": 26, "cy": 28, "r": 1.5 },
    { "type": "line", "x1": 12, "y1": 8, "x2": 28, "y2": 32, "strokeWidth": 1.5 }
  ]
}
<<<BRAND_CSS>>>
:root { --bg: #F6F4EE; --ink: #121512; --accent: #14532D; }
body { background: var(--bg); color: var(--ink); font-family: "Inter", sans-serif; }
<<<HEADER_HTML>>>
<header class="nk-header"><a href="/">{{brand-mark}}</a><nav><a href="/products/nk-bench">NK-Bench</a></nav></header>
<<<FOOTER_HTML>>>
<footer class="nk-footer"><p>Nordkapp Metal</p></footer>
<<<PAGE_HTML>>>
<section data-section-id="hero" class="nk-hero">
  <span data-gs-decorative-index="01">01</span>
  <h1 data-editable="hero-h1">Nordic Architectural Seating</h1>
  <p data-editable="hero-lead">Minimum order starts at <span data-fact-ref="${FACT_ID}:2">{{fact:${FACT_ID}}}</span>.</p>
  <img src="asset://${ASSET_ID}" alt="NK-Bench in Nordic daylight" />
</section>
<section data-section-id="rfq" class="nk-rfq">
  <div data-gs-inquiry-mount="true"></div>
</section>
<<<PAGE_CSS>>>
.nk-hero { display: grid; grid-template-columns: 7fr 5fr; gap: 3rem; padding: 4rem 2rem; }
@media (max-width: 768px) { .nk-hero { grid-template-columns: 1fr; } }
`;

test("S66-B: bespokePageBudget sizes lean vs full catalogs dynamically and rules load cleanly", () => {
  const rules = loadBespokeDesignRules();
  assert.ok(rules.includes("<<<PAGE_HTML>>>"));
  assert.ok(rules.includes("asset://<24-hex-id>"));

  const lean = bespokePageBudget(2, 12);
  assert.equal(lean.minPages, 5);
  assert.equal(lean.maxPages, 7);

  const full = bespokePageBudget(8, 40);
  assert.equal(full.minPages, 8);
  assert.equal(full.maxPages, 15);
});

test("S66-B: bespokeUnitPrompt switches on renderMode=bespoke and leaves structured runs untouched", () => {
  const bespokeRun = makeBespokeRun({ step: "design" });
  bespokeRun.inputSnapshot.site.language = "de";
  const unit: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    node: bespokeRun.inputSnapshot.site.plan!.nodes[0],
    status: "pending",
    attempts: 0,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  };

  assert.equal(isBespokeRun(bespokeRun), true);
  const p = unitPrompt(bespokeRun, unit);
  assert.equal((p.input as { bespokeEnvelope?: boolean }).bespokeEnvelope, true);
  assert.ok(p.system.includes('Target native language: "de"'));
  assert.ok(p.system.includes("<<<BRAND_CSS>>>"));

  const structuredRun = makeBespokeRun({ step: "research" });
  structuredRun.inputSnapshot.site.renderMode = "structured";
  assert.equal(isBespokeRun(structuredRun), false);
  const sp = unitPrompt(structuredRun, { ...unit, key: "research" });
  assert.equal((sp.input as { bespokeEnvelope?: boolean }).bespokeEnvelope, undefined);
});

test("S66-B: parseBespokeAgentOutput + prepareDesignPage parses expanded 7-primitive brandMark and enforces distinct directions", () => {
  const run = makeBespokeRun({ step: "design" });
  const homeNode = run.inputSnapshot.site.plan!.nodes[0];
  const detailNode = run.inputSnapshot.site.plan!.nodes[1];

  const primaryHomeUnit: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    node: homeNode,
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  };

  const parsed = parseBespokeAgentOutput({ rawEnvelope: VALID_PRIMARY_ENVELOPE }, run, primaryHomeUnit);
  assert.equal(parsed.compilerErrors.length, 0);
  assert.equal(parsed.lightingMood, "nordic-daylight");
  assert.equal(parsed.bespokeDesignSystem?.brandMark?.primitives.length, 7);
  assert.equal(parsed.page.refs.length, 1);
  assert.equal(parsed.page.refs[0].factId, FACT_ID);

  const preparedPrimary = prepareDesignPage(run, primaryHomeUnit, {
    rawEnvelope: VALID_PRIMARY_ENVELOPE,
  });
  assert.ok(preparedPrimary.bespokeDesignSystem?.brandCss.includes("--bg: #F6F4EE"));

  // Register primary home succeeded on run, then verify alternate cannot clone it
  run.steps = [
    { ...primaryHomeUnit, status: "succeeded", output: preparedPrimary },
    {
      ...primaryHomeUnit,
      key: "primary-detail",
      pageKind: "detail",
      node: detailNode,
      status: "succeeded",
      output: {
        label: "Bespoke Primary Direction",
        rationale: "Detail page",
        page: preparedPrimary.page,
      },
    },
  ];

  const altHomeUnit: AgentStepUnit = {
    ...primaryHomeUnit,
    key: "alternate-home",
    directionKey: "alternate",
  };

  assert.throws(
    () => prepareDesignPage(run, altHomeUnit, { rawEnvelope: VALID_PRIMARY_ENVELOPE }),
    (err: unknown) => {
      assert.ok(err instanceof z.ZodError);
      const fb = validationFeedback(err);
      assert.ok(fb.some((i) => i.qualityCode === "CONTENT_DIRECTIONS_REQUIRED"));
      return true;
    },
  );

  // Distinct alternate passes and flows cleanly through designDirections()
  const altEnvelope = VALID_PRIMARY_ENVELOPE.replace("#F6F4EE", "#0D1014").replace(
    "grid-template-columns: 7fr 5fr",
    "grid-template-columns: 1fr",
  );
  const preparedAlt = prepareDesignPage(run, altHomeUnit, { rawEnvelope: altEnvelope });
  run.steps.push(
    { ...altHomeUnit, status: "succeeded", output: preparedAlt },
    {
      ...altHomeUnit,
      key: "alternate-detail",
      pageKind: "detail",
      node: detailNode,
      status: "succeeded",
      output: {
        label: "Bespoke Alternate Direction",
        rationale: "Alt detail",
        page: preparedAlt.page,
      },
    },
  );
  const dirs = designDirections(run);
  assert.equal(dirs.directions.length, 2);
  assert.ok(dirs.directions[0].bespokeDesignSystem?.brandCss.includes("#F6F4EE"));
  assert.ok(dirs.directions[1].bespokeDesignSystem?.brandCss.includes("#0D1014"));
});

test("S66-B: prepareBespokeContentPage surfaces compiler security errors & unsourced claims for bounded self-repair", () => {
  const run = makeBespokeRun({ step: "content" });
  const detailUnit: AgentStepUnit = {
    key: "nk-bench",
    node: run.inputSnapshot.site.plan!.nodes[1],
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  };

  const xssEnvelope = `
<<<TITLE>>>
NK-Bench Spec
<<<META_DESCRIPTION>>>
Aluminum bench specs.
<<<PAGE_HTML>>>
<section data-section-id="hero"><script>alert(1)</script><h1>NK-Bench</h1></section>
<<<PAGE_CSS>>>
.x { color: red; }
`;
  assert.throws(
    () => prepareBespokeContentPage(run, detailUnit, { rawEnvelope: xssEnvelope }),
    (err: unknown) => {
      assert.ok(err instanceof z.ZodError);
      const fb = validationFeedback(err);
      assert.ok(fb.some((i) => i.qualityCode?.startsWith("BESPOKE_")));
      return true;
    },
  );

  const unsourcedEnvelope = `
<<<TITLE>>>
NK-Bench Spec
<<<META_DESCRIPTION>>>
Aluminum bench specs.
<<<PAGE_HTML>>>
<section data-section-id="hero"><h1>NK-Bench</h1><p>Certified for 999 years with 50000 tons annual capacity.</p></section>
<<<PAGE_CSS>>>
.x { padding: 2rem; }
`;
  assert.throws(
    () => prepareBespokeContentPage(run, detailUnit, { rawEnvelope: unsourcedEnvelope }),
    (err: unknown) => {
      assert.ok(err instanceof z.ZodError);
      const fb = validationFeedback(err);
      assert.ok(
        fb.some(
          (i) =>
            i.qualityCode === "CONTENT_UNSOURCED_NUMBER" &&
            i.offendingToken === "999",
        ),
      );
      return true;
    },
  );
});

test("S66-B: sibling KPI cards without periods and unit-embedded numbers validate cleanly without cross-card bleed", () => {
  const run = makeBespokeRun({ step: "content" });
  run.inputSnapshot.facts = [
    {
      id: "660000000000000000000021",
      subjectType: "company",
      type: "company.founded",
      value: "2008",
      unit: "",
      status: "confirmed",
      revision: 2,
    },
    {
      id: "660000000000000000000022",
      subjectType: "company",
      type: "company.capacity",
      value: "42,000 MT",
      unit: "",
      status: "confirmed",
      revision: 2,
    },
    {
      id: "660000000000000000000023",
      subjectType: "product",
      subjectId: run.inputSnapshot.site.productIds[0],
      type: "product.moq",
      value: "1",
      unit: "20ft FCL",
      status: "confirmed",
      revision: 2,
    },
    {
      id: "660000000000000000000024",
      subjectType: "company",
      type: "company.leadTime",
      value: "18–25",
      unit: "days",
      status: "confirmed",
      revision: 2,
    },
  ];
  const detailUnit: AgentStepUnit = {
    key: "nk-bench",
    node: run.inputSnapshot.site.plan!.nodes[1],
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  };
  const kpiEnvelope = `
<<<TITLE>>>
NK-Bench Specifications
<<<META_DESCRIPTION>>>
Confirmed export terms for NK-Bench.
<<<PAGE_HTML>>>
<section data-section-id="kpis">
  <h2>Export Overview</h2>
  <dl>
    <div><dt>Founded</dt><dd>2008</dd></div>
    <div><dt>Annual Capacity</dt><dd>42,000 MT</dd></div>
    <div><dt>MOQ</dt><dd>1 x 20ft FCL</dd></div>
    <div><dt>Lead Time</dt><dd>18–25 days</dd></div>
  </dl>
  <table>
    <tr><th>MOQ</th><td>1 x 20ft FCL</td></tr>
    <tr><th>Lead Time</th><td>18–25 days</td></tr>
  </table>
</section>
<<<PAGE_CSS>>>
.kpis { padding: 2rem; }
`;
  const page = prepareBespokeContentPage(run, detailUnit, {
    rawEnvelope: kpiEnvelope,
  });
  assert.ok(page.refs.length >= 4);
});

test("S66-B: image prompt keeps strict zero-text guardrail while allowing abstract luminous display glow", () => {
  const prompt = buildImagePrompt({
    composition: "campaign",
    subject: "Benchtop optical analyzer in cleanroom",
    lightingMood: "clinical-bright",
  });
  assert.ok(prompt.includes("Strictly zero text, zero letters, zero digits"));
  assert.ok(prompt.includes("Abstract non-textual luminous waveform"));
});

test("S66.1: bespokeUnitPrompt strips legacy structured brief.sections and assigns distinct spatialChoreography per page role", () => {
  const run = makeBespokeRun({ step: "design" });
  const makeUnit = (
    node: Record<string, unknown>,
    directionKey?: "primary" | "alternate",
  ): AgentStepUnit => ({
    key: String(node.key),
    node: {
      key: String(node.key),
      path: String(node.path),
      title: String(node.title),
      type: String(node.type) as any,
      brief: {
        purpose: "Test role",
        buyerQuestions: ["Q1?"],
        requiredFactTypes: ["company.moq"],
        sections: ["split", "product-grid", "metrics"],
      },
    } as any,
    directionKey,
    pageKind: node.type === "home" ? "home" : "detail",
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  });

  const homePrimary = bespokeUnitPrompt(
    run,
    makeUnit({ key: "home", path: "/", title: "Home", type: "home" }, "primary"),
  );
  const homeAlt = bespokeUnitPrompt(
    run,
    makeUnit({ key: "home", path: "/", title: "Home", type: "home" }, "alternate"),
  );
  const catalog = bespokeUnitPrompt(
    { ...run, step: "content" } as any,
    makeUnit({ key: "products", path: "/products", title: "Catalog", type: "category" }),
  );
  const product = bespokeUnitPrompt(
    { ...run, step: "content" } as any,
    makeUnit({ key: "p1", path: "/products/p1", title: "Product", type: "product" }),
  );
  const faq = bespokeUnitPrompt(
    { ...run, step: "content" } as any,
    makeUnit({ key: "faq", path: "/faq", title: "FAQ", type: "faq" }),
  );

  // Legacy structured sections must never leak into bespoke input
  assert.equal((homePrimary.input.node as any)?.brief?.sections, undefined);

  const archetypes = new Set([
    (homePrimary.input.spatialChoreography as any).roleArchetype,
    (homeAlt.input.spatialChoreography as any).roleArchetype,
    (catalog.input.spatialChoreography as any).roleArchetype,
    (product.input.spatialChoreography as any).roleArchetype,
    (faq.input.spatialChoreography as any).roleArchetype,
  ]);
  assert.equal(archetypes.size, 5, "Expected 5 distinct spatial archetypes across roles");
  assert.match(faq.system, /ZERO <img> hero photos on the FAQ page/);
});

test("S66.1b: multi-clause metaDescription (year + metric tons + ISO 22000 + sample dispatch) passes and missing PAGE_CSS fails BESPOKE_MISSING_PAGE_CSS", () => {
  const baseRun = makeBespokeRun({ step: "content" });
  const run: AgentRunDoc = {
    ...baseRun,
    inputSnapshot: {
      ...baseRun.inputSnapshot,
      facts: [
        ...baseRun.inputSnapshot.facts,
        {
          id: "f40000000000000000000010",
          subjectType: "organization",
          subjectId: null,
          type: "company.founded",
          value: "2008",
          unit: null,
          status: "confirmed",
          revision: 1,
        },
        {
          id: "f40000000000000000000011",
          subjectType: "organization",
          subjectId: null,
          type: "company.capacity",
          value: "42,000",
          unit: "metric tons / year",
          status: "confirmed",
          revision: 1,
        },
        {
          id: "f40000000000000000000012",
          subjectType: "organization",
          subjectId: null,
          type: "company.certifications",
          value: "BRCGS Food Safety Grade AA, IFS Food, HACCP, ISO 22000:2018",
          unit: null,
          status: "confirmed",
          revision: 1,
        },
      ],
    },
  } as any;

  const aboutUnit: AgentStepUnit = {
    key: "about",
    node: {
      key: "about",
      path: "/about",
      title: "About Solterra",
      type: "about",
    } as any,
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
  };

  const validEnvelope = `
<<<TITLE>>>
About NordKlang | Rizhao Production Profile
<<<META_DESCRIPTION>>>
Founded in 2008 in Rizhao, NordKlang packs canned produce at 42,000 metric tons / year production scale under BRCGS Food Safety Grade AA and ISO 22000:2018, with export sample kits available.
<<<PAGE_HTML>>>
<section data-section-id="about-opener">
  <h1>Production Profile</h1>
  <p>Operating in Rizhao since 2008 as a canned produce supplier at 42,000 metric tons / year production scale under ISO 22000:2018.</p>
</section>
<<<PAGE_CSS>>>
.about-opener { padding: 4rem 2rem; }
`;
  const page = prepareBespokeContentPage(run, aboutUnit, { rawEnvelope: validEnvelope });
  assert.ok(page.bespokeSource?.css.includes(".about-opener"));

  const missingCssEnvelope = `
<<<TITLE>>>
About NordKlang
<<<META_DESCRIPTION>>>
Export profile.
<<<PAGE_HTML>>>
<section data-section-id="about-opener"><h1>Profile</h1></section>
`;
  assert.throws(
    () => prepareBespokeContentPage(run, aboutUnit, { rawEnvelope: missingCssEnvelope }),
    (err: any) =>
      Array.isArray(err?.issues) &&
      err.issues.some((i: any) => i.params?.qualityCode === "BESPOKE_MISSING_PAGE_CSS"),
  );
});

test("S66.2: bespoke prompts contain zero canned-food leakage, flip primary/alternate polarity, and require mobile drawer", () => {
  const cncRun = makeBespokeRun({ step: "design" });
  cncRun.inputSnapshot.site.name = "Aether 5-Axis CNC";
  cncRun.inputSnapshot.site.businessBrief =
    "Precision aerospace titanium & PEEK CNC machining factory exporting to Germany and USA.";
  cncRun.inputSnapshot.site.plan!.nodes = [
    { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
    { key: "products", path: "/products", title: "Capabilities", type: "category", parentKey: "home", productId: null, keywords: [], intent: "source" },
    { key: "part", path: "/products/manifold", title: "Titanium Manifold", type: "product", parentKey: "products", productId: PROD_ID, keywords: [], intent: "source" },
    { key: "oem", path: "/oem-custom", title: "OEM Machining", type: "page", parentKey: "home", productId: null, keywords: [], intent: "source" },
    { key: "quality", path: "/quality", title: "Quality & Metrology", type: "certifications", parentKey: "home", productId: null, keywords: [], intent: "source" },
    { key: "contact", path: "/contact", title: "RFQ Desk", type: "contact", parentKey: "home", productId: null, keywords: [], intent: "source" },
  ];

  const leakedIndustryRe = /drained weight|can\/package|retort gate|sensory sample|artwork-to-vessel|retail vs foodservice|label\/can\/carton|espresso\/slate/i;

  for (const node of cncRun.inputSnapshot.site.plan!.nodes) {
    const unit: AgentStepUnit = {
      key: node.key,
      directionKey: node.type === "home" ? "primary" : undefined,
      pageKind: node.type === "home" ? "home" : "detail",
      node,
      status: "pending",
      attempts: 0,
      output: null,
      tokens: 0,
      elapsedMs: 0,
      errorCode: null,
      history: [],
    };
    const prompt = bespokeUnitPrompt(cncRun, unit);
    assert.equal(
      leakedIndustryRe.test(prompt.system),
      false,
      `Canned-food term leaked into ${node.type} prompt`,
    );
    if (node.type === "home") {
      assert.ok(prompt.system.includes("data-gs-nav-toggle"));
      assert.ok(prompt.system.includes("data-gs-nav-drawer"));
      assert.ok(prompt.system.includes("PRIVATE STYLE REFERENCES ATTACHED"));
    }
  }

  const cncPair = selectHomeMovementsForSite({
    id: "site-cnc-1",
    name: "Aether 5-Axis CNC",
    businessBrief: "Precision aerospace CNC machining.",
  });
  assert.notEqual(cncPair.primary.id, cncPair.alternate.id);
  assert.notEqual(cncPair.primary.polarity, cncPair.alternate.polarity);

  const medPair = selectHomeMovementsForSite({
    id: "site-med-2",
    name: "Helios Clinical Instruments",
    businessBrief: "ISO 13485 clinical diagnostic laboratory instruments.",
  });
  assert.equal(medPair.primary.polarity, "light");
  assert.equal(medPair.alternate.polarity, "dark");
});
