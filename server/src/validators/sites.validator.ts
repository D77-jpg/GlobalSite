import { z } from "zod";
import { objectId, revision } from "./catalog.validator";
import {
  bespokeDesignSystemSchema,
  bespokeSourceSchema,
} from "../services/bespoke-compiler.service";
import { creativeDesignSchema, lightingMoodSchema } from "../services/creative-compiler.service";
export const templates = [
  { id: "adaptive", name: "Agent-composed website", industry: "adaptive" },
  { id: "machinery", name: "Machinery & equipment", industry: "machinery" },
  {
    id: "building-hardware",
    name: "Building materials & hardware",
    industry: "building",
  },
  { id: "packaging-bags", name: "Packaging & bags", industry: "packaging" },
];
export const buyerProfile = z
  .object({
    businessModel: z.enum([
      "wholesale",
      "private_label",
      "manufacturer",
      "distributor",
    ]),
    audiences: z.array(z.string().trim().min(1).max(100)).min(1).max(5),
    buyerNeeds: z.array(z.string().trim().min(1).max(160)).max(8),
    primaryAction: z.enum(["quote", "catalogue", "sample"]),
    referenceUrls: z
      .array(
        z
          .string()
          .url()
          .max(500)
          .refine((value) => {
            try {
              const u = new URL(value);
              return (
                u.protocol === "https:" &&
                !u.username &&
                !u.password &&
                !u.search &&
                !u.hash
              );
            } catch {
              return false;
            }
          }),
      )
      .max(3),
  })
  .strict();
export const pageBrief = z
  .object({
    purpose: z.string().max(240),
    buyerQuestions: z.array(z.string().max(200)).max(8),
    requiredFactTypes: z
      .array(
        z
          .string()
          .regex(/^(company|product)\.[a-zA-Z][a-zA-Z0-9.]*$/)
          .max(80),
      )
      .max(12),
    sections: z.array(z.string().max(60)).max(16),
  })
  .strict();
export const siteLanguage = z.enum([
  "en",
  "es",
  "fr",
  "de",
  "ja",
  "ar",
  "ru",
  "pt",
  "ko",
  "zh",
]);
export type SiteLanguage = z.infer<typeof siteLanguage>;
const safeChannelUrl = (hosts: string[]) =>
  z
    .string()
    .trim()
    .url()
    .max(240)
    .refine((value) => {
      try {
        const u = new URL(value);
        return (
          u.protocol === "https:" &&
          !u.username &&
          !u.password &&
          hosts.includes(u.hostname.toLowerCase())
        );
      } catch {
        return false;
      }
    });
export const brandChannels = z
  .object({
    whatsapp: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{6,15}$/)
      .max(20)
      .optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[+0-9()\s.-]{6,32}$/)
      .max(32)
      .optional(),
    email: z.string().trim().email().max(160).optional(),
    wechat: z.string().trim().min(2).max(60).optional(),
    linkedin: safeChannelUrl(["linkedin.com", "www.linkedin.com"]).optional(),
    youtube: safeChannelUrl([
      "youtube.com",
      "www.youtube.com",
      "youtu.be",
    ]).optional(),
  })
  .strict();
