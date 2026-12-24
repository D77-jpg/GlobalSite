import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import {
  bespokeDesignSystemSchema,
  bespokeSourceSchema,
  compileBespokePage,
  extractBespokeReferences,
  parseBespokeEnvelope,
  type BespokeDesignSystem,
  type BespokeSource,
} from "../bespoke-compiler.service";
import {
  discoverLocalFontStacks,
  lightingMoodSchema,
} from "../creative-compiler.service";
import { bespokeBrandMarkSpecSchema } from "../svg-logo-compiler.service";
import type { AgentRunDoc, AgentStepUnit } from "./types";
import type * as v from "../../validators/sites.validator";
import type { Snapshot } from "../static-template.service";

let cachedRules: string | null = null;
export function loadBespokeDesignRules(): string {
  if (!cachedRules) {
    cachedRules = readFileSync(
      path.resolve(__dirname, "../../../agent-skills/bespoke-design.md"),
      "utf8",
    ).trim();
  }
  return cachedRules;
}

export function isBespokeRun(run: AgentRunDoc): boolean {
  return run.inputSnapshot?.site?.renderMode === "bespoke";
}

/**
 * Dynamic page count guidance: lean 1–3 product sites produce a tight, ultra-high-density
 * 5–7 page flagship storefront rather than padding 14 thin pages.
 */
function sanitizeBespokeNode(node: AgentStepUnit["node"]) {
  if (!node) return null;
  const brief = node.brief
    ? {
        purpose: node.brief.purpose,
        buyerQuestions: node.brief.buyerQuestions,
        requiredFactTypes: node.brief.requiredFactTypes,
      }
    : undefined;
  return {
    key: node.key,
    path: node.path,
    title: node.title,
    type: node.type,
    parentKey: node.parentKey ?? null,
    productId: node.productId ?? null,
    ...(brief ? { brief } : {}),
  };
}

type HomeMovementSpec = {
  id: string;
  polarity: "dark" | "light";
  roleArchetype: string;
  forbiddenPatterns: string[];
  acts: string[];
};

