import assert from "node:assert/strict";
import test from "node:test";
import { platformAiConfig } from "../src/config";
import { resolveTextProvider } from "../src/services/ai-provider-resolve";
import { pageRoleBudgetDirective } from "../src/services/b2b-planning.service";
import { deduplicateRoleBlocks } from "../src/services/agents/validation";
import { planImageSlots } from "../src/services/agents/auto-images";
import { contentStepConcurrency } from "../src/services/agents/steps/process";
import {
  renderStaticPage,
  type Snapshot,
  type SnapshotPage,
} from "../src/services/static-template.service";

const emptyBlock = (
  key: string,
  type: any,
  heading: string,
  extra: Record<string, unknown> = {},
) => ({
  key,
  type,
  heading,
  body: "Verified detail text for buyers.",
  assetId: null,
  alt: "",
  refs: [],
  items: [],
  table: null,
  faq: [],
  ...extra,
});

test("S50 Step 1: deduplicateRoleBlocks removes duplicate compliance/certifications and prunes role-disallowed boilerplate", () => {
  const homePage: any = {
    title: "Vespera Home",
    metaDescription: "IVD instruments",
    refs: [],
    blocks: [
      emptyBlock("comp", "compliance-strip", "Regulatory readiness"),
      emptyBlock("grid", "product-grid", "Platforms"),
      emptyBlock("certs", "certifications", "Certifications again"),
      emptyBlock("cta", "cta", "Request a quote"),
    ],
  };
  const dedupedHome = deduplicateRoleBlocks(homePage, "home");
  assert.deepEqual(
    dedupedHome.blocks.map((b) => b.type),
    ["compliance-strip", "product-grid", "cta"],
  );

  // On /certifications page, prefer certifications over compliance-strip and drop bento/scenarios/faq
  const certPage: any = {
    title: "Certifications",
    metaDescription: "ISO 13485",
    refs: [],
    blocks: [
      emptyBlock("comp", "compliance-strip", "Strip"),
      emptyBlock("certs", "certifications", "Full Certification Dossier"),
      emptyBlock("ev", "evidence", "Calibration Evidence"),
      emptyBlock("bento", "bento-grid", "Repeated Bento"),
      emptyBlock("scen", "application-scenarios", "Repeated Scenarios"),
      emptyBlock("faq", "faq", "Repeated FAQ"),
      emptyBlock("cta", "cta", "Request Files"),
    ],
  };
  const dedupedCert = deduplicateRoleBlocks(certPage, "certifications");
  assert.deepEqual(
    dedupedCert.blocks.map((b) => b.type),
    ["certifications", "evidence", "cta"],
  );

  // On /about page, strip compliance-strip, bento-grid, application-scenarios, faq
  const aboutPage: any = {
    title: "About",
    metaDescription: "About us",
    refs: [],
    blocks: [
      emptyBlock("split", "split", "Cleanroom Engineering"),
      emptyBlock("metrics", "metrics", "Scale"),
      emptyBlock("comp", "compliance-strip", "Repeated Strip"),
      emptyBlock("bento", "bento-grid", "Repeated Bento"),
      emptyBlock("scen", "application-scenarios", "Repeated Scenarios"),
      emptyBlock("cta", "cta", "Contact"),
    ],
  };
  const dedupedAbout = deduplicateRoleBlocks(aboutPage, "about");
  assert.deepEqual(
    dedupedAbout.blocks.map((b) => b.type),
    ["split", "metrics", "cta"],
  );

  assert.match(pageRoleBudgetDirective("home"), /NEVER emit both compliance-strip and certifications/);
  assert.match(pageRoleBudgetDirective("category"), /side-by-side model comparison/);
});

