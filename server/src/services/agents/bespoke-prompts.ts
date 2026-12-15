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
  const { stacks } = discoverLocalFontStacks();
  const availableFonts = Object.keys(stacks);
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

  const system =
    `${rules}\n\n` +
    `Target native language: "${lang}". Write ALL public copy fluently in "${lang}".\n` +
    `Available local self-hosted font families (use ONLY these or system fallbacks): ${availableFonts.join(", ")}.\n` +
    (isDesignHome
      ? `${directionHint}\nOutput ALL required envelope sections: <<<TITLE>>>, <<<META_DESCRIPTION>>>, <<<DESIGN_MANIFESTO>>>, <<<LIGHTING_MOOD>>>, ` +
        (site.logoId ? "" : "<<<BRAND_MARK_JSON>>>, ") +
        `<<<BRAND_CSS>>>, <<<HEADER_HTML>>>, <<<FOOTER_HTML>>>, <<<PAGE_HTML>>>, <<<PAGE_CSS>>>.`
      : `Inherit the approved site design system (brandCss, headerHtml, footerHtml, designManifesto) without repeating header/footer markup. ` +
        `Output ONLY: <<<TITLE>>>, <<<META_DESCRIPTION>>>, <<<PAGE_HTML>>>, <<<PAGE_CSS>>>.`) +
    (unit.validationFeedback?.length
      ? `\n\nPREVIOUS ATTEMPT FAILED COMPILER/FACT CHECKS — FIX EVERY ISSUE STRICTLY:\n${JSON.stringify(unit.validationFeedback.slice(0, 12))}`
      : "");

  const availableAssets = [
    ...new Set([
      ...s.products.flatMap((p) => p.assetIds ?? []),
      ...Object.values(unit.generatedImages ?? {}),
    ]),
  ];

  return {
    system,
    input: {
      task: run.step,
      bespokeEnvelope: true,
      renderMode: "bespoke",
      language: lang,
      directionKey: unit.directionKey ?? null,
      pageKind: unit.pageKind ?? null,
      node: unit.node ?? null,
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
  const pageHtml = env.pageHtml?.trim() ?? "";
  const pageCss = env.pageCss?.trim() ?? "";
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
    };
    bespokeDesignSystem = bespokeDesignSystemSchema.parse(candidate);
  }

  const bespokeSource: BespokeSource = bespokeSourceSchema.parse({
    version: "bespoke-v1",
    html: pageHtml,
    css: pageCss.slice(0, 24000),
    sections: refs.sections.slice(0, 24),
  });

  // Resolve bound fact refs from snapshot facts for `{{fact:id}}` slots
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

  return {
    page,
    ...(bespokeDesignSystem ? { bespokeDesignSystem } : {}),
    ...(lightingParsed?.success ? { lightingMood: lightingParsed.data } : {}),
    label:
      unit.directionKey === "alternate"
        ? "Bespoke Alternate Direction"
        : "Bespoke Primary Direction",
    rationale: bespokeDesignSystem?.designManifesto?.slice(0, 500) ?? title,
    compilerErrors: compiled.errors,
  };
}