const BESPOKE_HOME_MOVEMENTS: readonly HomeMovementSpec[] = [
  {
    id: "cinematic-full-bleed",
    polarity: "dark",
    roleArchetype:
      "Cinematic Full-Bleed Atmospheric Stage (Dark) + Sculptural Editorial Lookbook + Contrast Engineering Theater",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: Do NOT use a plain 50/50 left-text/right-photo flat split box for the Home Hero!",
      "STRICTLY FORBIDDEN: Do NOT stack 6-7 monotonous 1px solid wireframe boxes on one flat background!",
    ],
    acts: [
      "Act 1 (Full-Bleed Cinematic Stage, 100svh): Full-bleed hero photograph (min-height: 100svh; position:absolute; inset:0; width:100%; height:100%; object-fit:cover) under a rich directional gradient scrim, luminous headline & tactile CTAs anchored cleanly, plus a floating architectural verified-facts ribbon along the bottom edge so zero dead strip sits beneath the fold.",
      "Act 2 (Sculptural Editorial Manifesto): Generous gallery negative space — oversized editorial pull-quote (max-width: 24ch, zero borders) paired with concise B2B sourcing positioning.",
      "Act 3 (Asymmetric Magazine Lookbook): Lead with 1 wide flagship horizontal editorial plate (1.15fr 0.85fr, aspect-ratio 16/10, tactile hover elevation) followed by staggered companion showcases (aspect-ratio 4/3) with verified spec pills.",
      "Act 4 (High-Contrast Technical Cutaway & Inline <svg> Engineering Theater + Live data-gs-tabs): Full-bleed contrast band featuring a domain-authentic geometric inline <svg viewBox=\"0 0 480 240\" aria-hidden=\"true\"> technical cutaway/architecture schematic (12-28 geometric shapes ONLY, ZERO <text> inside <svg> — pair with clean HTML legend chips) alongside interactive <div data-gs-tabs> switching buyer programmes or configuration tiers.",
      "Act 5 (Stepwise Qualification Choreography & Elevated RFQ Desk): Architectural 01-04 track (data-gs-decorative-index) flowing into an elevated quotation studio housing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "architectural-bento-gallery",
    polarity: "light",
    roleArchetype:
      "Swiss Architectural Gallery Masthead (Light) + Asymmetric Tactile Bento Mosaic + Dark Engineering Theater",
    forbiddenPatterns: [
      "NEVER build 6-7 consecutive identical 1px wireframe boxes on one flat background!",
      "Do NOT use a dark full-bleed overlay hero — open with crisp daylight architectural space and an asymmetric Bento grid!",
    ],
    acts: [
      "Act 1 (Gallery Masthead + Asymmetric Bento Mosaic): Bold daylight architectural masthead above a multi-span Bento grid combining a wide 16:10 hero plate, live verified KPI tile, and tactile secondary showcase tile.",
      "Act 2 (Offset Lookbook Runway): Staggered showcase cards (aspect-ratio 4/3 or 16/10) with soft elevation, hover lift, verified specs, and direct detail links.",
      "Act 3 (Dark Contrast Engineering Cutaway + Interactive data-gs-tabs): Full-bleed dark surface with a custom geometric inline <svg viewBox=\"0 0 480 240\" aria-hidden=\"true\"> technical schematic (shapes only, HTML legend beside it) + interactive data-gs-tabs buyer programme switcher.",
      "Act 4 (Qualification Track & Elevated RFQ Studio): Numbered execution milestones (data-gs-decorative-index) leading into <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "monolith-dark-sculpture",
    polarity: "dark",
    roleArchetype:
      "Monolith Obsidian Sculptural Stage (Dark) + Panoramic Product Gallery + Light Technical Dossier",
    forbiddenPatterns: [
      "NEVER dilute the obsidian sculptural drama with cluttered SaaS badges or neon gradients!",
      "Avoid equal 3-column template card grids — vary focal scale dramatically between flagship and secondary plates!",
    ],
    acts: [
      "Act 1 (Sculptural Obsidian Hero, 100svh): Deep charcoal/obsidian stage framing an oversized display statement above or beside a crisp studio-lit flagship plate with precision hairline rules and subtle entrance animation.",
      "Act 2 (Panoramic Visual Interlude + Verified Performance Ledger): Full-width 16:9 atmospheric studio plate followed by a stark 4-column typographic verified-metrics strip (no enclosing card boxes).",
      "Act 3 (Interactive Programme Switcher + Geometric Inline <svg> Schematic): <div data-gs-tabs> comparing application modes or customization tiers alongside a clean geometric structural schematic (shapes only + HTML callouts).",
      "Act 4 (Daylight Contrast Proof & RFQ Studio): High-contrast light or warm-stone closing band containing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "editorial-asymmetric-atelier",
    polarity: "light",
    roleArchetype:
      "Warm Nordic Editorial Atelier (Light) + Oversized Typographic Manifesto + Tactile Craft Anthology",
    forbiddenPatterns: [
      "NEVER use dark overlay banners or heavy industrial chrome — keep the opening airy, warm, and museum-like!",
      "NEVER crop landscape product shots into tall vertical strips!",
    ],
    acts: [
      "Act 1 (Airy Editorial Runway): Generous top negative space, refined oversized headline paired with a wide framed 16:10 daylight hero plate and understated hairline specification bar underneath.",
      "Act 2 (2-Column Editorial Anthology): Sticky left narrative column paired with scrolling right-column product showcase plates (aspect-ratio 4/3, crisp captions, verified MOQ/spec tags).",
      "Act 3 (Interactive Craft & Material Switcher + Inline <svg> Detail Diagram): Interactive <div data-gs-tabs> exploring finishes, tolerances, or OEM customization options paired with a geometric inline <svg> blueprint (shapes only + HTML legend).",
      "Act 4 (Contrast Provenance Band & Elevated RFQ Desk): Deep-ink provenance & verification strip leading into <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "precision-instrument-deck",
    polarity: "light",
    roleArchetype:
      "Precision Engineering Instrument Deck (Crisp Light) + Live Spec Telemetry + Dark Cutaway Blueprint",
    forbiddenPatterns: [
      "Do NOT waste the fold on poetic fluff — lead with architectural engineering precision and immediate buyer routing!",
      "Avoid generic marketing stock grids — use crisp Swiss tabular grids and generous contrast alternation!",
    ],
    acts: [
      "Act 1 (Engineering Masthead + 7:5 Precision Showcase): Tight Swiss-grid opening pairing a sharp value proposition, primary RFQ action, and verified industrial telemetry cells on the left with a clean 16:10 hero instrument/product plate on the right.",
      "Act 2 (Interactive Specification Matrix + Staggered Product Lineup): Filterable or tabbed capability overview (<div data-gs-tabs>) paired with clean 4/3 product plates and direct specification routes.",
      "Act 3 (Dark Blueprint Cutaway Theater): Full-bleed dark engineering band featuring a geometric inline <svg viewBox=\"0 0 480 240\" aria-hidden=\"true\"> tolerance/process schematic (shapes only + HTML legend) and verified compliance milestones.",
      "Act 4 (Direct Engineering Qualification & RFQ Console): Numbered onboarding track (data-gs-decorative-index) flowing cleanly into <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "split-monograph-runway",
    polarity: "dark",
    roleArchetype:
      "High-Contrast Editorial Monograph (Dark) + Asymmetric Lookbook Runway + Swiss Procurement Ledger",
    forbiddenPatterns: [
      "NEVER repeat the same 1px card outline across every section — contrast dark sculptural bands with crisp gallery paper bands!",
    ],
    acts: [
      "Act 1 (Asymmetric Dark Monograph Opener, min-height 92svh): Deep-toned architectural opener pairing an editorial manifesto + verified anchor metrics on one side with an elevated 4/3 or 16/10 hero photograph framed with crisp breathing room.",
      "Act 2 (Gallery Paper Product Lookbook): Abrupt polarity shift onto a clean light canvas displaying a wide featured flagship showcase (1.15fr 0.85fr) plus offset secondary plates.",
      "Act 3 (Technical Architecture & Interactive <div data-gs-tabs> Studio): Custom geometric inline <svg viewBox=\"0 0 480 240\" aria-hidden=\"true\"> structural/workflow diagram (shapes only + HTML callouts) alongside tabbed buyer programmes.",
      "Act 4 (Verified Delivery Track & Quotation Studio): Architectural 01-04 delivery steps (data-gs-decorative-index) into <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
];

export function selectHomeMovementsForSite(site: {
  id?: string;
  name?: string;
  businessBrief?: string;
  targetMarkets?: string[];
}): { primary: HomeMovementSpec; alternate: HomeMovementSpec } {
  const seed = `${site.id ?? ""}|${site.name ?? ""}|${site.businessBrief ?? ""}`;
  const digest = createHash("sha256").update(seed).digest();
  const text = `${site.name ?? ""} ${site.businessBrief ?? ""}`.toLowerCase();

  const darkPool = BESPOKE_HOME_MOVEMENTS.filter((m) => m.polarity === "dark");
  const lightPool = BESPOKE_HOME_MOVEMENTS.filter((m) => m.polarity === "light");

  // Prefer natural industry affinity for primary while still varying across sites,
  // and guarantee alternate ALWAYS flips both tonal polarity AND spatial movement.
  let preferLightPrimary = digest[0] % 2 === 0;
  if (/(medical|clinical|pharma|dental|nordic|furniture|ceramic|linen|paper|atelier|architectural)/i.test(text)) {
    preferLightPrimary = true;
  } else if (/(audio|acoustic|luxury|aerospace|laser|cnc|robotics|automotive|espresso|watch|optics)/i.test(text)) {
    preferLightPrimary = false;
  }

  const primaryPool = preferLightPrimary ? lightPool : darkPool;
  const alternatePool = preferLightPrimary ? darkPool : lightPool;

  const primary = primaryPool[digest[1] % primaryPool.length];
  const alternate = alternatePool[digest[2] % alternatePool.length];
  return { primary, alternate };
}

function bespokeRoleChoreography(
  node: AgentStepUnit["node"],
  directionKey?: string | null,
  site?: { id?: string; name?: string; businessBrief?: string; targetMarkets?: string[] },
): {
  movementId?: string;
  polarity?: "dark" | "light";
  roleArchetype: string;
  forbiddenPatterns: string[];
  acts: string[];
} {
  const t = (node?.type ?? "page").toLowerCase();
  const p = (node?.path ?? "").toLowerCase();
  const k = (node?.key ?? "").toLowerCase();

  if (t === "home" || p === "/") {
    const pair = selectHomeMovementsForSite(site ?? {});
    const chosen = directionKey === "alternate" ? pair.alternate : pair.primary;
    return {
      movementId: chosen.id,
      polarity: chosen.polarity,
      roleArchetype: chosen.roleArchetype,
      forbiddenPatterns: chosen.forbiddenPatterns,
      acts: chosen.acts,
    };
  }

  if (t === "category" || p === "/products" || k === "products") {
    return {
      roleArchetype: "Interactive Visual Catalog & Technical Specification Matrix (Zero Marketing Hero)",
      forbiddenPatterns: [
        "STRICTLY FORBIDDEN: Do NOT open the Catalog page with a 50/50 split marketing hero!",
      ],
      acts: [
        "Act 1 (Compact Architectural Index Bar + Live Filter Toolbar): Wrap the catalog in <section data-gs-filter-group> with a compact title, live item counter (<span data-gs-filter-count>), and interactive filter pills (<button data-gs-filter-btn=\"all\">All</button> plus domain-authentic category/series tags).",
        "Act 2 (Filterable Product Gallery): Tactile product cards (<article data-gs-filter-item=\"tag\">) with aspect-ratio 4/3 studio plates, key confirmed specs, and direct detail links.",
        "Act 3 (Master Side-by-Side Technical Comparison Table + Inline <svg> Architecture/Logistics Diagram): Clean engineering <table> comparing verified parameters/MOQs paired with a domain-authentic geometric inline <svg> structural or shipping configuration diagram + RFQ mount.",
      ],
    };
  }

  if (t === "product") {
    return {
      roleArchetype: "2-Column Industrial Product Studio & Interactive Configuration Desk",
      forbiddenPatterns: [
        "STRICTLY FORBIDDEN: Do NOT use a generic landing-page marketing hero! Open as an authentic industrial product specification studio.",
      ],
      acts: [
        "Act 1 (Breadcrumb + 2-Column Product Studio): Left column holds a framed 4/3 studio product plate + a geometric inline <svg viewBox=\"0 0 420 180\" aria-hidden=\"true\"> structural geometry/component schematic tailored to THIS product (shapes only, clean HTML dimension/material legend beside it); right column holds SKU badge, h1, commercial quick-facts card (verified MOQ, Lead Time, Material/Standard), interactive <div data-gs-tabs> switching buyer tiers or configuration options, and primary RFQ CTA.",
        "Act 2 (Engineering Specification Matrix & Compliance Dossier): Structured technical parameter table, verified production/testing notes, cross-links to sibling SKUs, and <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "faq" || p.includes("faq") || k.includes("faq")) {
    return {
      roleArchetype: "Pure Swiss Typographic Accordion Dossier (Zero Hero Photo)",
      forbiddenPatterns: [
        "STRICTLY FORBIDDEN: ZERO <img> hero photos on the FAQ page! Never paste a 50/50 split photo banner on FAQ!",
      ],
      acts: [
        "Act 1 (Pure Typographic Swiss Masthead): Crisp editorial title, procurement lead paragraph, and quick anchor pills on a clean typographic grid.",
        "Act 2 (2-Column Sticky Directory + Interactive <div data-gs-accordion> Drawers): Left 280px column holds topic jump links & a compact verified commercial terms card; right column holds grouped <details><summary>...</summary>...</details> accordion drawers inside <div data-gs-accordion> with custom CSS +/- indicators.",
        "Act 3 (Compact Direct Quotation Strip): Clean closing conversion bar with <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "certifications" || p.includes("qualit") || p.includes("cert")) {
    return {
      roleArchetype: "High-Contrast Laboratory Audit Dossier & Quality Gate Schematic",
      forbiddenPatterns: ["Do NOT repeat a light 50/50 split hero — open with a deep-contrast audit dossier masthead!"],
      acts: [
        "Act 1 (Deep-Contrast Audit Dossier Masthead): Dark slate/charcoal architectural header with verified audit scope summary and clickable dossier index.",
        "Act 2 (Compliance & Testing Evidence Grid + Inline <svg> Inspection Gate Diagram): Structured compliance cards + geometric inline <svg> multi-stage quality/inspection gate schematic tailored to this industry (shapes only + HTML legend) + vendor onboarding RFQ mount.",
      ],
    };
  }

  if (t === "contact" || p.includes("contact") || p.includes("quote")) {
    return {
      roleArchetype: "Direct 2-Column Export & Sample Evaluation Desk (Zero Marketing Hero)",
      forbiddenPatterns: ["STRICTLY FORBIDDEN: No filler 50/50 photo hero above the contact desk — open directly into the 2-column RFQ & Sample workspace!"],
      acts: [
        "Act 1 (2-Column Procurement & Sample Desk): Left column presents verified export desk contact channels, sample evaluation dispatch terms, and technical quotation checklist; right column houses an elevated contrast architectural card containing <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (p.includes("private-label") || p.includes("oem") || p.includes("custom") || k.includes("oem") || k.includes("private") || k.includes("custom")) {
    return {
      roleArchetype: "OEM / Custom Engineering Studio & Interactive Programme Configurator",
      forbiddenPatterns: ["Avoid plain static boxes — include interactive data-gs-tabs and a domain-authentic inline <svg> customization/workflow schematic!"],
      acts: [
        "Act 1 (Editorial Studio Opener): Asymmetric editorial introduction to OEM, ODM, or private-label engineering programmes.",
        "Act 2 (Interactive Configuration Matrix): <div data-gs-tabs> switching customization options (tooling, finishes, branding, or packaging) paired with a geometric inline <svg> customization & fulfillment schematic.",
        "Act 3 (Sample-to-Shipment Milestone Track & RFQ Studio): 01-04 execution timeline (data-gs-decorative-index) + <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  return {
    roleArchetype: "Editorial Monograph Essay & Facility Capacity Ledger",
    forbiddenPatterns: ["Do NOT repeat the homepage hero — open as a magazine monograph with oversized pull-quote & panoramic 16:9 plate!"],
    acts: [
      "Act 1 (Monograph Masthead + Panoramic 16:9 Plate): Editorial narrative header followed by a wide 16:9 atmospheric facility/origin plate with technical caption.",
      "Act 2 (Dark Contrast Capacity & Founding Ledger + Staggered Story Grid + RFQ Desk): Contrast metrics band, staggered origin/process story, and <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  };
}
export function bespokePageBudget(
  productCount: number,
  confirmedFactCount: number,
): { minPages: number; maxPages: number; guidance: string } {
  if (productCount <= 3 && confirmedFactCount <= 18) {
    return {
      minPages: 5,
      maxPages: 7,
      guidance:
        "Lean flagship budget (5–7 pages total): focus on ultra-high-density Home, Collection/Catalog, individual Product detail pages, Capabilities/About, and Contact. Do NOT pad thin filler pages.",
    };
  }
  return {
    minPages: 8,
    maxPages: 15,
    guidance:
      "Full export catalog budget (8–15 pages total): Home, Category pages, Product detail pages, OEM/Capabilities, Quality/Certifications, About, and Contact.",
  };
}

export function bespokeUnitPrompt(
  run: AgentRunDoc,
  unit: AgentStepUnit,
): {
  system: string;
  input: Record<string, unknown>;
} {
  const s = run.inputSnapshot;
  const site = s.site;
  const lang = site.language || "en";
  const { faces } = discoverLocalFontStacks();
  const weightsByFamily = new Map<string, Set<number>>();
  for (const f of faces) {
    let set = weightsByFamily.get(f.family);
    if (!set) {
      set = new Set<number>();
      weightsByFamily.set(f.family, set);
    }
    set.add(f.weight);
  }
  const availableFonts = [...weightsByFamily.entries()].map(
    ([fam, ws]) => `${fam} (weights: ${[...ws].sort((a, b) => a - b).join(", ")})`,
  );
  const rules = loadBespokeDesignRules();

  if (run.step === "research") {
    const budget = bespokePageBudget(
      s.products.length,
      s.facts.filter((f) => f.status === "confirmed").length,
    );
    return {
      system:
        `${rules}\n\nYou are planning a bespoke B2B export website in native language "${lang}". ` +
        `Return ONLY valid JSON matching the research plan shape (keywords, clusters, nodes, strategy). ` +
        `${budget.guidance} Never invent numeric claims or certifications.`,
      input: {
        task: "research",
        renderMode: "bespoke",
        language: lang,
        pageBudget: budget,
        site: {
          name: site.name,
          language: lang,
          targetMarkets: site.targetMarkets,
          businessBrief: site.businessBrief ?? "",
          buyerProfile: site.buyerProfile ?? null,
        },
        products: s.products,
        facts: s.facts,
        referenceResearch: unit.referenceResearch ?? [],
      },
    };
  }

  const isDesignHome =
    run.step === "design" && (!unit.pageKind || unit.pageKind === "home");
  const isDesignDetail = run.step === "design" && unit.pageKind === "detail";
  const directionHint =
    unit.directionKey === "alternate"
      ? "ALTERNATE DIRECTION: Create a fundamentally DIFFERENT spatial layout, tonal polarity (light vs dark or warm vs crisp), typographic scale, and header behavior from the primary direction."
      : "PRIMARY DIRECTION: Author an unmistakable, museum-grade brand identity and spatial grid tailored to the actual products and target buyers.";

  const sharedDesign =
    site.bespokeDesignSystem ??
    (isDesignDetail
      ? (run.steps.find(
          (st) => st.directionKey === unit.directionKey && st.pageKind === "home",
        )?.output as { bespokeDesignSystem?: BespokeDesignSystem } | null)
          ?.bespokeDesignSystem
      : null);

  const availableAssets = [
    ...new Set([
      ...s.products.flatMap((p) => p.assetIds ?? []),
      ...Object.values(unit.generatedImages ?? {}),
    ]),
  ];
  const sampleFact = s.facts.find((f) => f.status === "confirmed");
  const sampleAsset = availableAssets[0] ?? "660000000000000000000001";
  const allowedPaths = (site.plan?.nodes ?? []).map((n) => n.path);
  const choreography = bespokeRoleChoreography(unit.node, unit.directionKey, site);
  const hasStyleRefs = (site.styleReferenceAssetIds?.length ?? 0) > 0;

  const system =
    `${rules}\n\n` +
    `Target native language: "${lang}". Write ALL public copy fluently in "${lang}".\n` +
    `Available local self-hosted font families (use ONLY these or generic sans-serif/serif/monospace fallbacks): ${availableFonts.join(", ")}.\n` +
    `Allowed internal <a href="..."> paths (use ONLY these exact paths or #section-id anchors): ${allowedPaths.join(", ") || "/"}.\n` +
    `Allowed image asset IDs (use ONLY src="asset://<id>" from this exact list): ${availableAssets.join(", ") || "(none — omit <img> if empty)"}.\n` +
    `ART-DIRECTOR SPATIAL CHOREOGRAPHY FOR THIS PAGE (${choreography.roleArchetype}):\n` +
    choreography.forbiddenPatterns.map((fp) => `- ${fp}`).join("\n") +
    "\n" +
    choreography.acts.map((act) => `- ${act}`).join("\n") +
    "\n" +
    `FACT GROUNDING (STRICTLY ENFORCED): NEVER invent any numeric figure, weight, percentage, year, certification, MOQ, capacity, or lead time. CRITICAL: input.products[].description/specs/moq/leadTime are UNCONFIRMED background notes — NEVER copy ANY number, hour count, weight, ratio, or dimension from input.products unless that EXACT figure also appears in input.facts (status=confirmed)! Also NEVER write unconfirmed spelled-out English number words ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "hundred", "thousand") anywhere in prose, headings, or img alt text (use qualitative words like "single", "core", "dedicated", "selected", "multiple", "several" instead) unless that exact number exists in input.facts (status=confirmed)! You may write the exact confirmed values from input.facts verbatim in clean prose (the compiler automatically binds verified facts) OR use {{fact:<exact-24-hex-id>}} copied character-for-character from input.facts[].id` +
    (sampleFact
      ? ` (example: "${sampleFact.value}${sampleFact.unit ? " " + sampleFact.unit : ""}" or {{fact:${sampleFact.id}}})`
      : "") +
    `. NEVER alter a single character of a 24-hex fact ID or asset ID. Tag pure decorative step markers like 01/02/03 with data-gs-decorative-index.\n` +
    `SECURITY & CRAFT BUDGET (STRICTLY ENFORCED): Zero <script>, zero <iframe>, zero <style>, zero <form>, zero <input>, zero <textarea>, zero <select>, zero <label>, zero style="...", zero on* attributes, zero javascript:, zero url(...) or @import in CSS, zero external http(s):// image URLs. For the inquiry/RFQ form, output ONLY an empty <div data-gs-inquiry-mount="true"></div> — NEVER author <form>/<input>/<textarea>/<label> tags yourself. For inline <svg viewBox="..."> schematics, use ONLY <g>, <path>, <rect>, <circle>, <ellipse>, <line>, <polyline>, <polygon> (<= 32 shapes, ZERO <text> inside <svg>). CRAFT BUDGET: Author rich, tactile, high-taste CSS (hover transitions, elevation, dark/light theater contrast, custom SVG schematics, and data-gs-* interactions) within BRAND_CSS <= 150 lines, PAGE_HTML <= 240 lines, PAGE_CSS <= 165 lines (total response under 22,000 characters, zero verbose CSS comments).\n` +
    (isDesignHome
      ? `${directionHint}\n` +
        (hasStyleRefs
          ? `PRIVATE STYLE REFERENCES ATTACHED: Study the visual mood, spatial proportions, surface textures, and typographic restraint of the attached reference images (NEVER copy competitor names or logos).\n`
          : "") +
        `Output ALL required envelope markers on their own lines (no extra commentary outside markers):\n` +
        `<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<DESIGN_MANIFESTO>>>\n<<<LIGHTING_MOOD>>> (one of: nordic-daylight | clinical-bright | architectural-warm | studio-minimal | industrial-crisp | cinematic-dark)\n` +
        (site.logoId
          ? ""
          : `<<<BRAND_MARK_JSON>>> (JSON with viewBox:"0 0 40 40", concept, wordmarkCase:"upper"|"original", wordmarkTracking:"tight"|"normal"|"wide", primitives:[1-12 geometric shapes inside [4,36] using path/circle/rect/line/polygon/polyline])\n`) +
        `<<<BRAND_CSS>>> (define :root variables, body background/color/font, AND locked site-wide h1/h2/h3/eyebrow typography using ONLY listed font weights — hero h1 <= 60px, h2 <= 42px, h3 <= 26px — plus header, mobile drawer [data-gs-nav-drawer], and footer styles; restrained @keyframes motion allowed on opacity/transform/clip-path/stroke-dashoffset; NEVER set html { scroll-behavior: smooth })\n<<<HEADER_HTML>>> (include <a href="/">{{brand-mark}}</a>, desktop <nav> links from siteMap, AND mobile menu trigger <button type="button" data-gs-nav-toggle aria-expanded="false" aria-controls="mobile-nav">Menu</button> plus <div id="mobile-nav" data-gs-nav-drawer hidden><button type="button" data-gs-nav-close aria-label="Close">×</button><nav>...</nav></div> with all primary nav links)\n<<<FOOTER_HTML>>>\n<<<PAGE_HTML>>> (follow the exact Act-by-Act Spatial Choreography above with semantic <section data-section-id="..."> blocks, <img src="asset://${sampleAsset}" alt="...">, custom inline <svg> schematic, live data-gs-* interaction, data-editable="..." slots, and <div data-gs-inquiry-mount="true"></div>)\n<<<PAGE_CSS>>> (rich layout, dark/light contrast, hover states, optional subtle @keyframes + [data-gs-reveal] polish, and @media (max-width: 820px) responsive rules; balanced aspect-ratio 16/10 or 4/3 on photo frames)`
      : `Inherit the approved site design system (brandCss, headerHtml, footerHtml, designManifesto) without repeating <header>/<footer> markup. CRITICAL: Follow the exact Act-by-Act Spatial Choreography above so this page role has its own unmistakable opening architecture (do NOT copy a generic 50/50 split hero!), while keeping identical h1/h2/h3 font-family, weight, and scale from brandCss. ` +
        `Output ONLY these 4 markers on their own lines:\n<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<PAGE_HTML>>> (semantic <section data-section-id="..."> blocks following this role's spatial choreography, data-editable slots, asset://<id> images where appropriate, {{fact:<id>}} citations)\n<<<PAGE_CSS>>> (page layout CSS + @media (max-width: 820px) responsive rules)`) +
    (unit.validationFeedback?.length
      ? `\n\nPREVIOUS ATTEMPT FAILED COMPILER/FACT CHECKS — FIX EVERY ISSUE STRICTLY (output ALL required <<<MARKER>>> sections on their own lines, and remove or replace any listed offendingToken with confirmed facts or qualitative wording):\n${JSON.stringify(unit.validationFeedback.slice(0, 12))}`
      : "");

  return {
    system,
    input: {
      task: run.step,
      bespokeEnvelope: true,
      renderMode: "bespoke",
      language: lang,
      directionKey: unit.directionKey ?? null,
      pageKind: unit.pageKind ?? null,
      node: sanitizeBespokeNode(unit.node),
      spatialChoreography: choreography,
      site: {
        name: site.name,
        language: lang,
        brandColor: site.brandColor,
        logoId: site.logoId,
        targetMarkets: site.targetMarkets,
        businessBrief: site.businessBrief ?? "",
        buyerProfile: site.buyerProfile ?? null,
        siteMap: (site.plan?.nodes ?? []).map((n) => ({
          key: n.key,
          path: n.path,
          type: n.type,
          title: n.title,
        })),
      },
      sharedDesignSystem: sharedDesign
        ? {
            designManifesto: sharedDesign.designManifesto,
            brandCss: sharedDesign.brandCss,
          }
        : null,
      products: s.products,
      facts: s.facts,
      availableAssetIds: availableAssets,
      ...(unit.instructions ? { instruction: unit.instructions } : {}),
    },
  };
}

export type ParsedBespokeAgentResult = {
  page: v.PageInput;
  bespokeDesignSystem?: BespokeDesignSystem;
  lightingMood?: z.infer<typeof lightingMoodSchema>;
  label?: string;
  rationale?: string;
  compilerErrors: Array<{ code: string; detail: string }>;
};

/**
 * Converts a model's `<<<SECTION>>>` envelope output (or structured JSON fallback)
 * into a validated `PageInput` with `bespokeSource`, optional `bespokeDesignSystem`,
 * and deterministic compiler error diagnostics for bounded self-repair.
 */
export function parseBespokeAgentOutput(
  rawOutput: unknown,
  run: AgentRunDoc,
  unit: AgentStepUnit,
): ParsedBespokeAgentResult {
  const rawText =
    typeof rawOutput === "string"
      ? rawOutput
      : rawOutput &&
          typeof rawOutput === "object" &&
          typeof (rawOutput as { rawEnvelope?: unknown }).rawEnvelope === "string"
        ? (rawOutput as { rawEnvelope: string }).rawEnvelope
        : "";

  const env = parseBespokeEnvelope(rawText);
  let pageHtml = env.pageHtml?.trim() ?? "";
  const pageCss = env.pageCss?.trim() ?? "";

  // Repair unique 1-char hex typos in {{fact:<24-hex>}} or asset://<24-hex> against
  // this run's frozen snapshot (e.g. timestamp tick 6b20b92a -> 6b20b92b). Never invents IDs.
  const repairHexId = (bad: string, validIds: string[]): string | null => {
    const low = bad.toLowerCase();
    if (validIds.includes(low)) return low;
    const close = validIds.filter((cand) => {
      if (cand.length !== low.length) return false;
      let diff = 0;
      for (let i = 0; i < cand.length; i++) if (cand[i] !== low[i]) diff++;
      return diff === 1;
    });
    return close.length === 1 ? close[0] : null;
  };
  const validFactIds = run.inputSnapshot.facts
    .filter(
      (f) =>
        f.status === "confirmed" ||
        (!!run.inputSnapshot.site.demoMode && f.status === "candidate"),
    )
    .map((f) => String(f.id).toLowerCase());
  const validAssetIds = [
    ...new Set([
      ...run.inputSnapshot.products.flatMap((p) => p.assetIds ?? []),
      ...Object.values(unit.generatedImages ?? {}),
    ]),
  ].map((id) => String(id).toLowerCase());
  pageHtml = pageHtml
    .replace(/\{\{\s*fact:([a-f0-9]{24})\s*\}\}/gi, (m, id: string) => {
      const fixed = repairHexId(id, validFactIds);
      return fixed ? `{{fact:${fixed}}}` : m;
    })
    .replace(/asset:\/\/([a-f0-9]{24})/gi, (m, id: string) => {
      const fixed = repairHexId(id, validAssetIds);
      return fixed ? `asset://${fixed}` : m;
    });

  const refs = extractBespokeReferences(pageHtml);

  const lightingParsed = env.lightingMood
    ? lightingMoodSchema.safeParse(env.lightingMood.trim().toLowerCase())
    : null;

  let brandMark: z.infer<typeof bespokeBrandMarkSpecSchema> | undefined;
  if (env.brandMarkJson && !run.inputSnapshot.site.logoId) {
    try {
      const parsed = bespokeBrandMarkSpecSchema.safeParse(
        JSON.parse(env.brandMarkJson),
      );
      if (parsed.success) brandMark = parsed.data;
    } catch {
      // Malformed optional brandMark cleanly falls back to deterministic wordmark
    }
  }

  let bespokeDesignSystem: BespokeDesignSystem | undefined;
  if (env.designManifesto || env.brandCss || env.headerHtml || env.footerHtml) {
    const candidate = {
      version: "bespoke-v1" as const,
      designManifesto: (
        env.designManifesto ||
        "Original bespoke spatial design system tailored to brand identity."
      ).slice(0, 2000),
      brandCss: (env.brandCss ?? "").slice(0, 24000),
      headerHtml: (env.headerHtml ?? "").slice(0, 12000),
      footerHtml: (env.footerHtml ?? "").slice(0, 12000),
      ...(brandMark ? { brandMark } : {}),
      ...(lightingParsed?.success ? { lightingMood: lightingParsed.data } : {}),
    };
    bespokeDesignSystem = bespokeDesignSystemSchema.parse(candidate);
  }

  const bespokeSource: BespokeSource = bespokeSourceSchema.parse({
    version: "bespoke-v1",
    html: pageHtml,
    css: pageCss.slice(0, 24000),
    sections: refs.sections.slice(0, 24),
  });

  // Resolve bound fact refs from snapshot facts for `{{fact:id}}` slots AND
  // automatically bind eligible confirmed facts whose exact values/tokens are
  // literally quoted in the page text (mirrors S36 completeFactRefs without
  // ever inventing claims or weakening unverified number gates).
  const factRevMap = new Map(
    run.inputSnapshot.facts.map((f) => [String(f.id), Number(f.revision ?? 1)]),
  );
  const allRefs = new Map<string, { factId: string; revision: number }>();
  for (const r of refs.factRefs) allRefs.set(`${r.factId}:${r.revision}`, r);
  for (const id of refs.factSlotIds) {
    const rev = factRevMap.get(id);
    if (rev) allRefs.set(`${id}:${rev}`, { factId: id, revision: rev });
  }

  const title = (env.title || unit.node?.title || run.inputSnapshot.site.name)
    .trim()
    .slice(0, 100);
  const metaDescription = (env.metaDescription || title).trim().slice(0, 200);

  const plainCorpus = [
    title,
    metaDescription,
    pageHtml.replace(/<[^>]+>/g, " "),
  ]
    .join(" ")
    .toLowerCase();
  const plainNoComma = plainCorpus.replace(/(\d),(?=\d{3}\b)/g, "$1");
  const eligibleProductIds = new Set(
    (run.inputSnapshot.site.productIds ?? []).map(String),
  );
  for (const f of run.inputSnapshot.facts) {
    const citable =
      f.status === "confirmed" ||
      (!!run.inputSnapshot.site.demoMode && f.status === "candidate");
    if (!citable) continue;
    if (f.subjectType === "product") {
      if (!f.subjectId || !eligibleProductIds.has(String(f.subjectId))) continue;
      if (unit.node?.productId && String(f.subjectId) !== String(unit.node.productId)) {
        continue;
      }
    }
    const valOnly = String(f.value ?? "").trim().toLowerCase();
    if (!valOnly) continue;
    const rawVal = `${valOnly} ${String(f.unit ?? "").trim().toLowerCase()}`.trim();
    const nums = [
      ...new Set(
        (rawVal.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, "")),
      ),
    ];
    const tokens = rawVal
      .split(/[,;/]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
    const matched =
      plainCorpus.includes(valOnly) ||
      plainCorpus.includes(rawVal) ||
      tokens.some((tok) => plainCorpus.includes(tok)) ||
      (nums.length > 0 &&
        nums.some((n) =>
          new RegExp(`(?<!\\d)${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`).test(
            plainNoComma,
          ),
        ));
    if (matched) {
      const rev = Number(f.revision ?? 1);
      allRefs.set(`${f.id}:${rev}`, { factId: String(f.id), revision: rev });
    }
  }

  const page: v.PageInput = {
    title,
    metaDescription,
    presentation: {
      navigationLabel: (unit.node?.title || title).slice(0, 24),
      headline: title.slice(0, 100),
      summary: metaDescription.slice(0, 240) || title,
      primaryActionLabel: "Request a quote",
      visualStyle: "minimal",
      heroLayout: "editorial",
      designNotes: (
        bespokeDesignSystem?.designManifesto ??
        "Bespoke studio page layout"
      ).slice(0, 500),
    },
    bespokeSource,
    refs: [...allRefs.values()].slice(0, 50),
    blocks: [],
  };

  // Dry-run compile against frozen snapshot to surface exact compiler security/slot errors
  const snapAssets: Snapshot["assets"] = {};
  for (const id of [
    ...run.inputSnapshot.products.flatMap((p) => p.assetIds ?? []),
    ...Object.values(unit.generatedImages ?? {}),
  ]) {
    if (!id) continue;
    snapAssets[String(id)] = {
      path: "/assets/" + id,
      width: 1200,
      height: 800,
    };
  }
  const drySnapshot: Snapshot = {
    site: {
      id: run.inputSnapshot.site.id,
      name: run.inputSnapshot.site.name,
      renderMode: "bespoke",
      language: run.inputSnapshot.site.language,
      brandColor: run.inputSnapshot.site.brandColor,
      logoId: run.inputSnapshot.site.logoId,
      bespokeDesignSystem:
        bespokeDesignSystem ?? run.inputSnapshot.site.bespokeDesignSystem ?? null,
    },
    pages: [{ path: unit.node?.path ?? "/", type: unit.node?.type ?? "home", title, blocks: [], bespokeSource }],
    products: [],
    facts: run.inputSnapshot.facts.map((f) => ({
      id: f.id,
      type: f.type,
      value: f.value,
      unit: f.unit,
      status: f.status,
      revision: f.revision,
    })),
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    assets: snapAssets,
    createdAt: "",
  };
  const compiled = compileBespokePage(drySnapshot, drySnapshot.pages[0], {
    preview: true,
    includeFontFaces: false,
  });
  const compilerErrors: Array<{ code: string; detail: string }> = [
    ...compiled.errors,
  ];
  if (pageHtml && !/\{[\s\S]*\}/.test(pageCss)) {
    compilerErrors.push({
      code: "MISSING_PAGE_CSS",
      detail:
        "<<<PAGE_CSS>>> is missing or contains no CSS rules; output complete page layout and responsive CSS under <<<PAGE_CSS>>>.",
    });
  }

  return {
    page,
    ...(bespokeDesignSystem ? { bespokeDesignSystem } : {}),
    ...(lightingParsed?.success ? { lightingMood: lightingParsed.data } : {}),
    label:
      unit.directionKey === "alternate"
        ? "Bespoke Alternate Direction"
        : "Bespoke Primary Direction",
    rationale: bespokeDesignSystem?.designManifesto?.slice(0, 500) ?? title,
    compilerErrors,
  };
}
