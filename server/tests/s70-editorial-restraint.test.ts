import assert from "node:assert/strict";
import test from "node:test";
import { discoverLocalFontStacks } from "../src/services/creative-compiler.service";
import {
  compileBespokeHtmlFragment,
  extractBespokeValidationSegments,
} from "../src/services/bespoke-compiler.service";
import { buildImagePrompt } from "../src/services/image-studio.service";
import {
  bespokeUnitPrompt,
  loadBespokeDesignRules,
} from "../src/services/agents/bespoke-prompts";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

test("S70: self-hosted foundry includes Instrument Sans and Light (300) Western weights", () => {
  const { faces, families } = discoverLocalFontStacks();
  assert.ok(families.has("instrument sans"));
  const hasWeight = (fam: string, w: number) =>
    faces.some((f) => f.family.toLowerCase() === fam && f.weight === w);
  assert.ok(hasWeight("instrument sans", 400));
  assert.ok(hasWeight("instrument sans", 500));
  assert.ok(hasWeight("manrope", 300));
  assert.ok(hasWeight("dm sans", 300));
  assert.ok(hasWeight("plus jakarta sans", 300));
  assert.ok(hasWeight("space grotesk", 300));
  assert.ok(hasWeight("space grotesk", 400));
  assert.ok(hasWeight("cormorant garamond", 300));
  assert.ok(hasWeight("archivo", 300));
  assert.ok(hasWeight("archivo", 500));
});

test("S70: buildImagePrompt produces Hasselblad editorial photography and strips sci-fi waveforms & people for non-instrument brands", () => {
  const gymHero = buildImagePrompt({
    composition: "campaign",
    lightingMood: "cinematic-dark",
    heroLayout: "split",
    subject: "Quiet architectural concrete strength studio with a single competition steel kettlebell",
  });
  assert.match(gymHero, /Hasselblad medium-format/i);
  assert.match(gymHero, /Strictly no people, no human faces or hands, no posing models/i);
  assert.match(gymHero, /no neon LED strips/i);
  assert.doesNotMatch(gymHero, /Original illustrative brand imagery/i);
  assert.doesNotMatch(gymHero, /luminous waveform/i);

  // Instrument/optical subject still permits non-textual status glow
  const analyzerHero = buildImagePrompt({
    composition: "campaign",
    lightingMood: "clinical-bright",
    subject: "Benchtop optical diagnostic analyzer in cleanroom",
  });
  assert.match(analyzerHero, /Abstract non-textual luminous waveform/i);
});

test("S70: Western restraint constitution bans 800/900 uppercase headlines and demotes auto_your_brand placeholder assets", () => {
  const rules = loadBespokeDesignRules();
  assert.match(rules, /NEVER set `font-weight: 800` or `900` on `h1`, `h2`, or `h3`/i);
  assert.match(rules, /NEVER apply `text-transform: uppercase` to `h1`, `h2`, or `h3`/i);
  assert.match(rules, /RESTRAINED ARCHITECTURAL PALETTE/i);

  const blankAsset = "700000000000000000000001";
  const yourLogoAsset = "700000000000000000000002";
  const run = {
    _id: "700000000000000000000099" as any,
    organizationId: "700000000000000000000088" as any,
    kind: "site.agent",
    siteId: "700000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "700000000000000000000066" as any,
    requestKey: "req-s70",
    requestHash: "hash-s70",
    inputSummary: { siteName: "Valkyrie Foundry", pages: 2, products: 1, confirmedFacts: 0 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "700000000000000000000077",
        name: "Valkyrie Foundry",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["Germany"],
        language: "en",
        brandColor: "#D97706",
        productIds: ["700000000000000000000021"],
        businessBrief: "Commercial OEM free-weights foundry.",
        plan: {
          nodes: [
            { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
            { key: "contact", path: "/contact", title: "Contact", type: "contact", parentKey: "home", productId: null, keywords: [], intent: "source" },
          ],
          keywords: [],
          clusters: [],
        },
        revision: 1,
        planRevision: 1,
      },
      products: [
        {
          id: "700000000000000000000021",
          name: "Competition Steel Kettlebell",
          category: "Free Weights",
          assetIds: [yourLogoAsset, blankAsset],
          revision: 1,
        },
      ],
      facts: [],
      pendingTypes: [],
    },
    steps: [],
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    createdAt: new Date("2026-12-25T00:00:00Z"),
    updatedAt: new Date("2026-12-25T00:00:00Z"),
  } as unknown as AgentRunDoc;

  const unit: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    status: "running",
    attempts: 1,
    node: run.inputSnapshot.site.plan!.nodes[0] as any,
    mediaPhotometry: [
      {
        assetId: yourLogoAsset,
        width: 1024,
        height: 1024,
        aspectRatio: 1,
        orientation: "square",
        visualTone: "bright-clean",
        leftSideTone: "bright-left",
        avgLuminance: 220,
        purifyStatus: "purified",
        purifyMode: "auto_your_brand",
      },
      {
        assetId: blankAsset,
        width: 1200,
        height: 1200,
        aspectRatio: 1,
        orientation: "square",
        visualTone: "dark-moody",
        leftSideTone: "dark-left",
        avgLuminance: 42,
        purifyStatus: "purified",
        purifyMode: "auto_blank_oem",
      },
    ],
  };

  const prompt = bespokeUnitPrompt(run, unit);
  assert.equal((prompt.input as any).availableAssetIds[0], blankAsset);
  assert.match(prompt.system, /NO PLACEHOLDER-TEXT HERO\/FEATURE CARDS/i);
  assert.match(prompt.system, /NEVER 800\/900, NEVER text-transform:uppercase on h1\/h2\/h3/i);
});