export const renderMode = z.enum(["structured", "bespoke"]);
export const siteInput = z
  .object({
    renderMode: renderMode.optional(),
    styleReferenceAssetIds: z.array(objectId).max(3).optional(),
    bespokeDesignSystem: bespokeDesignSystemSchema.nullable().optional(),
    buyerProfile: buyerProfile.optional(),
    brandChannels: brandChannels.optional(),
    businessBrief: z.string().trim().max(2000).optional(),
    name: z.string().trim().min(1).max(120),
    templateId: z.enum([
      "adaptive",
      "machinery",
      "building-hardware",
      "packaging-bags",
    ]),
    targetMarkets: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
    language: siteLanguage.default("en"),
    brandColor: z.string().regex(/^#[a-fA-F0-9]{6}$/),
    logoId: objectId.nullable(),
    productIds: z.array(objectId).max(50),
    status: z.enum(["draft", "archived"]).default("draft"),
  })
  .strict()
  .refine(
    (x) =>
      new Set(x.productIds).size === x.productIds.length &&
      (!x.styleReferenceAssetIds ||
        new Set(x.styleReferenceAssetIds).size ===
          x.styleReferenceAssetIds.length),
  );
export const sitePatch = z.object({ revision, data: siteInput }).strict();
export const storefrontTheme = z.enum([
  "precision-industrial",
  "editorial-brand",
  "wholesale-catalog",
  "flagship-editorial",
]);
export const storefrontInput = z.object({
  revision,
  theme: storefrontTheme,
  recipe: z.literal("coffee-home-v1").nullable().optional(),
}).strict();
// S35: preview/generation switches. Neither relaxes any approval or publish gate.
export const siteOptionsInput = z
  .object({
    revision,
    demoMode: z.boolean().optional(),
    autoImages: z.boolean().optional(),
    autoRestyle: z.boolean().optional(),
  })
  .strict()
  .refine((x) => x.demoMode !== undefined || x.autoImages !== undefined || x.autoRestyle !== undefined)
  .refine((x) => !x.autoRestyle || x.autoImages === true);
// S35 B2: private logo brief (never rendered on the public site).
export const logoDesign = z
  .object({
    name: z.string().trim().min(1).max(60),
    keywords: z.array(z.string().trim().min(1).max(40)).max(6),
    colors: z
      .array(z.string().regex(/^#[a-fA-F0-9]{6}$/))
      .min(1)
      .max(3),
    concept: z.string().trim().max(240),
  })
  .strict();
export const logoSelectInput = z
  .object({ revision, assetId: objectId.nullable() })
  .strict();
export const logoGenerateInput = z
  .object({
    consent: z.literal(true),
    logoDesign: logoDesign.optional(),
    candidates: z.number().int().min(2).max(3).optional(),
  })
  .strict();
export const factSuggestionInput = z
  .object({ consent: z.literal(true) })
  .strict();
export const intent = z.enum(["learn", "compare", "specify", "source", "buy"]);
const key = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/)
  .max(60);
export const node = z
  .object({
    key,
    path: z.string().min(1).max(160),
    title: z.string().trim().min(1).max(120),
    type: z.enum([
      "home",
      "category",
      "product",
      "about",
      "factory",
      "certifications",
      "faq",
      "contact",
      "customization",
      "resources",
      "solution",
    ]),
    parentKey: key.nullable(),
    productId: objectId.nullable(),
    brief: pageBrief.optional(),
    keywords: z.array(z.string().trim().min(1).max(120)).max(10),
    intent,
  })
  .strict();
export const keyword = z
  .object({
    term: z.string().trim().min(1).max(120),
    intent,
    cluster: z.string().min(1).max(80),
  })
  .strict();
export const cluster = z
  .object({
    key,
    label: z.string().min(1).max(120),
    intent,
    keywords: z.array(z.string().min(1).max(120)).max(20),
  })
  .strict();
export const strategy = z
  .object({
    version: z.literal("v1"),
    offering: z.string().trim().min(1).max(240),
    buyingJourney: z.enum([
      "visual-selection",
      "technical-selection",
      "configured-sourcing",
      "consultation",
    ]),
    decisionFactors: z.array(z.string().trim().min(1).max(160)).min(2).max(6),
    navigation: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(24),
            nodeKeys: z.array(key).min(1).max(12),
          })
          .strict(),
      )
      .min(1)
      .max(5),
    productSections: z
      .array(
        z.enum([
          "specs",
          "material",
          "application",
          "certifications",
          "oem",
          "moq",
          "samples",
          "packaging",
        ]),
      )
      .min(1)
      .max(8),
    visualPriorities: z.array(z.string().trim().min(1).max(180)).min(2).max(6),
    questions: z.array(z.string().trim().min(1).max(240)).max(8),
  })
  .strict()
  .refine((s) => {
    const required =
      s.buyingJourney === "technical-selection"
        ? ["specs", "material", "application"]
        : s.buyingJourney === "configured-sourcing"
          ? ["specs", "material", "oem", "moq", "samples"]
          : ["specs"];
    return (
      new Set(s.productSections).size === s.productSections.length &&
      required.every((k) => s.productSections.includes(k as any))
    );
  });
