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
  type LightingMood,
} from "../creative-compiler.service";
import { bespokeBrandMarkSpecSchema } from "../svg-logo-compiler.service";
import type { AssetPhotometry } from "../media-photometry.service";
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
  defaultLightingMood: LightingMood;
  roleArchetype: string;
  forbiddenPatterns: string[];
  acts: string[];
};

/**
 * S68-B: Six genuinely orthogonal Western Flagship visual paradigms spanning
 * obsidian architectural power, pure-white clinical precision, sunlit European
 * editorial luxury, sculptural dark hardware monoliths, and modern commercial matrices.
 * Zero Swiss-mono / 2x2 factory-box / mandatory wireframe-SVG cliché patterns.
 */
const BESPOKE_HOME_MOVEMENTS: readonly HomeMovementSpec[] = [
  {
    id: "full-bleed-atmospheric-power",
    polarity: "dark",
    defaultLightingMood: "cinematic-dark",
    roleArchetype:
      "Full-Bleed Dark Architectural Flagship (Dark) + Commercial Application Verticals + High-Contrast Specification Proof",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: Do NOT use warm cream paper (#F5F4F1), floating 2x2 factory stat boxes in the Hero, or a small boxed right-side photo with dead whitespace above it!",
      "STRICTLY FORBIDDEN: Do NOT use JetBrains Mono for top navigation links or primary buttons; keep JetBrains Mono strictly for optional SKU/spec codes.",
    ],
    acts: [
      "Opening Stage (Full-Bleed Atmospheric Hero, min-height 94svh): Edge-to-edge widescreen hero photograph (<img fetchpriority=\"high\">, position:absolute; inset:0; width:100%; height:100%; object-fit:cover) with calibrated directional scrim keeping right-side equipment/subject crisp; bold display headline (Archivo/Oswald/Barlow Condensed, clamp(44px, 5.8vw, 94px), bounded inside left max-width 45% so text never touches right-side subject), concise commercial positioning, and sharp tactile CTAs.",
      "Commercial Application / Space Verticals: Interactive <div data-gs-tabs> split letting B2B buyers self-select their commercial environment or application scenario alongside full-bleed product/context photography.",
      "Filterable Equipment / Product Lineup: Clean <section data-gs-filter-group> with sharp proportional filter tabs and cohesive studio product tiles harmonized to each photo's background tone.",
      "Customization / Engineering Proof & High-Contrast Specification Band: Abrupt tonal contrast shift (light platinum or deep charcoal) presenting verified compliance/testing facts and an expandable <div data-gs-accordion> technical specification dossier.",
      "Elevated Project Quotation Studio: Clean 2-column closing conversion band housing <div data-gs-inquiry-mount=\"true\"></div> with zero fabricated client names or placeholder emails.",
    ],
  },
  {
    id: "luminous-clinical-pure-white",
    polarity: "light",
    defaultLightingMood: "clinical-bright",
    roleArchetype:
      "Pure-White Clinical & Precision Hardware Flagship (Light) + Interactive System Ecosystem + Deep-Contrast Evidence Band",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: NEVER put a dark black overlay scrim on a bright-clean photograph or use beige/cream paper (#F5F4F1)!",
      "STRICTLY FORBIDDEN: ZERO JetBrains Mono eyebrows/nav/buttons — use crisp humanist/geometric typography (Outfit, Archivo, Manrope, DM Sans) with pure white #FFFFFF canvas and cool platinum #F4F7FA surfaces.",
    ],
    acts: [
      "Opening Stage (Luminous Pure-White Architectural Hero): Edge-to-edge bright architectural/studio hero photograph melting effortlessly into #FFFFFF; dark authoritative display headline (Archivo/Outfit/Plus Jakarta Sans, clamp(44px, 5.5vw, 88px), max-width 44% on the bright left space), calm clinical/precision value statement, crisp primary/secondary CTAs, and clean 3-item system index strip along the lower fold.",
      "Interactive Platform / Ecosystem Explorer: Asymmetric 5/7 <div data-gs-tabs> workspace comparing core hardware systems with crisp 3:2 studio plates on cool platinum panels.",
      "Deep-Contrast Diagnostic / Engineering Evidence Band: Full-width midnight navy/obsidian contrast band foregrounding 1 oversized verified accuracy/performance figure alongside clean typographic proof rows (no boxed cards).",
      "Open Workflow & Regulatory/Compliance Accordion: Clean horizontal 3-stage workflow + 2-column sticky compliance <div data-gs-accordion> dossier.",
      "Lifecycle Uptime Promise & Consultation Desk: Clean closing evaluation band housing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "sunlit-architectural-editorial",
    polarity: "light",
    defaultLightingMood: "architectural-warm",
    roleArchetype:
      "Sunlit European Architectural Atelier (Warm Editorial) + Tactile Material Library + Frameless Lookbook",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: Do NOT use coder monospace kickers, SaaS pill badges, 1px wireframe 2x2 tables, or boxed card wallpaper!",
      "NEVER crop widescreen architectural photography into tall skinny strips!",
    ],
    acts: [
      "Opening Stage (100vw Full-Bleed Sunlit Editorial Hero): Slim serene architectural header above a sweeping full-bleed 16:9 natural-light photograph; monumental editorial serif headline (Instrument Serif / Playfair Display / Cormorant Garamond, clamp(46px, 6vw, 96px), max-width 13ch) over a soft feathered directional gradient, single crisp DM Sans/Manrope sentence, and restrained ghost CTA + subtle specification link.",
      "Editorial Context Switcher: Asymmetric 64/36 split pairing a large edge-bleeding architectural plate with stacked oversized serif <div data-gs-tabs> environment labels.",
      "Tactile Material & Finish Library: Right-bleeding macro texture/craft photograph paired with a refined <div data-gs-accordion> specification breakdown.",
      "Frameless Staggered Collections & Deep-Tone Compliance Band: Clean frameless lookbook plates (<section data-gs-filter-group>) followed by an atmospheric deep-ink compliance/engineering proof band and centered specification closing studio housing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "obsidian-sculptural-monolith",
    polarity: "dark",
    defaultLightingMood: "cinematic-dark",
    roleArchetype:
      "Obsidian Sculptural Hardware Stage (Dark) + Panoramic Showcase + Crisp Architectural Dossier",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: NEVER dilute dark sculptural authority with cluttered SaaS badges, neon gradients, or repetitive equal-box grids!",
    ],
    acts: [
      "Opening Stage (Sculptural Obsidian Hero, min-height 94svh): Deep jet-black/charcoal stage framing a bold geometric display headline (Syne / Space Grotesk / Archivo, clamp(46px, 6vw, 96px)) beside or over a rim-lit wide flagship photograph with refined motion ([data-gs-reveal]).",
      "Asymmetric Flagship Lookbook: Dramatic scale contrast — one commanding horizontal flagship feature (1.2fr 0.8fr, aspect-ratio 16/10) followed by offset secondary plates with verified specifications.",
      "Interactive Customization / Configuration Studio: Interactive <div data-gs-tabs> comparing configurations, finishes, or OEM programmes cleanly without clutter.",
      "High-Contrast Light Dossier & Quotation Studio: Crisp daylight-contrast specification & verification band flowing into <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "commercial-precision-matrix",
    polarity: "light",
    defaultLightingMood: "industrial-crisp",
    roleArchetype:
      "North American Commercial Engineering Flagship (Crisp White/Slate) + Interactive Product Matrix + Auditable Spec Dossier",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: NEVER leave a dead empty void above a bottom-aligned hero photo or dump a 2x2 factory table into the Hero fold!",
      "Keep top navigation to 4-5 concise commercial links — zero 7-link factory clutter.",
    ],
    acts: [
      "Opening Stage (Full-Height Edge-to-Edge Split or Full-Bleed Architectural Hero): High-trust crisp white/cool-slate commercial opening with bold Outfit/Archivo/Manrope display typography (clamp(42px, 5.2vw, 84px)), full-bleed edge-to-edge photography filling 100% of its visual column height cleanly, and clear primary RFQ + specification CTAs.",
      "Filterable Commercial Lineup (<section data-gs-filter-group>): Crisp product cards (aspect-ratio 4/3 or 16/10) with SKU traceability and direct links.",
      "Interactive Buyer Programme & Compliance Matrix: High-contrast dark slate band featuring <div data-gs-tabs> comparing buyer programmes or technical capabilities + verified certification rows.",
      "Direct Procurement Qualification & Quotation Desk: Clean 2-column closing band containing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
  {
    id: "editorial-noir-atelier",
    polarity: "dark",
    defaultLightingMood: "cinematic-dark",
    roleArchetype:
      "High-Contrast Editorial Monograph (Dark) + Gallery Lookbook Contrast + Bespoke Trade Desk",
    forbiddenPatterns: [
      "STRICTLY FORBIDDEN: NEVER repeat identical 1px boxed cards across consecutive bands — alternate deep tonal bands with luminous gallery paper bands!",
    ],
    acts: [
      "Opening Stage (Asymmetric Editorial Noir Opener, min-height 92svh): Deep charcoal/espresso monograph opener pairing refined high-contrast display typography (Playfair Display / Instrument Serif / Syne) with a wide atmospheric full-bleed or edge-bleeding 16:10 hero photograph.",
      "Luminous Gallery Lookbook Shift: Abrupt polarity shift onto a clean light architectural surface displaying a staggered product lookbook with crisp proportional captions.",
      "Interactive Craft & Technical Architecture: Tabbed programme explorer (<div data-gs-tabs>) paired with verified tolerance/compliance evidence rows.",
      "Elevated Trade Consultation Desk: Architectural closing conversion studio housing <div data-gs-inquiry-mount=\"true\"></div>.",
    ],
  },
];

export function selectHomeMovementsForSite(site: {
  id?: string;
  name?: string;
  businessBrief?: string;
  targetMarkets?: string[];
  mediaPhotometry?: AssetPhotometry[];
}): { primary: HomeMovementSpec; alternate: HomeMovementSpec } {
  const seed = `${site.id ?? ""}|${site.name ?? ""}|${site.businessBrief ?? ""}`;
  const digest = createHash("sha256").update(seed).digest();
  const text = `${site.name ?? ""} ${site.businessBrief ?? ""}`.toLowerCase();

  const darkPool = BESPOKE_HOME_MOVEMENTS.filter((m) => m.polarity === "dark");
  const lightPool = BESPOKE_HOME_MOVEMENTS.filter((m) => m.polarity === "light");

  // S68-B: Harmonize primary polarity with real widescreen photography photometry first,
  // then natural industry affinity, while ALWAYS guaranteeing alternate flips polarity & grammar.
  const widePhoto = site.mediaPhotometry?.find((m) => m.orientation === "widescreen");
  let preferLightPrimary = digest[0] % 2 === 0;
  if (widePhoto?.visualTone === "dark-moody") {
    preferLightPrimary = false;
  } else if (widePhoto?.visualTone === "bright-clean" || widePhoto?.visualTone === "warm-natural") {
    preferLightPrimary = true;
  } else if (
    /(medical|clinical|pharma|dental|diagnostic|nordic|furniture|outdoor|terrace|hospitality|ceramic|linen|paper|atelier|architectural)/i.test(
      text,
    )
  ) {
    preferLightPrimary = true;
  } else if (
    /(foundry|strength|fitness|gym|barbell|kettlebell|audio|acoustic|luxury|aerospace|laser|cnc|robotics|automotive|espresso|watch|optics)/i.test(
      text,
    )
  ) {
    preferLightPrimary = false;
  }

  const primaryPool = preferLightPrimary ? lightPool : darkPool;
  const alternatePool = preferLightPrimary ? darkPool : lightPool;

  let primary = primaryPool[digest[1] % primaryPool.length];
  // Match specific movement nuance when bright-clean clinical or warm-natural editorial photo is present
  if (preferLightPrimary && (widePhoto?.visualTone === "bright-clean" || /(medical|clinical|dental|diagnostic)/i.test(text))) {
    primary = lightPool.find((m) => m.id === "luminous-clinical-pure-white") ?? primary;
  } else if (preferLightPrimary && (widePhoto?.visualTone === "warm-natural" || /(furniture|outdoor|terrace|hospitality|atelier|architectural)/i.test(text))) {
    primary = lightPool.find((m) => m.id === "sunlit-architectural-editorial") ?? primary;
  } else if (!preferLightPrimary && /(foundry|strength|fitness|gym|industrial|cnc|automotive|laser)/i.test(text)) {
    primary = darkPool.find((m) => m.id === "full-bleed-atmospheric-power") ?? primary;
  }

  const alternate = alternatePool[digest[2] % alternatePool.length];
  return { primary, alternate };
}

function bespokeRoleChoreography(
  node: AgentStepUnit["node"],
  directionKey?: string | null,
  site?: {
    id?: string;
    name?: string;
    businessBrief?: string;
    targetMarkets?: string[];
    mediaPhotometry?: AssetPhotometry[];
  },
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
        "STRICTLY FORBIDDEN: Do NOT open the Catalog page with a generic 50/50 split marketing hero!",
      ],
      acts: [
        "Act 1 (Compact Architectural Index Bar + Live Filter Toolbar): Wrap the catalog in <section data-gs-filter-group> with a sharp title, live item counter (<span data-gs-filter-count>), and interactive proportional filter tabs (<button data-gs-filter-btn=\"all\">All</button> plus category/series tags).",
        "Act 2 (Filterable Product Gallery): Cohesive product plates (<article data-gs-filter-item=\"tag\">) with aspect-ratio 4/3 or 16/10 framing harmonized to each image's tone, verified specifications, and direct detail links.",
        "Act 3 (Side-by-Side Technical Comparison Table & RFQ Mount): Clean specification <table> comparing verified parameters/MOQs + <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "product") {
    return {
      roleArchetype: "2-Column Industrial Product Studio & Interactive Configuration Desk",
      forbiddenPatterns: [
        "STRICTLY FORBIDDEN: Do NOT use a generic landing-page marketing hero! Open as an authentic flagship product specification studio.",
      ],
      acts: [
        "Act 1 (Breadcrumb + 2-Column Product Studio): Left column holds a generous framed 4/3 or 16/10 studio product plate harmonized with the image tone; right column holds SKU tag, h1, commercial quick-facts summary (verified specs/MOQ/lead time), interactive <div data-gs-tabs> switching buyer configurations or programme options, and primary RFQ CTA.",
        "Act 2 (Engineering Specification Matrix & Compliance Dossier): Structured technical parameter table, verified production/testing notes, cross-links to sibling SKUs, and <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "faq" || p.includes("faq") || k.includes("faq")) {
    return {
      roleArchetype: "Pure Typographic Accordion Dossier (Zero Hero Photo)",
      forbiddenPatterns: [
        "STRICTLY FORBIDDEN: ZERO <img> hero photos on the FAQ page! Never paste a 50/50 split photo banner on FAQ!",
      ],
      acts: [
        "Act 1 (Pure Typographic Masthead): Crisp editorial title, procurement lead paragraph, and quick anchor links on a clean typographic grid.",
        "Act 2 (2-Column Sticky Directory + Interactive <div data-gs-accordion> Drawers): Left 280px column holds topic jump links & a compact verified commercial terms card; right column holds grouped <details><summary>...</summary>...</details> accordion drawers inside <div data-gs-accordion>.",
        "Act 3 (Compact Direct Quotation Strip): Clean closing conversion bar with <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "certifications" || p.includes("qualit") || p.includes("cert") || p.includes("regulat")) {
    return {
      roleArchetype: "High-Contrast Audit & Compliance Dossier",
      forbiddenPatterns: ["Do NOT repeat a generic split hero — open with a high-contrast compliance dossier masthead!"],
      acts: [
        "Act 1 (Contrast Compliance Masthead): Authoritative header with verified audit/regulatory scope summary and clickable dossier anchors.",
        "Act 2 (Compliance & Testing Evidence Dossier): Structured compliance rows or <div data-gs-accordion> documentation breakdown + vendor onboarding <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (t === "contact" || p.includes("contact") || p.includes("quote")) {
    return {
      roleArchetype: "Direct 2-Column Export & Consultation Desk (Zero Marketing Hero)",
      forbiddenPatterns: ["STRICTLY FORBIDDEN: No filler 50/50 photo hero above the contact desk — open directly into the 2-column RFQ & evaluation workspace!"],
      acts: [
        "Act 1 (2-Column Procurement & Evaluation Desk): Left column presents verified export terms, sample evaluation guidance, and quotation checklist (zero fabricated contact emails or addresses not in input.facts); right column houses an elevated architectural card containing <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  if (p.includes("private-label") || p.includes("oem") || p.includes("custom") || k.includes("oem") || k.includes("private") || k.includes("custom")) {
    return {
      roleArchetype: "Custom Engineering / Finish Studio & Interactive Programme Configurator",
      forbiddenPatterns: ["Avoid plain static wireframe boxes — lead with authentic material/tooling photography and interactive data-gs-tabs!"],
      acts: [
        "Act 1 (Editorial Studio Opener): Full-bleed or asymmetric editorial introduction to customization, finishes, or OEM engineering programmes.",
        "Act 2 (Interactive Configuration Matrix): <div data-gs-tabs> switching customization options (tooling, finishes, branding, or packaging) alongside verified lead-time and sampling clarity.",
        "Act 3 (Elevated Quotation Studio): Clean closing conversion desk housing <div data-gs-inquiry-mount=\"true\"></div>.",
      ],
    };
  }

  return {
    roleArchetype: "Editorial Monograph Essay & Facility Authority Ledger",
    forbiddenPatterns: ["Do NOT repeat the homepage hero — open as an editorial monograph with panoramic 16:9 plate!"],
    acts: [
      "Act 1 (Monograph Masthead + Panoramic 16:9 Plate): Editorial narrative header followed by a wide 16:9 atmospheric plate with clean caption.",
      "Act 2 (High-Contrast Authority Ledger & Quotation Studio): Contrast verified-facts band, concise capability story, and <div data-gs-inquiry-mount=\"true\"></div>.",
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
        `${rules}\n\nYou are planning a flagship Western B2B website in native language "${lang}". ` +
        `Think from first principles about how top 1% North American and European leaders in THIS SPECIFIC CATEGORY organize their commercial site (e.g., commercial spaces/applications, equipment/systems, custom tooling/finishes, clinical/technical proof, specifications) rather than generic factory boilerplate tabs. ` +
        `Keep primary top-level navigation lean (STRICTLY 4–5 concise destinations plus Contact/RFQ). ` +
        `Return ONLY valid JSON matching the research plan shape (keywords, clusters, nodes, strategy). ` +
        `${budget.guidance} Never invent numeric claims, client names, or certifications.`,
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

  const mediaPhotometry = [...(unit.mediaPhotometry ?? [])].sort((a, b) => {
    const rank = (s?: string) => (s === "purified" ? 0 : s === "raw" ? 2 : 1);
    return rank(a.purifyStatus) - rank(b.purifyStatus);
  });
  const photometryById = new Map(mediaPhotometry.map((m) => [m.assetId, m]));
  const rawAvailableAssets = [
    ...new Set([
      ...Object.values(unit.generatedImages ?? {}),
      ...s.products.flatMap((p) => p.assetIds ?? []),
    ]),
  ];
  const cleanAssets = rawAvailableAssets.filter(
    (id) => photometryById.get(id)?.purifyStatus !== "raw",
  );
  // Prefer purified / first-party assets ahead of unpurified "raw" harvested captures so third-party logos never leak onto storefronts.
  const availableAssets =
    cleanAssets.length > 0
      ? [...cleanAssets, ...rawAvailableAssets.filter((id) => !cleanAssets.includes(id))]
      : rawAvailableAssets;
  const hasRawAndClean =
    cleanAssets.length > 0 && cleanAssets.length < rawAvailableAssets.length;
  const sampleFact = s.facts.find((f) => f.status === "confirmed");
  const sampleAsset = availableAssets[0] ?? "660000000000000000000001";
  const allowedPaths = (site.plan?.nodes ?? []).map((n) => n.path);
  const choreography = bespokeRoleChoreography(unit.node, unit.directionKey, {
    ...site,
    mediaPhotometry,
  });
  const hasStyleRefs = (site.styleReferenceAssetIds?.length ?? 0) > 0;
  const hasVectorEmblem = !!(
    unit.vectorEmblem?.pathD ||
    sharedDesign?.vectorEmblem?.pathD ||
    site.bespokeDesignSystem?.vectorEmblem?.pathD
  );

  const system =
    `${rules}\n\n` +
    `Target native language: "${lang}". Write ALL public copy fluently in "${lang}".\n` +
    `Available local self-hosted font families (use ONLY these exact family names or generic sans-serif/serif/monospace fallbacks; NEVER reference Arial, Helvetica, or Impact): ${availableFonts.join(", ")}.\n` +
    `Allowed internal <a href="..."> paths (use ONLY these exact paths or #section-id anchors): ${allowedPaths.join(", ") || "/"}.\n` +
    `Allowed image asset IDs (use ONLY src="asset://<id>" from this exact list): ${availableAssets.join(", ") || "(none — omit <img> if empty)"}.\n` +
    (mediaPhotometry.length
      ? `MEASURED PHOTOGRAPHY PHOTOMETRY (CRITICAL — HARMONIZE CANVAS & HERO TO ACTUAL IMAGES): Inspect input.mediaPhotometry (orientation, visualTone, leftSideTone, purifyStatus). Place widescreen (aspectRatio >= 1.45) hero photography edge-to-edge full-bleed; match canvas polarity to visualTone (dark-moody -> dark stage; bright-clean -> crisp #FFFFFF/#F4F7FA with ZERO black scrim; warm-natural -> sweeping editorial warmth). Harmonize product card tile backgrounds to each product photo's visualTone so cutouts never look pasted on mismatched paper.` +
        (hasRawAndClean
          ? ` CLEAN-ASSET PRIORITY: NEVER place assets marked purifyStatus="raw" on hero banners or primary product cards when clean ("purified" or "none") assets exist — raw captures may still show unremoved third-party brand marks.`
          : "") +
        `\n`
      : "") +
    `ART-DIRECTOR SPATIAL CHOREOGRAPHY FOR THIS PAGE (${choreography.roleArchetype}):\n` +
    choreography.forbiddenPatterns.map((fp) => `- ${fp}`).join("\n") +
    "\n" +
    choreography.acts.map((act) => `- ${act}`).join("\n") +
    "\n" +
    `FACT GROUNDING & ZERO FABRICATION (STRICTLY ENFORCED): NEVER invent any numeric figure, weight, percentage, year, certification, MOQ, capacity, or lead time, AND NEVER invent fictional client/hotel/project names, street addresses, phone numbers, or placeholder email addresses unless explicitly present in input.facts! CRITICAL: input.products[].description/specs/moq/leadTime are UNCONFIRMED background notes — NEVER copy ANY number, hour count, weight, ratio, or dimension from input.products unless that EXACT figure also appears in input.facts (status=confirmed)! Also NEVER write unconfirmed spelled-out English number words ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "hundred", "thousand") anywhere in prose, headings, or img alt text (use qualitative words like "single", "core", "dedicated", "selected", "multiple", "several" instead) unless that exact number exists in input.facts (status=confirmed)! You may write exact confirmed values from input.facts verbatim OR use {{fact:<exact-24-hex-id>}} copied character-for-character from input.facts[].id` +
    (sampleFact
      ? ` (example: "${sampleFact.value}${sampleFact.unit ? " " + sampleFact.unit : ""}" or {{fact:${sampleFact.id}}})`
      : "") +
    `. NEVER alter a single character of a 24-hex fact ID or asset ID. Tag pure decorative step/index markers like 01/02/03 with data-gs-decorative-index.\n` +
    `SECURITY & CRAFT BUDGET (STRICTLY ENFORCED): Zero <script>, zero <iframe>, zero <style>, zero <form>, zero <input>, zero <textarea>, zero <select>, zero <label>, zero style="...", zero on* attributes, zero javascript:, zero url(...) or @import in CSS, zero external http(s):// image URLs. For the inquiry/RFQ form, output ONLY an empty <div data-gs-inquiry-mount="true"></div> — NEVER author <form>/<input>/<textarea>/<label> tags yourself. Keep z-index values between -1 and 60. CRAFT BUDGET: Author crisp, high-taste, compact production CSS (zero verbose comments) within BRAND_CSS <= 170 lines, PAGE_HTML <= 260 lines, PAGE_CSS <= 210 lines so every <<<SECTION>>> completes with zero truncation.\n` +
    (isDesignHome
      ? `${directionHint}\n` +
        (hasStyleRefs
          ? `PRIVATE STYLE REFERENCES ATTACHED: Study the visual mood, spatial proportions, surface textures, and typographic restraint of the attached reference images (NEVER copy competitor names or logos).\n`
          : "") +
        `Output ALL required envelope markers on their own lines (no extra commentary outside markers):\n` +
        `<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<DESIGN_MANIFESTO>>>\n<<<LIGHTING_MOOD>>> (one of: nordic-daylight | clinical-bright | architectural-warm | studio-minimal | industrial-crisp | cinematic-dark)\n` +
        `<<<BRAND_CSS>>> (define :root variables, body background/color/font, AND locked site-wide h1/h2/h3 typography using ONLY listed local font weights — hero h1 may scale boldly clamp(44px, 5.8vw, 94px) while keeping left-column hero text safely inside max-width: min(46%, 13ch) so headlines never collide with right-side hero subjects; h2 clamp(28px, 3.2vw, 48px); h3 clamp(20px, 1.7vw, 28px) — plus lean header, mobile drawer [data-gs-nav-drawer], styled .gs-inquiry-shell, and footer; NEVER default nav/buttons/eyebrows to JetBrains Mono; NEVER set html { scroll-behavior: smooth })\n` +
        `<<<HEADER_HTML>>> (lean luxury header with STRICTLY 4-5 concise desktop <nav> links from siteMap + 1 primary CTA; ` +
        (site.logoId || hasVectorEmblem
          ? `brand lockup <a class="brand" href="/">{{brand-mark}}<span class="brand-word">${site.name}</span></a> styled in the site's OWN display font`
          : `PURE ARCHITECTURAL TYPOGRAPHIC WORDMARK inside <a class="brand" href="/"><span class="brand-word">${site.name}</span></a> styled with refined display weight/tracking/split-line hierarchy — DO NOT emit {{brand-mark}} or any generic side icon!`) +
        `; ALWAYS include mobile menu trigger <button type="button" data-gs-nav-toggle aria-expanded="false" aria-controls="mobile-nav">Menu</button> and <div id="mobile-nav" data-gs-nav-drawer hidden><button type="button" data-gs-nav-close aria-label="Close">×</button><nav>...</nav></div> with all primary nav links)\n` +
        `<<<FOOTER_HTML>>>\n` +
        `<<<PAGE_HTML>>> (follow the Spatial Choreography above with semantic <section data-section-id="..."> blocks, <img src="asset://${sampleAsset}" fetchpriority="high" alt="...">, purposeful data-gs-* interaction, data-editable="..." slots, and <div data-gs-inquiry-mount="true"></div>)\n` +
        `<<<PAGE_CSS>>> (complete layout, dark/light contrast, hover micro-interactions, optional subtle @keyframes + [data-gs-reveal], and @media (max-width: 920px) & @media (max-width: 600px) responsive rules guaranteeing 0px overflow at 390px; NEVER write horizontal-zeroing shorthand padding: Y 0 Z on an element sharing class="wrap ..." — use padding-block: Y Z so mobile viewports always preserve side gutters)`
      : `Inherit the approved site design system (brandCss, headerHtml, footerHtml, designManifesto) without repeating <header>/<footer> markup. Follow the Spatial Choreography above so this page role has its own unmistakable architecture while keeping identical h1/h2/h3 font-family, weight, and visual language from brandCss. ` +
        `Output ONLY these 4 markers on their own lines:\n<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<PAGE_HTML>>> (semantic <section data-section-id="..."> blocks, data-editable slots, asset://<id> images where appropriate, {{fact:<id>}} citations)\n<<<PAGE_CSS>>> (page layout CSS + @media (max-width: 820px) responsive rules)`) +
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
      hasVectorEmblem,
      mediaPhotometry,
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

  const vectorEmblem = unit.vectorEmblem?.pathD ? unit.vectorEmblem : undefined;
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
      ...(vectorEmblem ? { vectorEmblem } : {}),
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
