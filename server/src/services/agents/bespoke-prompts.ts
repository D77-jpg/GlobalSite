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

  const system =
    `${rules}\n\n` +
    `Target native language: "${lang}". Write ALL public copy fluently in "${lang}".\n` +
    `Available local self-hosted font families (use ONLY these or generic sans-serif/serif/monospace fallbacks): ${availableFonts.join(", ")}.\n` +
    `Allowed internal <a href="..."> paths (use ONLY these exact paths or #section-id anchors): ${allowedPaths.join(", ") || "/"}.\n` +
    `Allowed image asset IDs (use ONLY src="asset://<id>" from this exact list): ${availableAssets.join(", ") || "(none — omit <img> if empty)"}.\n` +
    `FACT GROUNDING (STRICTLY ENFORCED): NEVER invent any numeric figure, weight, percentage, year, certification, MOQ, capacity, or lead time. CRITICAL: input.products[].description/specs/moq/leadTime are UNCONFIRMED background notes — NEVER copy ANY number, hour count, weight, ratio, or dimension from input.products unless that EXACT figure also appears in input.facts (status=confirmed)! Also NEVER write unconfirmed spelled-out English number words ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "hundred", "thousand") anywhere in prose, headings, or img alt text (use qualitative words like "single", "core", "dedicated", "selected", "multiple", "several" instead) unless that exact number exists in input.facts (status=confirmed)! You may write the exact confirmed values from input.facts verbatim in clean prose (the compiler automatically binds verified facts) OR use {{fact:<exact-24-hex-id>}} copied character-for-character from input.facts[].id` +
    (sampleFact
      ? ` (example: "${sampleFact.value}${sampleFact.unit ? " " + sampleFact.unit : ""}" or {{fact:${sampleFact.id}}})`
      : "") +
    `. NEVER alter a single character of a 24-hex fact ID or asset ID. Tag pure decorative step markers like 01/02/03 with data-gs-decorative-index.\n` +
    `SECURITY & ALLOWED TAGS (STRICTLY ENFORCED): Zero <script>, zero <iframe>, zero <style>, zero <form>, zero <input>, zero <textarea>, zero <select>, zero <label>, zero style="...", zero on* attributes, zero javascript:, zero url(...) or @import in CSS, zero external http(s):// image URLs. For the inquiry/RFQ form, output ONLY an empty <div data-gs-inquiry-mount="true"></div> — NEVER author <form>/<input>/<textarea>/<label> tags yourself, the compiler injects the live inquiry form automatically. CONCISENESS: Keep BRAND_CSS <= 90 lines, PAGE_HTML <= 150 lines, PAGE_CSS <= 90 lines (total response under 10,000 characters, zero verbose CSS comments) so output completes cleanly without truncation.\n` +
    (isDesignHome
      ? `${directionHint}\nOutput ALL required envelope markers on their own lines (no extra commentary outside markers):\n` +
        `<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<DESIGN_MANIFESTO>>>\n<<<LIGHTING_MOOD>>> (one of: nordic-daylight | clinical-bright | architectural-warm | studio-minimal | industrial-crisp | cinematic-dark)\n` +
        (site.logoId
          ? ""
          : `<<<BRAND_MARK_JSON>>> (JSON with viewBox:"0 0 40 40", concept, wordmarkCase:"upper"|"original", wordmarkTracking:"tight"|"normal"|"wide", primitives:[1-12 geometric shapes inside [4,36] using path/circle/rect/line/polygon/polyline])\n`) +
        `<<<BRAND_CSS>>> (define :root variables, body background/color/font, AND locked site-wide h1/h2/h3/eyebrow typography using ONLY listed font weights — split-hero h1 <= 56px, h2 <= 40px, h3 <= 24px — plus header & footer styles; NEVER set html { scroll-behavior: smooth })\n<<<HEADER_HTML>>> (include <a href="/">{{brand-mark}}</a> and nav links from siteMap)\n<<<FOOTER_HTML>>>\n<<<PAGE_HTML>>> (semantic <section data-section-id="..."> blocks, <img src="asset://${sampleAsset}" alt="...">, data-editable="..." slots, and <div data-gs-inquiry-mount="true"></div>)\n<<<PAGE_CSS>>> (page layout CSS + @media (max-width: 820px) responsive rules; use balanced aspect-ratio 4/3 or 3/2 on all photo frames, NEVER grid-row: span 2 stretched portrait strips)`
      : `Inherit the approved site design system (brandCss, headerHtml, footerHtml, designManifesto) without repeating <header>/<footer> markup. CRITICAL: Do NOT override global h1/h2/h3 font-family, font-weight, or jump heading sizes away from brandCss — keep identical typography across all pages, and give every photo container a balanced aspect-ratio (4/3, 3/2, or 16/10) so images are never cropped into narrow vertical strips. ` +
        `Output ONLY these 4 markers on their own lines:\n<<<TITLE>>>\n<<<META_DESCRIPTION>>>\n<<<PAGE_HTML>>> (semantic <section data-section-id="..."> blocks, data-editable slots, asset://<id> images, {{fact:<id>}} citations)\n<<<PAGE_CSS>>> (page layout CSS + @media (max-width: 820px) responsive rules)`) +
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
