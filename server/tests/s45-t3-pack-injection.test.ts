import { test } from "node:test";
import assert from "node:assert/strict";
import {
  packSkillGuidance,
  recommendedDesignPacks,
  siteSkillProfile,
} from "../src/services/site-skill-profile";
import { unitPrompt } from "../src/services/agents/prompts";
import { defaultLogoDesign } from "../src/services/site-media.service";
import { standaloneWordmarkSvg } from "../src/services/brand-mark.service";
import { renderStaticPage, type Snapshot } from "../src/services/static-template.service";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";
import { compositionPage } from "./fixtures/composition";

function fakeDesignRun(
  buyingJourney: "technical-selection" | "configured-sourcing" | "visual-selection",
  packs: string[],
): AgentRunDoc {
  const skillProfile = siteSkillProfile(packs);
  return {
    _id: "a".repeat(24),
    siteId: "b".repeat(24),
    step: "design",
    actorId: "c".repeat(24),
    status: "running",
    active: true,
    retryGeneration: 0,
    steps: [],
    createdAt: new Date("2026-12-08T00:00:00Z"),
    inputSnapshot: {
      skillProfile,
      site: {
        id: "b".repeat(24),
        name: "Keller CNC Systems",
        language: "en",
        templateId: "adaptive",
        targetMarkets: ["Germany"],
        brandColor: "#1f2a2e",
        productIds: [],
        revision: 1,
        planRevision: 1,
        planConfirmed: true,
        designDirection: null,
        businessBrief: "Precision CNC manufacturing and export.",
        plan: {
          strategy: {
            version: "v1",
            offering: "CNC equipment and custom fabrication",
            buyingJourney,
            decisionFactors: ["Accuracy", "Lead time"],
            navigation: [{ label: "Solutions", nodeKeys: ["detail"] }],
            productSections: ["specs", "material", "application"],
            visualPriorities: ["Machine profile", "Specs"],
            questions: [],
          },
          nodes: [
            {
              key: "home",
              path: "/",
              type: "home",
              title: "Home",
              parentKey: null,
              productId: null,
              keywords: ["cnc"],
              intent: "compare",
            },
            {
              key: "detail",
              path: "/solutions/cnc",
              type: "solution",
              title: "CNC Detail",
              parentKey: "home",
              productId: null,
              keywords: ["cnc"],
              intent: "specify",
            },
          ],
          keywords: [],
          clusters: [],
        },
      },
      products: [],
      facts: [],
      pages: [],
      pendingTypes: [],
    },
  } as unknown as AgentRunDoc;
}

test("S45 T3: recommendedDesignPacks maps industrial journeys to contrasting packs & freezes deterministic hash", () => {
  const tech = recommendedDesignPacks({
    plan: { strategy: { buyingJourney: "technical-selection" } },
  });
  assert.equal(tech.primary, "flagship");
  assert.equal(tech.alternate, "precision");
  assert.deepEqual(tech.packs, ["flagship", "precision"]);

  const oem = recommendedDesignPacks({
    plan: { strategy: { buyingJourney: "configured-sourcing" } },
  });
  assert.equal(oem.primary, null);
  assert.equal(oem.alternate, "precision");
  assert.deepEqual(oem.packs, ["precision"]);

  const baseProfile = siteSkillProfile();
  const singleFlagship = siteSkillProfile("flagship");
  const dualTech = siteSkillProfile(tech.packs);
  const dualTechAgain = siteSkillProfile(["flagship", "precision", "flagship"]);

  assert.notEqual(singleFlagship.hash, baseProfile.hash);
  assert.notEqual(dualTech.hash, singleFlagship.hash);
  assert.equal(dualTech.hash, dualTechAgain.hash);
  assert.ok(dualTech.guidance.includes(packSkillGuidance("flagship").slice(0, 60)));
  assert.ok(dualTech.guidance.includes(packSkillGuidance("precision").slice(0, 60)));
});

test("S45 T3: unitPrompt injects target pack rules during design for both technical-selection and configured-sourcing", () => {
  // Technical-selection machinery: primary -> flagship, alternate -> precision
  const techRec = recommendedDesignPacks({
    plan: { strategy: { buyingJourney: "technical-selection" } },
  });
  const techRun = fakeDesignRun("technical-selection", techRec.packs);
  const unitBase: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    node: techRun.inputSnapshot.site.plan!.nodes[0],
    detailNode: techRun.inputSnapshot.site.plan!.nodes[1],
    status: "running",
    attempts: 1,
    history: [],
  };
  const techPrimaryPrompt = unitPrompt(techRun, unitBase);
  const techAltPrompt = unitPrompt(techRun, {
    ...unitBase,
    key: "alternate-home",
    directionKey: "alternate",
  });
  assert.match(techPrimaryPrompt.system, /composition\.pack="flagship"/);
  assert.match(techAltPrompt.system, /composition\.pack="precision"/);
  assert.ok(techPrimaryPrompt.system.includes("Flagship editorial pack"));
  assert.ok(techAltPrompt.system.includes("Precision rendering pack"));

  // Configured-sourcing OEM: primary -> clean light cobalt base (no pack), alternate -> precision
  const oemRec = recommendedDesignPacks({
    plan: { strategy: { buyingJourney: "configured-sourcing" } },
  });
  const oemRun = fakeDesignRun("configured-sourcing", oemRec.packs);
  const oemPrimaryPrompt = unitPrompt(oemRun, unitBase);
  const oemAltPrompt = unitPrompt(oemRun, {
    ...unitBase,
    key: "alternate-home",
    directionKey: "alternate",
  });
  assert.match(oemPrimaryPrompt.system, /omit composition\.pack.*cobalt/i);
  assert.match(oemAltPrompt.system, /composition\.pack="precision"/);
});

