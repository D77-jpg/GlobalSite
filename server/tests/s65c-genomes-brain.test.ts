import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as v from "../src/validators/sites.validator";
import { creativeDesignSchema } from "../src/services/creative-compiler.service";
import {
  matchMoodboards,
  tradeLibrarySchema,
  visualLibrarySchema,
  tradeArchetypes,
  visualMovements,
} from "../src/services/moodboard-genome.service";
import {
  inheritArtDirection,
  lockMoodboard,
} from "../src/services/site-composition.service";
import { unitPrompt } from "../src/services/agents/prompts";
import { repetitionFindings } from "../src/services/agents/repetition-guard";
import { measuredFindings } from "../src/services/site-review.service";
import { normalizeNullableAxes } from "../src/services/agents/validation";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

const site = {
  id: "private-site-42",
  name: "Vela CNC",
  templateId: "adaptive",
  targetMarkets: ["France", "Germany"],
  language: "en",
  productIds: [],
  revision: 1,
  planRevision: 1,
};
const products = [
  { name: "Custom CNC parts", category: "Machining", material: "Aluminium" },
];
const pair = matchMoodboards(site, products);
const creative = creativeDesignSchema.parse({
  version: "creative-v1",
  conceptName: "Soft contrast",
  moodSummary: "Satin steel in afternoon light.",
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
  bespokeCss: ".bento-card {border-radius: 2px;}",
  brandMark: {
    concept: "Circular aperture",
    wordmarkCase: "original",
    wordmarkTracking: "normal",
    primitives: [{ type: "circle", cx: 20, cy: 20, r: 10 }],
  },
});
const page = (...bodies: string[]): v.PageInput => ({
  title: "Machining",
  metaDescription: "Review component selection.",
  refs: [],
  presentation: {
    headline: "Machining services",
    navigationLabel: "Components",
    summary: "Discuss your drawing.",
    primaryActionLabel: "Request review",
    visualStyle: "industrial",
    heroLayout: "editorial",
    designNotes: "Private",
    density: "compact",
    composition: {
      version: "v1",
      typography: "technical",
      palette: "graphite",
      navigation: "capabilities",
      productLayout: "rows",
      pack: "precision",
    },
    creative: structuredClone(creative),
  },
  blocks: bodies.map((body, i) => ({
    key: "section-" + i,
    type: "text",
    heading: "",
    body,
    table: null,
    faq: [],
    assetId: null,
    alt: "",
    refs: [],
  })),
});