const surfaceStyle = z.enum([
  "frameless",
  "hairline",
  "soft-card",
  "tonal-band",
]);
export const editorialTypes = [
  "capability-tabs",
  "editorial-feature",
  "engineering-diagram",
] as const;
export const sectionDesign = z
  .object({
    purpose: z.enum([
      "discovery",
      "selection",
      "context",
      "process",
      "evidence",
      "conversion",
    ]),
    frame: z.enum([
      "gallery",
      "index",
      "story",
      "split",
      "steps",
      "table",
      "band",
    ]),
    ratio: z.enum(["natural", "landscape", "portrait", "square"]),
    fit: z.enum(["contain", "cover"]),
    focus: z.enum(["center", "top", "left", "right"]),
    density: z.enum(["compact", "comfortable"]),
    surfaceStyle: surfaceStyle.optional(),
    gridRatio: z
      .enum([
        "balanced",
        "asymmetric-7-5",
        "asymmetric-5-7",
        "asymmetric-8-4",
        "editorial-narrow",
        "full-bleed",
        "sticky-split",
      ])
      .optional(),
    mediaTreatment: z
      .enum(["bleed", "inset", "editorial-caption", "studio-clean"])
      .optional(),
  })
  .strict();

export const plan = z
  .object({
    strategy: strategy.optional(),
    nodes: z.array(node).min(1).max(50),
    keywords: z.array(keyword).max(100),
    clusters: z.array(cluster).max(30),
  })
  .strict();
export const planPatch = z
  .object({
    revision,
    strategy: strategy.optional(),
    nodes: z.array(node).min(1).max(50),
    keywords: z.array(keyword).max(100),
    clusters: z.array(cluster).max(30),
  })
  .strict();
export const factRef = z.object({ factId: objectId, revision }).strict();
export const table = z
  .object({
    columns: z.array(z.string().min(1).max(100)).min(1).max(10),
    rows: z.array(z.array(z.string().max(300)).max(10)).max(50),
  })
  .strict()
  .refine((x) => x.rows.every((r) => r.length === x.columns.length));
export const faq = z
  .object({
    question: z.string().trim().min(1).max(300),
    answer: z.string().trim().min(1).max(1800),
    detail: z.string().max(2500),
  })
  .strict();
