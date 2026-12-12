// S39c: verifies the V0.1 industrial B2B benchmark -> skill pipeline assets,
// pack skill byte budgets, and L1/L2/L3 material-degradation evaluation against
// GlobalSite's live validatePage, structuralBaseline, and static renderer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020";
import yaml from "js-yaml";
import {
  block as blockSchema,
  composition as compositionSchema,
  type PageInput,
} from "../src/validators/sites.validator";
import {
  packSkillGuidance,
  siteSkillProfile,
} from "../src/services/site-skill-profile";
import { validatePage } from "../src/services/page-validation.service";
import { baselineReport } from "../src/services/agents/quality-baseline";
import {
  renderStaticPage,
  type Snapshot,
} from "../src/services/static-template.service";

const REPO_ROOT = path.resolve(__dirname, "../..");
const BENCH_DIR = path.join(REPO_ROOT, "docs/benchmarks/v0.1-industrial");

const ID = (n: number) => String(n).padStart(24, "a");

function makeBlock(o: Record<string, unknown>) {
  return {
    key: "overview",
    type: "text" as const,
    heading: "Overview",
    body: "",
    table: null,
    faq: [],
    assetId: null,
    alt: "",
    refs: [] as { factId: string; revision: number }[],
    ...o,
  };
}

test("S39c: V0.1 industrial benchmark CSV, 10 profiles, summary, blueprint & QA guardrails are valid", () => {
  const schema = JSON.parse(
    fs.readFileSync(path.join(BENCH_DIR, "site_profile.schema.json"), "utf8"),
  );
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);

  const csvRows = fs
    .readFileSync(path.join(BENCH_DIR, "benchmark_sites.csv"), "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean);
  assert.equal(csvRows.length, 10);
  const csvIds = new Set(csvRows.map((r) => r.split(",")[0].trim()));

  const profileFiles = fs
    .readdirSync(path.join(BENCH_DIR, "profiles"))
    .filter((f) => f.endsWith(".json"));
  assert.equal(profileFiles.length, 10);

  for (const file of profileFiles) {
    const profile = JSON.parse(
      fs.readFileSync(path.join(BENCH_DIR, "profiles", file), "utf8"),
    );
    assert.equal(
      validate(profile),
      true,
      `Schema error in ${file}: ${JSON.stringify(validate.errors)}`,
    );
    assert.ok(csvIds.has(profile.siteId), `CSV missing ${profile.siteId}`);
  }

  const summary = JSON.parse(
    fs.readFileSync(path.join(BENCH_DIR, "summary.json"), "utf8"),
  );
  assert.equal(summary.totalSites, 10);
  assert.equal(summary.byTrack["industrial-machinery"].sampleCount, 6);
  assert.equal(summary.byTrack["custom-cnc-oem"].sampleCount, 4);

  const blueprint = yaml.load(
    fs.readFileSync(
      path.join(BENCH_DIR, "blueprints/industrial_blueprint.yaml"),
      "utf8",
    ),
  ) as {
    policy: { maxHomeBlocks: number };
    archetypes: Record<
      string,
      {
        materialDegradation: Record<
          string,
          { homeSequence: string[]; omitBlocks?: string[] }
        >;
      }
    >;
  };
  assert.ok(blueprint.policy.maxHomeBlocks <= 9);
  assert.ok(blueprint.archetypes["precision-machinery"]);
  assert.ok(blueprint.archetypes["custom-oem-rfq"]);

  // Every block referenced in blueprint materialDegradation sequences must be
  // either built-in hero/inquiry or an allowlisted GlobalSite block type.
  const validBlockTypes = new Set<string>([
    "hero",
    "inquiry",
    ...blockSchema.shape.type.options,
  ]);
  for (const [name, arch] of Object.entries(blueprint.archetypes)) {
    for (const [tier, spec] of Object.entries(arch.materialDegradation)) {
      for (const b of spec.homeSequence) {
        assert.ok(
          validBlockTypes.has(b),
          `Invalid block '${b}' in ${name}.${tier}`,
        );
      }
    }
  }

  const qa = JSON.parse(
    fs.readFileSync(path.join(BENCH_DIR, "qa_guardrails.json"), "utf8"),
  ) as {
    hardBlockers: Array<{ id: string }>;
    softVisualChecks: Array<{ id: string }>;
  };
  assert.ok(qa.hardBlockers.length >= 8);
  assert.ok(qa.softVisualChecks.length >= 4);
  assert.ok(qa.hardBlockers.some((b) => b.id === "fact-integrity"));
  assert.ok(qa.hardBlockers.some((b) => b.id === "mobile-zero-overflow"));
});

