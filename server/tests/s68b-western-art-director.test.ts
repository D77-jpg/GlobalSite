import assert from "node:assert/strict";
import test from "node:test";
import {
  bespokeUnitPrompt,
  loadBespokeDesignRules,
  parseBespokeAgentOutput,
  selectHomeMovementsForSite,
} from "../src/services/agents/bespoke-prompts";
import { buildImagePrompt } from "../src/services/image-studio.service";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

function makeRun(overrides: Partial<AgentRunDoc["inputSnapshot"]["site"]> = {}): AgentRunDoc {
  return {
    _id: "68b000000000000000000099" as any,
    organizationId: "68b000000000000000000088" as any,
    kind: "site.agent",
    siteId: "68b000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "68b000000000000000000066" as any,
    requestKey: "req-s68b",
    requestHash: "hash-s68b",
    inputSummary: { siteName: "Test Brand", pages: 2, products: 1, confirmedFacts: 1 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "68b000000000000000000077",
        name: "Valkyrie Foundry",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["United States", "Germany"],
        language: "en",
        brandColor: "#D97706",
        productIds: ["68b000000000000000000021"],
        businessBrief: "Commercial OEM free-weight foundry producing competition steel kettlebells and bumper plates.",
        plan: {
          nodes: [
            { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
            { key: "equipment", path: "/equipment", title: "Equipment", type: "category", parentKey: "home", productId: null, keywords: [], intent: "source" },
            { key: "contact", path: "/contact", title: "Contact", type: "contact", parentKey: "home", productId: null, keywords: [], intent: "source" },
          ],
          keywords: [],
          clusters: [],
        },
        revision: 1,
        planRevision: 1,
        ...overrides,
      },
      products: [
        {
          id: "68b000000000000000000021",
          name: "Competition Steel Kettlebell",
          category: "Free Weights",
          assetIds: ["68b000000000000000000001"],
          revision: 1,
        },
      ],
      facts: [
        {
          id: "68b000000000000000000011",
          subjectType: "company",
          subjectId: null,
          type: "company.capacity",
          value: "18,000",
          unit: "metric tons / year",
          status: "confirmed",
          revision: 1,
        },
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
}

test("S68-B: bespoke-design constitution purges Swiss/Aesop hardcoded reference bias and 60px H1 cap", () => {
  const rules = loadBespokeDesignRules();
  assert.doesNotMatch(rules, /Vestre|Aesop|Formlabs|h1\s*<=\s*60px/i);
  assert.match(rules, /PHOTO-TO-CANVAS HARMONY/i);
  assert.match(rules, /KILL THE AI SWISS\/DEVELOPER TEMPLATE/i);
  assert.match(rules, /NEVER fabricate fictional client names/i);
});

test("S68-B: selectHomeMovementsForSite harmonizes primary polarity to real widescreen photo photometry while flipping alternate", () => {
  const darkGym = selectHomeMovementsForSite({
    id: "site-1",
    name: "Valkyrie Foundry",
    businessBrief: "Commercial OEM free-weights foundry.",
    mediaPhotometry: [
      {
        assetId: "a1",
        width: 1536,
        height: 1024,
        aspectRatio: 1.5,
        orientation: "widescreen",
        visualTone: "dark-moody",
        leftSideTone: "dark-left",
        avgLuminance: 42,
      },
    ],
  });
  assert.equal(darkGym.primary.polarity, "dark");
  assert.equal(darkGym.primary.id, "full-bleed-atmospheric-power");
  assert.equal(darkGym.alternate.polarity, "light");

  const brightClinic = selectHomeMovementsForSite({
    id: "site-2",
    name: "Aurelia Diagnostics",
    businessBrief: "Dental CBCT & intraoral imaging systems.",
    mediaPhotometry: [
      {
        assetId: "a2",
        width: 1536,
        height: 1024,
        aspectRatio: 1.5,
        orientation: "widescreen",
        visualTone: "bright-clean",
        leftSideTone: "bright-left",
        avgLuminance: 224,
      },
    ],
  });
  assert.equal(brightClinic.primary.polarity, "light");
  assert.equal(brightClinic.primary.id, "luminous-clinical-pure-white");
  assert.equal(brightClinic.alternate.polarity, "dark");

  const warmAtelier = selectHomeMovementsForSite({
    id: "site-3",
    name: "Korsholm Atelier",
    businessBrief: "Architectural outdoor hospitality furniture.",
    mediaPhotometry: [
      {
        assetId: "a3",
        width: 1536,
        height: 1024,
        aspectRatio: 1.5,
        orientation: "widescreen",
        visualTone: "warm-natural",
        leftSideTone: "mid-left",
        avgLuminance: 158,
      },
    ],
  });
  assert.equal(warmAtelier.primary.polarity, "light");
  assert.equal(warmAtelier.primary.id, "sunlit-architectural-editorial");
  assert.equal(warmAtelier.alternate.polarity, "dark");
});

test("S68-B: bespokeUnitPrompt switches cleanly between vectorized emblem lockup vs pure sculpted typographic wordmark and forwards photometry", () => {
  const run = makeRun();
  const baseUnit: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    node: run.inputSnapshot.site.plan!.nodes[0],
    status: "pending",
    attempts: 1,
    output: null,
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    history: [],
    mediaPhotometry: [
      {
        assetId: "68b000000000000000000001",
        width: 1536,
        height: 1024,
        aspectRatio: 1.5,
        orientation: "widescreen",
        visualTone: "dark-moody",
        leftSideTone: "dark-left",
        avgLuminance: 40,
      },
    ],
  };

  // Without vectorEmblem or logoId -> instructs pure architectural typographic wordmark (NO cheap icon!)
  const typoPrompt = bespokeUnitPrompt(run, baseUnit);
  assert.match(typoPrompt.system, /PURE ARCHITECTURAL TYPOGRAPHIC WORDMARK/);
  assert.match(typoPrompt.system, /MEASURED PHOTOGRAPHY PHOTOMETRY/);
  assert.equal((typoPrompt.input as any).hasVectorEmblem, false);
  assert.equal((typoPrompt.input as any).mediaPhotometry.length, 1);

  // With server-vectorized emblem -> instructs {{brand-mark}} paired with display font & persists vectorEmblem on parsed designSystem
  const emblem = {
    viewBox: "0 0 256 256" as const,
    pathD: "M30 30 L226 30 L128 226 Z",
    concept: "Forged chevron mark",
  };
  const emblemUnit: AgentStepUnit = { ...baseUnit, vectorEmblem: emblem };
  const emblemPrompt = bespokeUnitPrompt(run, emblemUnit);
  assert.match(emblemPrompt.system, /\{\{brand-mark\}\}/);
  assert.equal((emblemPrompt.input as any).hasVectorEmblem, true);

  const envelope = `
<<<TITLE>>>
Valkyrie Foundry
<<<META_DESCRIPTION>>>
Commercial OEM free-weights at 18,000 metric tons / year.
<<<DESIGN_MANIFESTO>>>
Obsidian full-bleed architectural strength flagship with monumental Archivo display typography.
<<<LIGHTING_MOOD>>>
cinematic-dark
<<<BRAND_CSS>>>
:root { --bg: #0A0B0D; --ink: #F4F5F6; --accent: #D97706; }
body { background: var(--bg); color: var(--ink); font-family: "Barlow", sans-serif; }
<<<HEADER_HTML>>>
<header><a class="brand" href="/">{{brand-mark}}<span class="brand-word">Valkyrie Foundry</span></a><button type="button" data-gs-nav-toggle aria-expanded="false" aria-controls="mobile-nav">Menu</button><div id="mobile-nav" data-gs-nav-drawer hidden><button type="button" data-gs-nav-close>x</button><nav><a href="/equipment">Equipment</a></nav></div></header>
<<<FOOTER_HTML>>>
<footer><p>Valkyrie Foundry</p></footer>
<<<PAGE_HTML>>>
<section data-section-id="hero"><img src="asset://68b000000000000000000001" fetchpriority="high" alt="Gym floor"><h1>Forged for commercial floors</h1><p>Annual output {{fact:68b000000000000000000011}}.</p></section>
<section data-section-id="rfq"><div data-gs-inquiry-mount="true"></div></section>
<<<PAGE_CSS>>>
.hero { min-height: 94svh; }
`;
  const parsed = parseBespokeAgentOutput({ rawEnvelope: envelope }, run, emblemUnit);
  assert.equal(parsed.compilerErrors.length, 0);
  assert.deepEqual(parsed.bespokeDesignSystem?.vectorEmblem, emblem);
});

test("S68-B: buildImagePrompt honors pure symbol-ONLY monochrome logo prompt without contradictory text instruction", () => {
  const sym = buildImagePrompt({
    composition: "logo",
    subject: "Minimalist forged V-chevron emblem symbol ONLY, ZERO text",
  });
  assert.match(sym, /STRICTLY zero text, zero letters, zero words/);
  assert.doesNotMatch(sym, /exact brand name given/);

  const legacy = buildImagePrompt({
    composition: "logo",
    subject: "Aurelia wordmark",
  });
  assert.match(legacy, /exact brand name given/);
});