test("S45 T3: defaultLogoDesign supports flagship branch & SVG wordmark preserves safe geometry", () => {
  const flagshipLogo = defaultLogoDesign({
    name: "Keller Precision",
    designDirection: {
      composition: { pack: "flagship", palette: "obsidian", typography: "sans" },
    },
  });
  assert.ok(flagshipLogo.keywords.includes("swiss editorial"));
  assert.ok(flagshipLogo.keywords.includes("architectural"));
  assert.match(flagshipLogo.concept, /Swiss-editorial/i);

  const precisionLogo = defaultLogoDesign({
    name: "Keller Precision",
    designDirection: {
      composition: { pack: "precision", palette: "graphite", typography: "technical" },
    },
  });
  assert.ok(precisionLogo.keywords.includes("precision engineering"));
  assert.match(precisionLogo.concept, /condensed wordmark/i);

  const svg = standaloneWordmarkSvg("Keller Precision");
  assert.match(svg, /^<svg/);
  assert.doesNotMatch(svg, /textLength|lengthAdjust/);
});

test("S45 T3: dual-industry rendered HTML produces visually distinct packs and buying CTAs", () => {
  const buildSnapshot = (
    name: string,
    page: ReturnType<typeof compositionPage>,
    pack?: "flagship" | "precision",
    palette: "obsidian" | "cobalt" | "graphite" = "obsidian",
    heroLayout: "panorama" | "split" = "panorama",
    ctaLabel = "Explore Models",
  ): Snapshot => {
    const styledPage = {
      ...page,
      id: "d".repeat(24),
      nodeKey: "home",
      path: "/",
      type: "home" as const,
      productId: null,
      revision: 1,
      hash: "h",
      presentation: {
        ...page.presentation!,
        heroLayout,
        primaryActionLabel: ctaLabel,
        composition: {
          ...page.presentation!.composition!,
          palette,
          ...(pack ? { pack } : {}),
        },
      },
    };
    return {
      site: {
        id: "b".repeat(24),
        name,
        templateId: "adaptive",
        language: "en",
        brandColor: "#1f2a2e",
        logoId: null,
        productIds: [],
        plan: {
          nodes: [
            {
              key: "home",
              path: "/",
              type: "home",
              title: name,
              parentKey: null,
              productId: null,
            },
          ],
        },
        designDirection: {
          visualStyle: "minimal",
          heroLayout,
          density: "comfortable",
          composition: styledPage.presentation.composition,
        },
      },
      pages: [styledPage],
      products: [],
      facts: [],
      assets: {},
      settings: { canonicalBaseUrl: "https://example.invalid" },
      inquiry: { enabled: false },
      createdAt: "2026-12-08T00:00:00Z",
    } as unknown as Snapshot;
  };

  // Industry 1: Machinery (flagship vs precision)
  const snapMachFlagship = buildSnapshot(
    "Nordic Lathe",
    compositionPage(0),
    "flagship",
    "obsidian",
    "panorama",
    "Explore Models",
  );
  const snapMachPrecision = buildSnapshot(
    "Nordic Lathe",
    compositionPage(1),
    "precision",
    "graphite",
    "split",
    "Explore Models",
  );
  const machFlagship = renderStaticPage(snapMachFlagship, snapMachFlagship.pages[0]);
  const machPrecision = renderStaticPage(snapMachPrecision, snapMachPrecision.pages[0]);
  assert.match(machFlagship, /pack-flagship/);
  assert.match(machPrecision, /pack-precision/);
  assert.match(machFlagship, /Explore Models/);
  assert.notEqual(machFlagship, machPrecision);

  // Industry 2: Custom OEM (base cobalt light vs precision graphite)
  const snapOemBase = buildSnapshot(
    "Ningbo CNC OEM",
    compositionPage(0),
    undefined,
    "cobalt",
    "split",
    "Get a Quote",
  );
  const snapOemPrecision = buildSnapshot(
    "Ningbo CNC OEM",
    compositionPage(1),
    "precision",
    "graphite",
    "split",
    "Submit Drawings",
  );
  const oemBase = renderStaticPage(snapOemBase, snapOemBase.pages[0]);
  const oemPrecision = renderStaticPage(snapOemPrecision, snapOemPrecision.pages[0]);
  assert.doesNotMatch(oemBase, /pack-flagship|pack-precision/);
  assert.match(oemBase, /palette-cobalt/);
  assert.match(oemBase, /Get a Quote/);
  assert.match(oemPrecision, /pack-precision/);
  assert.match(oemPrecision, /Submit Drawings/);
});
