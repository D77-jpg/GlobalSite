import { demoFactRows, ownSite, sourceRows } from "./sites.service";
export const sectionRecipes: Record<string, string[]> = {
  home: [
    "compliance-strip",
    "category-grid",
    "product-grid",
    "bento-grid",
    "application-scenarios",
    "spec-matrix",
    "trust-dossier",
    "comparison",
    "metrics",
    "gallery",
    "showcase",
    "split",
    "features",
    "customization",
    "process",
    "evidence",
    "downloads",
    "cta",
  ],
  category: [
    "product-grid",
    "spec-matrix",
    "comparison",
    "category-grid",
    "features",
    "split",
    "gallery",
    "cta",
  ],
  product: [
    "specs",
    "spec-matrix",
    "showcase",
    "split",
    "gallery",
    "material-swatches",
    "customization",
    "features",
    "evidence",
    "trust-dossier",
    "process",
    "downloads",
    "faq",
    "cta",
  ],
  customization: [
    "customization",
    "process",
    "material-swatches",
    "trust-dossier",
    "split",
    "evidence",
    "cta",
  ],
  factory: [
    "split",
    "gallery",
    "metrics",
    "process",
    "trust-dossier",
    "evidence",
    "downloads",
    "cta",
  ],
  certifications: [
    "trust-dossier",
    "certifications",
    "evidence",
    "process",
    "downloads",
    "cta",
  ],
  resources: ["downloads", "spec-matrix", "comparison", "faq", "cta"],
  solution: [
    "application-scenarios",
    "split",
    "features",
    "product-grid",
    "showcase",
    "case-study",
    "cta",
  ],
  about: [
    "split",
    "metrics",
    "gallery",
    "evidence",
    "process",
    "cta",
  ],
  faq: ["faq", "comparison", "cta"],
  contact: ["process", "text", "cta"],
};

/**
 * S50 Step 1: Role-specific block types that cause cross-page cookie-cutter
 * repetition when copied blindly onto non-matching page roles.
 */
export const ROLE_DISALLOWED_BLOCKS: Record<string, readonly string[]> = {
  category: ["compliance-strip", "bento-grid", "application-scenarios", "faq"],
  customization: ["compliance-strip", "application-scenarios", "faq"],
  factory: ["bento-grid", "application-scenarios", "faq"],
  certifications: ["bento-grid", "application-scenarios", "faq"],
  resources: ["compliance-strip", "bento-grid", "application-scenarios"],
  about: ["compliance-strip", "bento-grid", "application-scenarios", "faq"],
  faq: ["compliance-strip", "bento-grid", "application-scenarios"],
  contact: ["compliance-strip", "bento-grid", "application-scenarios", "faq"],
};

const ROLE_BUDGET_NOTES: Record<string, string> = {
  home: "Home page (5–8 purposeful blocks): brand authority, product discovery (include ALL selected products in product-grid or comparison), at most ONE compliance/certification block (NEVER emit both compliance-strip and certifications on the same page), and one conversion CTA. Do not include a generic FAQ block on home.",
  category: "Category page (3–5 blocks): focus strictly on product-grid, a side-by-side model comparison matrix when >=2 products belong to the range, selection criteria (features/split), and one CTA. Do NOT repeat compliance-strip, bento-grid, application-scenarios, or FAQ.",
  product: "Product detail page (5–8 blocks): focus on engineering specs table, model-specific showcase/split, material-swatches or customization scope, and product-relevant evidence/FAQ + CTA. Do NOT stack company-wide compliance-strip + bento-grid + application-scenarios boilerplate.",
  customization: "OEM / Customization page (3–5 blocks): focus on customization options, tooling/sampling process steps, material-swatches or split visual, and OEM scope CTA. Do NOT repeat compliance-strip, application-scenarios, or generic FAQ.",
  certifications: "Certifications / Quality page (3–5 blocks): focus on verified certifications list (not duplicated with compliance-strip), QA test/calibration evidence, audit/documentation process, downloads, and document-request CTA. Do NOT repeat bento-grid, application-scenarios, or FAQ.",
  factory: "Factory / Manufacturing page (3–5 blocks): focus on facility split/gallery, verified capacity metrics, production QC process, evidence, and audit CTA. Do NOT repeat bento-grid, application-scenarios, or FAQ.",
  about: "About page (3–5 blocks): focus on company positioning split, verified scale metrics, facility/track-record evidence, and partnership CTA. Do NOT repeat compliance-strip, bento-grid, application-scenarios, or FAQ.",
  resources: "Resources page (2–4 blocks): focus on downloadable technical documents, side-by-side model comparison table, targeted buyer FAQ, and CTA. Do NOT repeat compliance-strip, bento-grid, or application-scenarios.",
  faq: "FAQ page (2–3 blocks): focus on direct commercial/technical FAQ answers, optional quick comparison table, and quote CTA. Do NOT repeat compliance-strip, bento-grid, or application-scenarios.",
  contact: "Contact / Quote page (2–3 blocks): focus on concise quote-brief preparation steps/SLA and CTA. Do NOT repeat compliance-strip, bento-grid, application-scenarios, or FAQ.",
  solution: "Solution page (3–5 blocks): focus on application-scenarios, recommended product-grid/showcase, case-study/split, and CTA.",
};