test("S70: extractBespokeValidationSegments exempts data-gs-pin labels and standalone 01-09 step markers while keeping real numbers", () => {
  const html = `
    <section data-section-id="anatomy" data-gs-hotspots>
      <button type="button" data-gs-pin="0" data-gs-x="30" data-gs-y="40">01</button>
      <button type="button" data-gs-pin="1" data-gs-x="60" data-gs-y="50">2</button>
      <div><span>03</span><h3>Steel Core</h3><p>Rated for 500 kg commercial drops.</p></div>
    </section>
  `;
  const segs = extractBespokeValidationSegments(html, new Map());
  const anatomy = segs.find((s) => s.sectionId === "anatomy");
  assert.ok(anatomy);
  assert.doesNotMatch(anatomy.text, /\b01\b|\b03\b|\b2\b/);
  assert.match(anatomy.text, /500 kg/);
});

test("S70: bespokeUnitPrompt scopes product detail page facts to company + target product only", () => {
  const prodA = "7000000000000000000000a1";
  const prodB = "7000000000000000000000b2";
  const run = {
    _id: "700000000000000000000099" as any,
    organizationId: "700000000000000000000088" as any,
    kind: "site.agent",
    siteId: "700000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "700000000000000000000066" as any,
    requestKey: "req-s70-prod",
    requestHash: "hash-s70-prod",
    inputSummary: { siteName: "Valkyrie Foundry", pages: 2, products: 2, confirmedFacts: 3 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "700000000000000000000077",
        name: "Valkyrie Foundry",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["Germany"],
        language: "en",
        brandColor: "#D97706",
        productIds: [prodA, prodB],
        businessBrief: "Commercial OEM free-weights foundry.",
        plan: {
          nodes: [
            { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
            { key: "kb", path: "/kettlebells/comp", title: "Kettlebell", type: "product", parentKey: "home", productId: prodA, keywords: [], intent: "source" },
          ],
          keywords: [],
          clusters: [],
        },
        revision: 1,
        planRevision: 1,
      },
      products: [
        { id: prodA, name: "Kettlebell", category: "Free Weights", assetIds: [], revision: 1 },
        { id: prodB, name: "Bumper Plate", category: "Free Weights", assetIds: [], revision: 1 },
      ],
      facts: [
        { id: "7000000000000000000000f1", subjectType: "company", subjectId: null, type: "company.founded", value: "2011", status: "confirmed", revision: 1 },
        { id: "7000000000000000000000f2", subjectType: "product", subjectId: prodA, type: "product.moq", value: "100", unit: "pcs", status: "confirmed", revision: 1 },
        { id: "7000000000000000000000f3", subjectType: "product", subjectId: prodB, type: "product.moq", value: "3000", unit: "kg", status: "confirmed", revision: 1 },
      ],
      pendingTypes: [],
    },
    steps: [],
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    createdAt: new Date("2026-12-25T00:00:00Z"),
    updatedAt: new Date("2026-12-25T00:00:00Z"),
  } as unknown as AgentRunDoc;

  const built = bespokeUnitPrompt(run, {
    key: "primary-detail",
    directionKey: "primary",
    pageKind: "detail",
    status: "running",
    attempts: 1,
    node: run.inputSnapshot.site.plan!.nodes[1] as any,
  });
  const factIds = ((built.input as any).facts as Array<{ id: string }>).map((f) => f.id);
  assert.deepEqual(factIds, [
    "7000000000000000000000f1",
    "7000000000000000000000f2",
  ]);
});

test("S70: compileBespokeHtmlFragment deduplicates trailing unit repeated immediately after {{fact:<id>}}", () => {
  const fid = "7000000000000000000000f9";
  const res = compileBespokeHtmlFragment(
    `<p>Warranty: {{fact:${fid}}} years commercial structural warranty.</p>`,
    {
      snapshot: {
        site: { id: "s", name: "Valkyrie", language: "en", renderMode: "bespoke" },
        pages: [],
        products: [],
        facts: [
          {
            id: fid,
            type: "company.warranty",
            value: "5",
            unit: "years commercial structural warranty",
            revision: 1,
          },
        ],
        assets: {},
        settings: { canonicalBaseUrl: "https://valkyrie.invalid" },
        createdAt: "",
      } as any,
      page: { id: "p", path: "/", title: "Home", type: "home", blocks: [] } as any,
      conceptCaptionLabel: "Illustrative visual",
    },
  );
  assert.equal(res.errors.length, 0);
  assert.match(res.html, /5 years commercial structural warranty<\/span>\./);
  assert.doesNotMatch(res.html, /warranty\s+years commercial/i);
});