export const blockItem = z
  .object({
    title: z.string().max(160),
    body: z.string().max(1200),
    assetId: objectId.nullable(),
    alt: z.string().max(200),
    href: z
      .string()
      .max(200)
      .regex(/^(?:\/(?!\/)(?!.*\.\.)[a-zA-Z0-9/_#.-]*|#[a-zA-Z0-9_-]+)$/)
      .nullable(),
    refs: z.array(factRef).max(50),
  })
  .strict();
export const block = z
  .object({
    key,
    type: z.enum([
      "text",
      "specs",
      "faq",
      "image",
      "category-grid",
      "product-grid",
      "split",
      "features",
      "process",
      "customization",
      "evidence",
      "case-study",
      "downloads",
      "cta",
      "comparison",
      "gallery",
      "metrics",
      "certifications",
      "showcase",
      "bento-grid",
      "compliance-strip",
      "application-scenarios",
      "material-swatches",
      "spec-matrix",
      "trust-dossier",
      ...editorialTypes,
    ]),
    design: sectionDesign.optional(),
    items: z.array(blockItem).max(12).optional(),
    layout: z.enum(["cards", "split", "reverse", "band", "compact"]).optional(),
    tone: z.enum(["light", "sage", "dark"]).optional(),
    heading: z.string().max(160),
    body: z.string().max(6000),
    table: table.nullable(),
    faq: z.array(faq).max(20),
    assetId: objectId.nullable(),
    alt: z.string().max(200),
    refs: z.array(factRef).max(50),
  })
  .strict()
  .refine((b) => {
    if (!editorialTypes.some((type) => type === b.type)) return true;
    const items = b.items ?? [];
    if (
      b.faq.length ||
      !b.heading.trim() ||
      (b.type !== "engineering-diagram" && b.table)
    )
      return false;
    if (
      [
        b.heading,
        b.body,
        b.alt,
        ...items.flatMap((i) => [i.title, i.body, i.alt]),
        ...(b.table?.columns ?? []),
        ...(b.table?.rows.flat() ?? []),
      ].some((v) => /<\/?[a-z][^>]*>/i.test(v))
    )
      return false;
    if (b.type === "capability-tabs")
      return (
        items.length > 0 && items.every((i) => i.title.trim() && i.body.trim())
      );
    if (b.type === "editorial-feature") return items.length <= 3;
    return !!(b.table?.rows.length || items.length);
  }, "Invalid editorial block content");
export const tradeArchetypeId = z.enum([
  "custom-manufacturing", "precision-medical", "architectural-projects",
  "heavy-lines", "consumer-channel", "standard-components", "materials-packaging",
  "connected-systems", "energy-grid", "automotive", "technical-textiles", "food-cold-chain",
]);
export const visualMovementId = z.enum([
  "nordic-white", "danish-gallery", "museum-noir", "swiss-grid", "silicon-clear",
  "clinical-optics", "brutalist-stone", "craft-atelier", "industrial-flagship", "minimal-index",
]);
const headerBehavior = z.enum(["solid", "transparent-overlay"]);
const rhythmCadence = z.enum(["airy-gallery", "balanced-editorial", "dense-engineering"]);
export const artDirection = z.strictObject({
  version: z.literal("genomes-v1"),
  tradeArchetype: tradeArchetypeId,
  visualMovement: visualMovementId,
  gridRatio: z.enum(["balanced", "asymmetric-7-5", "asymmetric-5-7", "asymmetric-8-4", "editorial-narrow", "full-bleed", "sticky-split"]),
  surfaceStyle,
  headerBehavior,
  rhythmCadence,
  lightingMood: lightingMoodSchema,
  accentHint: z.string().regex(/^#[0-9a-f]{6}$/),
});
export const composition = z
  .object({
    version: z.literal("v1"),
    typography: z.enum(["sans", "editorial", "technical", "luxury", "geometric"]),
    palette: z.enum([
      "graphite",
      "cobalt",
      "clay",
      "forest",
      "violet",
      "obsidian",
      "ivory",
      "ocean",
      "brand",
    ]),
    navigation: z.enum(["catalogue", "capabilities", "solutions"]),
    productLayout: z.enum(["cards", "rows", "gallery"]),
    surface: z.enum(["light", "warm", "contrast"]).optional(),
    surfaceStyle: surfaceStyle.optional(),
    headerBehavior: headerBehavior.optional(),
    rhythmCadence: rhythmCadence.optional(),
    headerStyle: z
      .enum([
        "classic",
        "editorial",
        "minimal",
        "utility-bar",
        "centered-wordmark",
        "floating-glass",
      ])
      .optional(),
    radius: z.enum(["sharp", "subtle", "rounded"]).optional(),
    // S35/S37: optional trusted rendering pack (scoped CSS in builder/pack-*.css).
    // Omitted = legacy composition output, unchanged.
    pack: z.enum(["precision", "atelier", "monolith", "flagship"]).optional(),
  })
  .strict();
export const presentation = z
  .object({
    navigationLabel: z.string().trim().min(1).max(24),
    headline: z.string().trim().min(1).max(100),
    summary: z.string().trim().min(1).max(240),
    primaryActionLabel: z.string().trim().min(1).max(32),
    inquiryHeading: z.string().trim().min(1).max(80).optional(),
    inquiryLead: z.string().trim().min(1).max(240).optional(),
    visualStyle: z.enum(["organic", "industrial", "minimal"]),
    heroLayout: z.enum([
      "split",
      "stacked",
      "editorial",
      "panorama",
      "asymmetric-data",
      "centered-monolith",
      "dual-collage",
      "spec-rail",
    ]),
    composition: composition.optional(),
    creative: creativeDesignSchema.optional(),
    artDirection: artDirection.optional(),
    designNotes: z.string().max(500),
    density: z.enum(["comfortable", "compact"]).optional(),
    primaryActionTarget: z
      .enum(["collection", "inquiry", "catalogue"])
      .optional(),
  })
  .strict();
export const pageInput = z
  .object({
    title: z.string().trim().min(1).max(100),
    metaDescription: z.string().max(200),
    presentation: presentation.optional(),
    bespokeSource: bespokeSourceSchema.optional(),
    refs: z.array(factRef).max(50),
    blocks: z.array(block).max(32),
  })
  .strict()
  .refine(
    (x) =>
      (x.blocks.length >= 1 || !!x.bespokeSource) &&
      new Set(x.blocks.map((b) => b.key)).size === x.blocks.length,
  );
export const designDirection = z
  .object({
    key: z.enum(["primary", "alternate"]),
    label: z.string().trim().min(1).max(80),
    rationale: z.string().trim().min(1).max(500),
    page: pageInput.refine((p) => !!p.presentation),
    bespokeDesignSystem: bespokeDesignSystemSchema.optional(),
    detail: z
      .object({
        nodeKey: key,
        page: pageInput.refine((p) => !!p.presentation),
      })
      .strict()
      .optional(),
  })
  .strict();
export const designPageOutput = z
  .object({
    label: z.string().min(1).max(80),
    rationale: z.string().min(1).max(500),
    page: pageInput.refine((p) => !!p.presentation),
    bespokeDesignSystem: bespokeDesignSystemSchema.optional(),
  })
  .strict();
export const directionOutput = z.object({ proposal: designDirection }).strict();
export const designOutput = z
  .object({
    directions: z.array(designDirection).length(2),
  })
  .strict()
  .refine((d) => new Set(d.directions.map((v) => v.key)).size === 2)
  .refine((d) => {
    const [a, b] = d.directions.map((v) => v.page);
    if (a.bespokeSource && b.bespokeSource) {
      return (
        a.bespokeSource.html !== b.bespokeSource.html ||
        a.bespokeSource.css !== b.bespokeSource.css ||
        d.directions[0].bespokeDesignSystem?.brandCss !==
          d.directions[1].bespokeDesignSystem?.brandCss
      );
    }
    return (
      JSON.stringify([
        a.presentation?.visualStyle,
        a.presentation?.heroLayout,
        a.presentation?.density,
        a.presentation?.composition,
        a.blocks.map((v) => [v.type, v.layout, v.tone]),
      ]) !==
      JSON.stringify([
        b.presentation?.visualStyle,
        b.presentation?.heroLayout,
        b.presentation?.density,
        b.presentation?.composition,
        b.blocks.map((v) => [v.type, v.layout, v.tone]),
      ])
    );
  });
export const selectDesignInput = z
  .object({ revision, runId: objectId, key: z.enum(["primary", "alternate"]) })
  .strict();
export const pagePatch = z.object({ revision, data: pageInput }).strict();
export const review = z
  .object({ revision, reason: z.string().trim().max(500).optional() })
  .strict();
export const batchReviewInput = z
  .object({
    items: z
      .array(z.object({ id: objectId, revision }).strict())
      .min(1)
      .max(50),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((x) => new Set(x.items.map((i) => i.id)).size === x.items.length);
export const translateDraftsInput = z.object({ consent: z.literal(true) }).strict();
export const agentInput = z
  .object({
    step: z.enum([
      "design",
      "interview",
      "research",
      "content",
      "rewrite",
      "review",
      "refine",
    ]),
    consent: z.literal(true),
    reuseRunId: objectId.optional(),
    polishConsent: z.literal(true).optional(),
    pageKey: key.optional(),
    pageKeys: z.array(key).min(1).max(20).optional(),
    pageId: objectId.optional(),
    blockKey: key.optional(),
    instructions: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((x) => !x.polishConsent || (x.step === "review" && !!x.pageKey && !x.pageKeys))
  .refine((x) => !x.reuseRunId || x.step === "design")
  .refine((x) => !x.pageKeys || (x.step === "review" && !x.pageKey))
  .refine((x) => x.step !== "rewrite" || (!!x.pageId && !!x.blockKey))
  .refine((x) => x.step === "rewrite" || (!x.pageId && !x.blockKey));
export const answerInput = z
  .object({
    runId: objectId,
    answers: z
      .array(
        z
          .object({
            questionId: key,
            answer: z.string().trim().min(1).max(800),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict()
  .refine(
    (x) =>
      new Set(x.answers.map((a) => a.questionId)).size === x.answers.length,
  );
export const interviewOutput = z
  .object({
    questions: z
      .array(
        z
          .object({
            id: key,
            type: z.string().min(1).max(80),
            question: z.string().min(1).max(240),
            subjectId: objectId.nullable(),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();
export const productSections = [
  "specs",
  "material",
  "application",
  "certifications",
  "oem",
  "moq",
  "samples",
  "packaging",
];
export type PageInput = z.infer<typeof pageInput>;
export type Plan = z.infer<typeof plan>;

export const newPageInput = z.object({ nodeKey: key }).strict();