// A responsibility is conditional on evidence and the page role. This list
// does not require all sections on every page.
export const persuasionSlots = {
  hero: "Lead with a single value proposition for the intended buyer.",
  trust: "Reserve the trust strip for verified credentials with exact scope.",
  products: "Route the buyer to the right model using distinct selection criteria.",
  capability: "Explain a differentiating manufacturing step and its control point.",
  applications: "Connect a different customer situation to the relevant model.",
  specifications: "Keep full measured values, units and test conditions in one reference section.",
  action: "Request the minimum inputs needed for the next buying decision.",
} as const;

export function pageRoleBudgetDirective(pageType: string): string {
  const note = ROLE_BUDGET_NOTES[pageType];
  if (!note) return "";
  return `\nPage-role block budget (S50 anti-repetition — MANDATORY): ${note}`;
}
const questions: Record<string, string[]> = {
  home: [
    "What can I source?",
    "Who is this range for?",
    "How do I request a catalogue or quote?",
  ],
  category: [
    "Which option fits my market?",
    "How do models differ?",
    "Can I request several products together?",
  ],
  product: [
    "What are the specifications?",
    "What are the order and sample terms?",
    "What can be customized?",
  ],
  customization: [
    "Which options are confirmed?",
    "How does sample approval work?",
  ],
  factory: ["How is production controlled?", "Which evidence can I inspect?"],
  certifications: ["Which product and market does each document cover?"],
  resources: ["Which specification sheets and catalogues are available?"],
  solution: ["Which products fit this buying scenario?"],
  about: ["Who will supply and support my order?"],
  faq: ["What must I provide for a quotation?"],
  contact: ["How do I submit a useful purchasing brief?"],
};
export type CoverageNode = {
  key: string;
  type: string;
  brief?: { buyerQuestions?: string[]; sections?: string[] };
};
export type CoverageSite = {
  buyerProfile?: unknown;
  demoMode?: boolean;
  plan?: {
    nodes?: CoverageNode[];
    strategy?: { productSections?: string[] };
  } | null;
};
export type CoverageProduct = {
  _id?: unknown;
  id?: string;
  assetIds?: unknown[];
};
export type CoverageFact = {
  status?: string;
  subjectType?: string;
  subjectId?: unknown;
  type: string;
};