test("S39c: precision pack skill obeys byte budgets and encodes archetypes, degradation & anti-patterns", () => {
  const brandPath = path.join(REPO_ROOT, "server/agent-skills/brand-site.md");
  const packPath = path.join(
    REPO_ROOT,
    "server/agent-skills/packs/precision.md",
  );
  const brandBytes = Buffer.byteLength(fs.readFileSync(brandPath, "utf8"));
  const packBytes = Buffer.byteLength(fs.readFileSync(packPath, "utf8"));

  assert.ok(brandBytes <= 15000, `brand-site.md exceeded 15KB: ${brandBytes}`);
  assert.ok(packBytes <= 4000, `precision.md exceeded 4KB: ${packBytes}`);

  const packText = packSkillGuidance("precision");
  assert.match(packText, /composition\.pack = "precision"/);
  assert.match(packText, /Machinery & equipment/);
  assert.match(packText, /Custom CNC \/ OEM fabrication/);
  assert.match(packText, /Material degradation/);
  assert.match(packText, /Brand logo/);
  assert.match(packText, /Anti-patterns banned/);

  const profile = siteSkillProfile("precision");
  assert.equal(profile.version, "brand-site-v4");
  assert.match(profile.hash, /^[a-f0-9]{64}$/);
  assert.ok(profile.guidance.includes("Custom CNC / OEM fabrication"));

  // Flagship editorial pack (North-Star V2.0) stays within byte budget and loads cleanly.
  const flagshipPath = path.join(
    REPO_ROOT,
    "server/agent-skills/packs/flagship.md",
  );
  const flagshipBytes = Buffer.byteLength(
    fs.readFileSync(flagshipPath, "utf8"),
  );
  assert.ok(
    flagshipBytes <= 4000,
    `flagship.md exceeded 4KB: ${flagshipBytes}`,
  );
  const flagshipText = packSkillGuidance("flagship");
  assert.match(flagshipText, /composition\.pack = "flagship"/);
  assert.match(flagshipText, /Anti-AI-slop & cross-page voice discipline \(mandatory\)/);
  assert.match(flagshipText, /never prefix headings with decorative/);
  assert.match(flagshipText, /never stack boxed cards inside boxed containers/);
  assert.match(flagshipText, /never repeat the same tagline, lead sentence/);
  assert.match(flagshipText, /Never repeat two identical grids back-to-back/);
  const flagshipProfile = siteSkillProfile("flagship");
  assert.ok(flagshipProfile.guidance.includes("Editorial scale contrast"));
});