test("S65-C offline library schemas enforce exact coverage, closed vocabularies and unique ids", () => {
  assert.equal(tradeArchetypes.length, 12);
  assert.equal(visualMovements.length, 10);
  assert.equal(
    tradeLibrarySchema.safeParse(tradeArchetypes.slice(1)).success,
    false,
  );
  assert.equal(
    visualLibrarySchema.safeParse([
      ...visualMovements.slice(1),
      visualMovements[1],
    ]).success,
    false,
  );
  for (const change of [
    { gridRatio: "custom" },
    { lightingMood: "red" },
    { surfaceStyle: "css" },
    { headers: ["classic", "classic"] },
    { asset: "https://example.invalid" },
  ])
    assert.equal(
      visualLibrarySchema.safeParse([
        { ...visualMovements[0], ...change },
        ...visualMovements.slice(1),
      ]).success,
      false,
    );
  assert.equal(
    tradeLibrarySchema.safeParse([
      { ...tradeArchetypes[0], proof: [] },
      ...tradeArchetypes.slice(1),
    ]).success,
    false,
  );
  assert.doesNotMatch(
    JSON.stringify([tradeArchetypes, visualMovements]),
    /https?:|<svg|<script|\.png|\.webp/i,
  );
  const doc = fs.readFileSync(
    path.resolve(__dirname, "../../docs/benchmarks/v0.3-orthogonal-genomes.md"),
    "utf8",
  );
  const rows = doc
    .split("\n")
    .filter(
      (r) =>
        r.startsWith("| ") &&
        r.split("|").length === 8 &&
        tradeArchetypes.some((t) => r.includes(t.id)),
    );
  assert.equal(rows.length, 48);
  assert.equal(new Set(rows.map((r) => r.split("|")[2].trim())).size, 48);
  assert.equal(new Set(rows.map((r) => r.split("|")[1].trim())).size, 12);
  assert.doesNotMatch(doc, /https?:|!\[|<svg|<script/i);
});

test("S65-C product, buyer and structural cues select trade strategy independently of visual style", () => {
  const cases: Record<string, string> = {
    "CNC machined enclosure": "custom-manufacturing",
    "Clinical analyzer": "precision-medical",
    幕墙系统: "architectural-projects",
    "Assembly line": "heavy-lines",
    "Wireless headphones": "consumer-channel",
    "Standard bearings": "standard-components",
    "Polymer film": "materials-packaging",
    "Industrial IoT gateway": "connected-systems",
    "Solar inverter": "energy-grid",
    "Vehicle brakes": "automotive",
    "Woven fabric": "technical-textiles",
    "Coffee machine": "food-cold-chain",
  };
  for (const [name, id] of Object.entries(cases))
    assert.equal(matchMoodboards(site, [{ name }]).trade.id, id, name);
  assert.equal(
    matchMoodboards({ ...site, businessBrief: "OEM tooling and casting" }, [])
      .trade.id,
    "custom-manufacturing",
  );
  assert.equal(
    matchMoodboards(
      {
        ...site,
        buyerProfile: {
          buyerNeeds: ["Hospital diagnostics and clinical calibration"],
        },
      },
      [],
    ).trade.id,
    "precision-medical",
  );
  const ref = {
    url: "https://private.invalid",
    headings: ["confidential heading"],
    structure: {
      navigation: Array(8).fill({ label: "confidential label" }),
      sections: [],
    },
  };
  const withStructure = matchMoodboards(
    { ...site, buyerProfile: { businessModel: "manufacturer" } },
    [],
    [ref],
  );
  assert.equal(withStructure.trade.id, "standard-components");
  assert.doesNotMatch(
    JSON.stringify(withStructure),
    /private.invalid|confidential/,
  );
});

test("S65-C same-industry seeds are stable, distinct and exclude earlier movements", () => {
  assert.deepEqual(pair, matchMoodboards(site, structuredClone(products)));
  const movements = new Set<string>(),
    identities = new Set<string>(),
    layouts = new Set<string>();
  for (let n = 0; n < 200; n++) {
    const result = matchMoodboards(
      { ...site, id: String(n), name: "Company " + n },
      products,
    );
    assert.equal(result.trade.id, pair.trade.id);
    const { primary: a, alternate: b } = result;
    const x = a.artDirection,
      y = b.artDirection;
    movements.add(x.visualMovement);
    identities.add(JSON.stringify([a, b]));
    layouts.add(
      JSON.stringify(
        [a, b].map((p) => [
          p.artDirection.visualMovement,
          p.headerStyle,
          p.heroLayout,
        ]),
      ),
    );
    for (const k of [
      "visualMovement",
      "surfaceStyle",
      "gridRatio",
      "rhythmCadence",
      "lightingMood",
    ] as const)
      assert.notEqual(x[k], y[k], k);
    assert.notEqual(a.heroLayout, b.heroLayout);
    assert.notEqual(a.headerStyle, b.headerStyle);
    assert.notEqual(a.typography, b.typography);
    assert.notEqual(a.palette, b.palette);
    assert.equal(x.tradeArchetype, y.tradeArchetype);
  }
  assert.equal(movements.size, 10);
  assert.equal(identities.size, 200);
  // Count structural variation separately, so changing accentHint alone cannot pass.
  assert.ok(layouts.size >= 180, String(layouts.size));
  assert.notDeepEqual(
    pair.primary,
    matchMoodboards({ ...site, id: "private-site-43" }, products).primary,
  );
  assert.notDeepEqual(
    pair.primary,
    matchMoodboards({ ...site, name: "Vela Forge" }, products).primary,
  );
  const used = [
    pair.primary.artDirection.visualMovement,
    pair.alternate.artDirection.visualMovement,
  ];
  const next = matchMoodboards(site, products, [], used);
  for (const b of [next.primary, next.alternate])
    assert.ok(!used.includes(b.artDirection.visualMovement));
});

test("S65-C selected artDirection, creative tokens, mark and lighting survive 14 distinct page drafts", () => {
  const home = lockMoodboard(page("Home"), pair.primary);
  const identity = home.presentation!;
  assert.equal(
    identity.creative?.lightingMood,
    pair.primary.artDirection.lightingMood,
  );
  assert.equal(
    identity.composition?.surfaceStyle,
    identity.artDirection?.surfaceStyle,
  );
  assert.equal(
    identity.composition?.headerBehavior,
    identity.artDirection?.headerBehavior,
  );
  assert.equal(
    identity.composition?.rhythmCadence,
    identity.artDirection?.rhythmCadence,
  );
  const copy = structuredClone(identity);
  for (let n = 0; n < 14; n++) {
    const draft = page("Local task " + n);
    draft.presentation!.creative!.tokens.accent = "#aaaaaa";
    draft.presentation!.creative!.brandMark = undefined;
    draft.presentation!.heroLayout = n % 2 ? "split" : "panorama";
    draft.presentation!.headline = "Local question " + n;
    draft.presentation!.artDirection = pair.alternate.artDirection;
    const result = inheritArtDirection(draft, identity);
    const p = result.presentation!;
    assert.deepEqual(p.creative, identity.creative);
    assert.deepEqual(p.artDirection, identity.artDirection);
    assert.deepEqual(p.composition, identity.composition);
    assert.equal(p.headline, draft.presentation!.headline);
    assert.equal(p.heroLayout, draft.presentation!.heroLayout);
    assert.deepEqual(result.blocks, draft.blocks);
    assert.ok(v.pageInput.safeParse(result).success);
    p.creative!.tokens.accent = "#aaaaaa";
    assert.deepEqual(identity, copy);
  }
  const old = page("Legacy");
  assert.deepEqual(inheritArtDirection(old, null), old);
  assert.equal(
    v.pageInput.safeParse({
      ...home,
      presentation: {
        ...identity,
        creative: {
          ...creative,
          brandMark: { ...creative.brandMark, style: "script" },
        },
      },
    }).success,
    false,
  );
  const model = normalizeNullableAxes({
    page: {
      presentation: {
        creative: {
          ...creative,
          brandMark: { ...creative.brandMark, accentColor: null },
        },
        artDirection: pair.alternate.artDirection,
      },
    },
  }) as { page: v.PageInput };
  assert.equal(model.page.presentation?.artDirection, undefined);
  assert.deepEqual(model.page.presentation?.creative, creative);
});

test("S65-C dual expert prompt carries only the assigned moodboard and selected private identity", () => {
  const node = { key: "home", type: "home", title: "Home", path: "/" };
  const unit = {
    node,
    pageKind: "home",
    directionKey: "primary",
  } as AgentStepUnit;
  const snapshot = {
    site,
    pages: [],
    products,
    facts: [],
    pendingTypes: [],
    genomes: pair,
  };
  const design = unitPrompt(
    {
      step: "design",
      steps: [unit],
      inputSnapshot: snapshot,
    } as unknown as AgentRunDoc,
    unit,
  );
  assert.match(design.system, /15 years/);
  assert.match(design.system, /international brand UI/);
  assert.deepEqual(design.input.moodboard, pair.primary);
  assert.doesNotMatch(JSON.stringify(design.input.moodboard), /private-site/);
  const identity = lockMoodboard(page("Intro"), pair.alternate).presentation;
  const draft = { node: { ...node, type: "about" } } as AgentStepUnit;
  const content = unitPrompt(
    {
      step: "content",
      steps: [draft],
      inputSnapshot: {
        ...snapshot,
        site: { ...site, designDirection: identity },
      },
    } as unknown as AgentRunDoc,
    draft,
  );
  assert.deepEqual(
    content.input.selectedDesignDirection?.creative,
    identity?.creative,
  );
  assert.deepEqual(
    content.input.selectedDesignDirection?.artDirection,
    identity?.artDirection,
  );
  assert.deepEqual(content.input.tradeStrategy.proof, pair.trade.proof);
  assert.match(content.input.persuasionSlots!.products, /model/);
  assert.doesNotMatch(
    JSON.stringify(content.input.outputSchema),
    /artDirection|brandMark|creative-v1/,
  );
});

test("S65-C counts claims once per block across metrics, specification cells, FAQs and prose", () => {
  const draft = page("Capacity reaches 1,000 units.", "", "", "One reference");
  draft.blocks[1].items = [
    {
      title: "Output",
      body: "1000 units",
      alt: "",
      assetId: null,
      href: null,
      refs: [],
    },
  ];
  draft.blocks[2].table = {
    columns: ["Output"],
    rows: [["１０００ units"], ["1000 units"]],
  };
  draft.blocks[3].faq = [
    { question: "How many?", answer: "1000 units.", detail: "1000 units." },
  ];
  const measured = measuredFindings([], draft);
  assert.equal(measured.length, 1);
  assert.equal(measured[0].blockKey, "section-1");
  assert.equal(measured[0].severity, "warning");
  assert.equal(measured[0].code, "repetition");
  assert.match(measured[0].recommendation, /1000 unit.*4 sections/);
  assert.ok(measured[0].recommendation.length <= 500);
  for (const value of [
    "符合条件时交期为15天",
    "ISO 9001",
    "±0.25 mm",
    "MOQ: 300",
  ]) {
    const claims = repetitionFindings(page(value, value, value));
    assert.ok(
      claims.some((f) => f.recommendation.startsWith("Numeric claim")),
      value,
    );
  }
});

test("S65-C detects repeated sentence frames and excludes SKU, unrelated units and required placeholders", () => {
  const text = "Each line is engineered to meet your specific";
  const draft = page(
    text + " assembly needs.",
    text + " cutting schedule.",
    text + " process requirements.",
  );
  const original = structuredClone(draft);
  assert.ok(
    repetitionFindings(draft).some((f) =>
      f.recommendation.startsWith("Sentence pattern"),
    ),
  );
  assert.deepEqual(draft, original);
  const repeated = "每个型号都需要根据现场安装条件确认";
  assert.equal(
    repetitionFindings(page(repeated, repeated, repeated)).length,
    1,
  );
  for (const example of [
    ["100 kg. 100 kg. 100 kg.", "100 kg"],
    ["10 mm", "10 kg", "10 days"],
    ["AB-500", "AB-500", "AB-500"],
    ["99% uptime", "99% yield", "99% purity"],
    Array(4).fill("Contact our team for confirmed details."),
  ])
    assert.deepEqual(repetitionFindings(page(...example)), []);
});

test("S65-C base brand skill is within the 15000-byte limit", () => {
  const bytes = fs.statSync(
    path.resolve(__dirname, "../agent-skills/brand-site.md"),
  ).size;
  assert.ok(bytes > 0 && bytes <= 15000, String(bytes));
});