export function pageBriefs(site: CoverageSite) {
  return (site.plan?.nodes ?? []).map((n) => ({
    nodeKey: n.key,
    type: n.type,
    questions: n.brief?.buyerQuestions ?? questions[n.type] ?? questions.home,
    sections:
      n.brief?.sections ?? sectionRecipes[n.type] ?? sectionRecipes.home,
  }));
}
export function procurementCoverage(
  site: CoverageSite,
  products: CoverageProduct[],
  facts: CoverageFact[],
  options: { allowDemoFacts?: boolean } = {},
) {
  const gaps: {
    subjectId: string | null;
    type: string;
    severity: "required" | "recommended";
  }[] = [];
  const confirmedGaps: {
    subjectId: string | null;
    type: string;
    severity: "required" | "recommended";
  }[] = [];
  const has = (
    id: string | null,
    pattern: RegExp,
    includeCandidates: boolean,
  ) =>
    facts.some(
      (f) =>
        (f.status === "confirmed" ||
          (includeCandidates && f.status === "candidate")) &&
        (id
          ? f.subjectType === "product" && String(f.subjectId) === id
          : f.subjectType === "organization") &&
        pattern.test(f.type),
    );
  const allowDemo = !!options.allowDemoFacts;
  const need = (
    id: string | null,
    type: string,
    pattern: RegExp,
    severity: "required" | "recommended" = "required",
  ) => {
    if (!has(id, pattern, allowDemo)) gaps.push({ subjectId: id, type, severity });
    if (!has(id, pattern, false))
      confirmedGaps.push({ subjectId: id, type, severity });
  };
  need(null, "company.name", /^company\.name$/);
  need(null, "company.email", /^company\.(email|privacyEmail)$/);
  need(null, "company.address", /^company\.address$/, "recommended");
  const sections: string[] | undefined = site.plan?.strategy?.productSections;
  let total = 3 + (products.length ? 0 : 1);
  for (const p of products) {
    const id = String(p._id ?? p.id);
    const fields: [string, string, RegExp, "required" | "recommended"][] = [
      ["material", "product.material", /material/i, "required"],
      ["moq", "product.moq", /moq|minimumOrder/i, "required"],
      ["samples", "product.leadTime", /lead.?time|delivery/i, "required"],
      ["specs", "product.specifications", /spec|dimension|size/i, "required"],
      ["packaging", "product.packaging", /packaging/i, "recommended"],
      ["samples", "product.samples", /sample/i, "recommended"],
    ];
    const applicable = fields.filter(
      ([section]) => !sections || sections.includes(section),
    );
    total += applicable.length + 1;
    for (const [, type, pattern, severity] of applicable)
      need(id, type, pattern, severity);
    if (!p.assetIds?.length) {
      gaps.push({
        subjectId: id,
        type: "product.images",
        severity: "required",
      });
      confirmedGaps.push({
        subjectId: id,
        type: "product.images",
        severity: "required",
      });
    }
  }
  if (!products.length) {
    gaps.push({ subjectId: null, type: "products", severity: "required" });
    confirmedGaps.push({
      subjectId: null,
      type: "products",
      severity: "required",
    });
  }

  // S37 §4.6-2: enrichment checklist for metrics, credibility and proof sections
  // (informational only; never blocks canPublish or alters required coverage).
  const enrichmentGaps: {
    subjectId: string | null;
    type: string;
    severity: "recommended";
  }[] = [];
  const orgEnrich: Array<[string, RegExp]> = [
    ["company.founded", /^company\.founded/i],
    ["company.capacity", /^company\.capacity/i],
    ["company.exportCountries", /^company\.exportCountries/i],
    ["company.warranty", /^company\.warranty/i],
    ["company.customers", /^company\.customers/i],
    ["company.caseStudy", /^company\.caseStudy/i],
    ["company.factoryArea", /^company\.factoryArea/i],
    ["company.employees", /^company\.employees/i],
    ["company.certifications", /^company\.certifications/i],
  ];
  for (const [type, pattern] of orgEnrich) {
    if (!has(null, pattern, allowDemo))
      enrichmentGaps.push({ subjectId: null, type, severity: "recommended" });
  }
  for (const p of products) {
    const id = String(p._id ?? p.id);
    if (!has(id, /warranty/i, allowDemo))
      enrichmentGaps.push({
        subjectId: id,
        type: "product.warranty",
        severity: "recommended",
      });
  }

  return {
    configured: !!site.buyerProfile,
    // Commercial publication always requires confirmed facts, never demo candidates.
    canPublish: !confirmedGaps.some((g) => g.severity === "required"),
    coverage: Math.max(0, Math.round(((total - gaps.length) / total) * 100)),
    gaps,
    enrichmentGaps,
    pageBriefs: pageBriefs(site),
  };
}
export async function buyerReadiness(id: string) {
  const site = await ownSite(id),
    rows = await sourceRows(site);
  const facts = site.demoMode
    ? [...rows.facts, ...(await demoFactRows(site))]
    : rows.facts;
  return procurementCoverage(site, rows.products, facts, {
    allowDemoFacts: !!site.demoMode,
  });
}