test("S39c: L1 Minimal SOHO, L2 Standard Factory & L3 Full Brand industrial pages pass validatePage, structuralBaseline & RTL render", () => {
  const facts = [
    {
      _id: ID(1),
      status: "confirmed" as const,
      revision: 1,
      type: "company.name",
      value: "Apex Precision Works",
    },
    {
      _id: ID(2),
      status: "confirmed" as const,
      revision: 1,
      type: "product.specifications",
      value: "Tolerance +/-0.01 mm, 5-axis CNC milling in aluminum 6061 and stainless steel 304",
    },
    {
      _id: ID(3),
      status: "confirmed" as const,
      revision: 1,
      type: "company.certifications",
      value: "ISO 9001:2015 certified quality management system",
    },
    {
      _id: ID(4),
      status: "confirmed" as const,
      revision: 1,
      type: "product.lead_time",
      value: "Prototype lead time 5 days",
    },
    {
      _id: ID(6),
      status: "confirmed" as const,
      revision: 1,
      type: "company.delivery",
      value: "On-time delivery 99.2%",
    },
    {
      _id: ID(5),
      status: "confirmed" as const,
      revision: 1,
      type: "company.case_study",
      value: "Supplied 500 aluminum sensor housings for European robotics OEM",
    },
  ];
  const validAssets = new Set([ID(90), ID(91), ID(92)]);
  const comp = compositionSchema.parse({
    version: "v1",
    typography: "technical",
    palette: "cobalt",
    navigation: "capabilities",
    productLayout: "cards",
    surface: "light",
    headerStyle: "minimal",
    radius: "subtle",
    pack: "precision",
  });

  // L1 Minimal SOHO: no certifications, no metrics, no case-study — omits unsupported blocks cleanly.
  const l1Page: PageInput = {
    title: "Apex Precision CNC Machining",
    metaDescription: "Custom CNC milling and turning parts for industrial buyers.",
    presentation: {
      navigationLabel: "Home",
      headline: "Precision CNC Parts Built Fast",
      summary: "Custom aluminum and stainless machining with direct engineering review.",
      primaryActionLabel: "Get a Quote",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Send Drawings for a Fast Quote",
      visualStyle: "industrial",
      heroLayout: "split",
      composition: comp,
      designNotes: "L1 minimal SME degradation",
    },
    refs: [],
    blocks: [
      makeBlock({
        key: "hero-photo",
        type: "image",
        tone: "dark",
        heading: "Precision CNC Machining",
        body: "",
        assetId: ID(90),
        alt: "Precision CNC machined aluminum assembly",
      }),
      makeBlock({
        key: "processes",
        type: "category-grid",
        tone: "light",
        heading: "Core Machining Processes",
        body: "Select the process that matches your part geometry.",
        items: [
          {
            title: "CNC Milling",
            body: "Multi-axis aluminum and stainless steel parts for industrial assemblies.",
            assetId: ID(90),
            alt: "Machined aluminum bracket",
            href: "/cnc-milling",
            refs: [{ factId: ID(2), revision: 1 }],
          },
          {
            title: "CNC Turning",
            body: "Precision shafts, bushings, and threaded sleeves for equipment makers.",
            assetId: ID(91),
            alt: "Turned steel shaft",
            href: "/cnc-turning",
            refs: [{ factId: ID(2), revision: 1 }],
          },
        ],
      }),
      makeBlock({
        key: "material-compare",
        type: "comparison",
        tone: "dark",
        heading: "Process & Material Comparison",
        body: "Compare standard materials and machining capabilities.",
        table: {
          columns: ["Process", "Material", "Accuracy"],
          rows: [
            ["Milling", "Aluminum 6061", "Tolerance +/-0.01 mm"],
            ["Turning", "Stainless 304", "Tolerance +/-0.01 mm"],
          ],
        },
        refs: [{ factId: ID(2), revision: 1 }],
      }),
      makeBlock({
        key: "workflow",
        type: "process",
        tone: "light",
        heading: "How Custom Ordering Works",
        body: "From engineering drawing to inspected shipment.",
        items: [
          {
            title: "Submit Drawings",
            body: "Send STEP or PDF drawings with target material and quantity.",
            assetId: null,
            alt: "",
            href: null,
            refs: [],
          },
          {
            title: "Engineering Review",
            body: "Confirm machining feasibility, tolerances, and surface finish.",
            assetId: null,
            alt: "",
            href: null,
            refs: [],
          },
          {
            title: "Machining & Inspection",
            body: "Produce parts and verify critical dimensions before packing.",
            assetId: null,
            alt: "",
            href: null,
            refs: [],
          },
        ],
      }),
      makeBlock({
        key: "pre-order-faq",
        type: "faq",
        tone: "sage",
        heading: "Sourcing FAQ",
        body: "Clear answers before requesting a quote.",
        faq: [
          {
            question: "Which drawing files should we send for a CNC machining quote?",
            answer:
              "Send STEP or IGES files together with PDF engineering drawings that call out critical dimensions, target alloy, expected order volume, and surface finish requirements so our quoting engineers can review manufacturability, fixture planning, and inspection requirements accurately before production.",
            detail: "",
          },
          {
            question: "How do you protect proprietary part designs during quoting?",
            answer:
              "Uploaded technical drawings and geometry files are reviewed exclusively by our internal quoting and production engineers under strict confidentiality controls, and we sign buyer mutual non-disclosure agreements before handling restricted mechanical packages or custom assembly documentation.",
            detail: "",
          },
        ],
      }),
    ],
  };

  // L2 Standard Factory adds confirmed metrics + certifications; L3 adds confirmed case-study.
  const l2Page: PageInput = {
    ...l1Page,
    blocks: [
      l1Page.blocks[0],
      makeBlock({
        key: "factory-metrics",
        type: "metrics",
        tone: "light",
        heading: "Production Readiness",
        body: "Verified delivery benchmarks.",
        items: [
          {
            title: "5 days",
            body: "Prototype lead time",
            assetId: null,
            alt: "",
            href: null,
            refs: [{ factId: ID(4), revision: 1 }],
          },
          {
            title: "99.2%",
            body: "On-time delivery",
            assetId: null,
            alt: "",
            href: null,
            refs: [{ factId: ID(6), revision: 1 }],
          },
        ],
      }),
      { ...l1Page.blocks[1], tone: "dark" as const },
      { ...l1Page.blocks[2], tone: "light" as const },
      { ...l1Page.blocks[3], tone: "sage" as const },
      makeBlock({
        key: "certs",
        type: "certifications",
        tone: "dark",
        heading: "Quality Certifications",
        body: "Audited quality management.",
        items: [
          {
            title: "ISO 9001:2015",
            body: "ISO 9001:2015 certified quality management system",
            assetId: null,
            alt: "",
            href: null,
            refs: [{ factId: ID(3), revision: 1 }],
          },
        ],
      }),
    ],
  };

  const l3Page: PageInput = {
    ...l2Page,
    blocks: [
      ...l2Page.blocks,
      makeBlock({
        key: "cases",
        type: "case-study",
        tone: "light",
        heading: "Delivered Industrial Programs",
        body: "Verified buyer shipments.",
        items: [
          {
            title: "European Robotics OEM",
            body: "Supplied 500 aluminum sensor housings for European robotics OEM.",
            assetId: ID(92),
            alt: "Aluminum sensor housing batch",
            href: null,
            refs: [{ factId: ID(5), revision: 1 }],
          },
        ],
      }),
    ],
  };

  const mockMetrics = [
    {
      width: 1440,
      overflow: false,
      brokenImages: 0,
      images: 3,
      conceptImages: 0,
      blankSections: 0,
      h1Height: 60,
      h1LineHeight: 60,
    },
    {
      width: 390,
      overflow: false,
      brokenImages: 0,
      images: 3,
      conceptImages: 0,
      blankSections: 0,
    },
  ];

  for (const [label, candidate] of [
    ["L1", l1Page],
    ["L2", l2Page],
    ["L3", l3Page],
  ] as const) {
    const errors = validatePage(candidate, facts, validAssets, {
      identifiers: ["Apex Precision Works", "CNC", "6061", "304"],
      nodeType: "home",
    });
    assert.deepEqual(errors, [], `${label} page validation failed`);

    const report = baselineReport(candidate, mockMetrics, "home", {
      visualInput: false,
    });
    assert.equal(report.method, "structural");
    assert.equal(report.belowThreshold, false, `${label} below threshold: ${report.total} (${JSON.stringify(report.scores)})`);
    assert.ok(
      report.total >= 3.5,
      `${label} baseline too low: ${report.total} (${JSON.stringify(report.scores)})`,
    );
  }

  // Verify precision pack renders cleanly in both English and Arabic RTL.
  const makeSnapshot = (language: "en" | "ar"): Snapshot => ({
    site: {
      id: "s-bench",
      name: language === "ar" ? "شركة الدقة الصناعية" : "Apex Precision Works",
      templateId: "adaptive",
      language,
      brandColor: "#163B6E",
      productIds: [],
      designDirection: { composition: comp },
    },
    pages: [
      {
        id: "p-home",
        nodeKey: "home",
        type: "home",
        path: "/",
        ...l2Page,
      },
    ],
    facts: [],
    settings: { canonicalBaseUrl: "https://apex-precision.example" },
    assets: {},
    createdAt: new Date().toISOString(),
  });

  const enHtml = renderStaticPage(makeSnapshot("en"), makeSnapshot("en").pages[0]);
  assert.match(enHtml, /pack-precision/);
  assert.match(enHtml, /ISO 9001:2015/);
  assert.doesNotMatch(enHtml, /lengthAdjust="spacingAndGlyphs"/);
  const arHtml = renderStaticPage(makeSnapshot("ar"), makeSnapshot("ar").pages[0]);
  assert.match(arHtml, /lang="ar" dir="rtl"/);
  assert.match(arHtml, /pack-precision/);

  // Verify flagship pack renders cleanly in English and Arabic RTL with Plus Jakarta Sans preload,
  // distinct PDP quick-specs + studio thumbnails, compact Catalog header, and multi-column footer,
  // while precision pack remains strictly unaffected.
  assert.doesNotMatch(enHtml, /flagship-footer|pdp-hero-specs|hero-stage/);
  const flagshipSnap = makeSnapshot("en");
  flagshipSnap.assets = {
    [ID(90)]: { path: "/assets/hero.webp", width: 1500, height: 940 },
    [ID(91)]: { path: "/assets/gallery-1.webp", width: 1500, height: 940 },
  };
  flagshipSnap.site.designDirection = {
    composition: compositionSchema.parse({
      version: "v1",
      typography: "sans",
      palette: "obsidian",
      navigation: "catalogue",
      productLayout: "cards",
      surface: "light",
      headerStyle: "minimal",
      radius: "sharp",
      pack: "flagship",
    }),
  };
  flagshipSnap.pages.push(
    {
      id: "p-cat",
      nodeKey: "machines",
      type: "category",
      path: "/machines",
      title: "Enclosed Fiber Lasers | Apex",
      metaDescription: "Industrial cutting machines.",
      presentation: { headline: "Enclosed Fiber Lasers", summary: "Compare models." },
      refs: [],
      blocks: [
        makeBlock({ key: "cat-img", type: "image", heading: "Machines", assetId: ID(90), alt: "Machines" }),
      ],
    },
    {
      id: "p-pdp",
      nodeKey: "kestrel-pro",
      productId: "prod-1",
      type: "product",
      path: "/machines/kestrel-pro",
      title: "Kestrel Pro 12 kW | Apex",
      metaDescription: "12 kW fiber laser cutting system.",
      presentation: { headline: "Kestrel Pro 12 kW", summary: "Built for continuous shifts." },
      refs: [],
      blocks: [
        makeBlock({ key: "img", type: "image", heading: "Kestrel Pro", assetId: ID(90), alt: "Kestrel Pro laser" }),
        makeBlock({
          key: "specs",
          type: "specs",
          heading: "Technical Specifications",
          table: {
            columns: ["Parameter", "Specification"],
            rows: [
              ["Laser Power", "12 kW"],
              ["Working Bed", "3000 x 1500 mm"],
            ],
          },
        }),
        makeBlock({
          key: "gallery",
          type: "gallery",
          heading: "Inspection Gallery",
          items: [
            { title: "Metrology", body: "CMM audited", assetId: ID(91), alt: "CMM metrology room", href: null, refs: [] },
          ],
        }),
      ],
    },
  );
  const flagshipEn = renderStaticPage(flagshipSnap, flagshipSnap.pages[0]);
  assert.match(flagshipEn, /pack-flagship/);
  assert.match(flagshipEn, /inter-500\.woff2/);
  assert.match(flagshipEn, /class="flagship-footer"/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "server/builder/fonts/inter-300.woff2")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "server/builder/fonts/inter-500.woff2")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "web/public/assets/fonts/inter-300.woff2")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "web/public/assets/fonts/inter-500.woff2")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "server/builder/fonts/SOURCE-flagship.json")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "server/builder/fonts/OFL-inter.txt")));
  const flagshipCat = renderStaticPage(flagshipSnap, flagshipSnap.pages[1]);
  assert.match(flagshipCat, /flagship-catalog-header/);
  assert.doesNotMatch(flagshipCat, /class="hero-visual"/);
  const flagshipPdp = renderStaticPage(flagshipSnap, flagshipSnap.pages[2]);
  assert.match(flagshipPdp, /class="pdp-hero-specs"/);
  assert.match(flagshipPdp, /12 kW/);
  assert.match(flagshipPdp, /class="pdp-thumbs"/);
  assert.match(flagshipPdp, /data-pdp-thumb/);
  assert.doesNotMatch(flagshipPdp, /<img[^>]*alt=""/);
  flagshipSnap.site.language = "ar";
  const flagshipAr = renderStaticPage(flagshipSnap, flagshipSnap.pages[0]);
  assert.match(flagshipAr, /lang="ar" dir="rtl"/);
  assert.match(flagshipAr, /pack-flagship/);
  // storefrontTheme="flagship-editorial" resolves to flagship pack even without designDirection.composition.
  const themedSnap = makeSnapshot("en");
  themedSnap.site.designDirection = null;
  themedSnap.site.storefrontTheme = "flagship-editorial";
  const themedHtml = renderStaticPage(themedSnap, themedSnap.pages[0]);
  assert.match(themedHtml, /pack-flagship/);
  assert.match(themedHtml, /storefront-flagship-editorial/);
});