test("S50 Step 1: home productCards automatically backfills newly generated product pages beyond 2-page pilot selection", () => {
  const mkProd = (path: string, title: string, productId: string): SnapshotPage => ({
    nodeKey: productId,
    path,
    type: "product",
    productId,
    title,
    metaDescription: title,
    refs: [],
    blocks: [emptyBlock("specs", "specs", "Specs")],
  });

  const snap: Snapshot = {
    site: {
      name: "Vespera Diagnostics",
      language: "en",
      logoId: "logo-wide",
      designDirection: {
        composition: {
          version: "v1",
          typography: "sans",
          palette: "ocean",
          navigation: "catalogue",
          productLayout: "cards",
          pack: "flagship",
        },
      },
    },
    settings: { canonicalBaseUrl: "https://vespera.invalid" },
    facts: [],
    products: [],
    assets: {
      "logo-wide": { path: "/assets/logo-wide.png", width: 960, height: 320, mime: "image/png" },
      "logo-sq": { path: "/assets/logo-sq.png", width: 256, height: 256, mime: "image/png" },
    },
    createdAt: "2026-12-11T00:00:00.000Z",
    pages: [
      {
        nodeKey: "home",
        path: "/",
        type: "home",
        title: "Vespera Diagnostics",
        metaDescription: "IVD platforms",
        refs: [],
        blocks: [
          {
            ...emptyBlock("grid", "product-grid", "Platform families"),
            design: {
              purpose: "discovery",
              frame: "gallery",
              ratio: "landscape",
              fit: "contain",
              focus: "center",
              density: "comfortable",
            },
            // Only VX-420 was present when home was generated in the 2-page pilot!
            items: [
              {
                title: "VX-420",
                body: "Optical hematology analyzer",
                assetId: null,
                alt: "",
                href: "/products/vx-420",
                refs: [],
              },
            ],
          } as any,
        ],
      },
      mkProd("/products/vx-420", "VX-420 Hematology Analyzer", "p1"),
      mkProd("/products/vx-180", "VX-180 Immunoassay Reader", "p2"),
      mkProd("/products/vx-900", "VX-900 Sample Prep Station", "p3"),
    ],
  };

  const htmlWide = renderStaticPage(snap, snap.pages[0]);
  // All 3 product pages are automatically rendered in home product-grid!
  assert.match(htmlWide, /\/products\/vx-420/);
  assert.match(htmlWide, /\/products\/vx-180/);
  assert.match(htmlWide, /\/products\/vx-900/);
  // Wide lockup logo (960x320, ratio=3.0) deduplicates visible brand text with sr-only
  assert.match(htmlWide, /class="brand brand-lockup"/);
  assert.match(htmlWide, /<span class="sr-only">Vespera Diagnostics<\/span>/);

  // Square icon logo (256x256, ratio=1.0) keeps visible brand text
  const snapSq: Snapshot = {
    ...snap,
    site: { ...snap.site, logoId: "logo-sq" },
  };
  const htmlSq = renderStaticPage(snapSq, snapSq.pages[0]);
  assert.ok(!htmlSq.includes('class="brand brand-lockup"'));
  assert.match(htmlSq, /<span>Vespera Diagnostics<\/span>/);
});

test("S50 Step 1: planImageSlots uses product/role heroSubjectHint and config supports tiered fast model + parallel content concurrency", async () => {
  const slots = planImageSlots(
    {
      title: "VX-180",
      metaDescription: "VX-180 reader",
      refs: [],
      blocks: [emptyBlock("specs", "specs", "Specs") as any],
    },
    {
      siteName: "Vespera Diagnostics",
      max: 3,
      heroSubjectHint:
        "dedicated product photography of VX-180 Point-of-Care Immunoassay Reader — compact 3.4 kg desktop chassis",
    },
  );
  assert.equal(slots.length, 1);
  assert.equal(slots[0].kind, "hero");
  assert.match(slots[0].subject, /VX-180 Point-of-Care Immunoassay Reader/);

  // Tiered model routing via PLATFORM_AI_FAST_MODEL
  const envWithFast: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    PLATFORM_AI_BASE_URL: "https://ai.example.invalid/v1",
    PLATFORM_AI_API_KEY: "test-key",
    PLATFORM_AI_MODEL: "flagship-reasoning-v4",
    PLATFORM_AI_FAST_MODEL: "fast-writer-v4",
  };
  const cfg = platformAiConfig(envWithFast);
  assert.equal(cfg.text?.model, "flagship-reasoning-v4");
  assert.equal(cfg.text?.fastModel, "fast-writer-v4");
  const resolved = await resolveTextProvider(envWithFast);
  assert.equal(resolved?.modelName, "flagship-reasoning-v4");
  assert.equal(resolved?.taskModels.content, "fast-writer-v4");
  assert.equal(resolved?.taskModels.rewrite, "fast-writer-v4");
  assert.equal(resolved?.taskModels.design, undefined);
  assert.equal(resolved?.taskModels.research, undefined);

  // Parallel content concurrency clamping (default 3, 1..4)
  assert.equal(contentStepConcurrency(undefined), 3);
  assert.equal(contentStepConcurrency("1"), 1);
  assert.equal(contentStepConcurrency("4"), 4);
  assert.equal(contentStepConcurrency("99"), 4);
  assert.equal(contentStepConcurrency("0"), 1);
});
