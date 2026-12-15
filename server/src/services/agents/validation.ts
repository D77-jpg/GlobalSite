import { aestheticInput } from "../creative-critique.service";
import { z } from "zod";
import { brandMarkSpecSchema } from "../svg-logo-compiler.service";
import { ensure } from "../../errors";
import * as v from "../../validators/sites.validator";
import { resolveAgentPage } from "../section-design.service";
import { compositionIssues, inheritArtDirection, lockMoodboard } from "../site-composition.service";
import { ROLE_DISALLOWED_BLOCKS } from "../b2b-planning.service";
import {
  assembleCoffeeHome,
  coffeeBlocks,
  usesCoffeeHome,
} from "../coffee-home.service";
import { COFFEE_HOME_RECIPE } from "../coffee-home-schema";
import {
  coffeeProductBindings,
  validatePage,
  validationIdentifiers,
} from "../page-validation.service";
import { repairFaq } from "./faq-repair";
import {
  normalizeRequiredProductSections,
  repairBrokenFragments,
  repairSamplesSection,
  repairUnsourcedClaims,
  stripAppendedFactValues,
} from "./claim-repair";
import { completeFactRefs } from "./ref-completion";
import { isBespokeRun, parseBespokeAgentOutput } from "./bespoke-prompts";
import type {
  AgentRunDoc,
  AgentStepUnit,
  AgentValidationFeedback,
} from "./types";

export const allowedInterview =
  /^(company\.(name|email|address|founded|capacity|certifications|exportCountries|warranty|customers|caseStudy|factoryArea|employees)|product\.(material|application|specifications|leadTime|moq|samples|packaging|oem|warranty|capacity))$/;

export const reviewOutput = z
  .object({
    summary: z.string().max(600),
    findings: z
      .array(
        z
          .object({
            blockKey: z.string().max(60).nullable(),
            code: z.enum([
              "content_thin",
              "repetition",
              "layout",
              "imagery",
              "procurement",
              "navigation",
              "cta",
            ]),
            severity: z.enum(["warning", "error"]),
            recommendation: z.string().max(500),
          })
          .strict(),
      )
      .max(12),
    aesthetics: aestheticInput.nullable().optional(),
    // S35 stage D: optional subjective 1-5 scores. They are used only when the
    // run actually sent screenshots to a vision model (visualInput=true).
    scores: z
      .object({
        firstImpression: z.number().int().min(1).max(5),
        rhythm: z.number().int().min(1).max(5),
        density: z.number().int().min(1).max(5),
        credibility: z.number().int().min(1).max(5),
        conversion: z.number().int().min(1).max(5),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

const NULLABLE_COMPOSITION_AXES = [
  "pack",
  "surface",
  "headerStyle",
  "radius",
  "surfaceStyle",
  "headerBehavior",
  "rhythmCadence",
] as const;
const NULLABLE_PRESENTATION_FIELDS = [
  "inquiryHeading",
  "inquiryLead",
  "density",
  "primaryActionTarget",
  "composition",
  "creative",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * S35: strict json_schema decoding widens optional fields to nullable, so a
 * model may return `composition.pack: null` (or surface/headerStyle/radius).
 * Normalize those nulls to omitted keys before zod parsing. Only optional
 * presentation/composition keys are touched; nothing else is rewritten.
 */
export function normalizeNullableAxes(input: unknown, depth = 0): unknown {
  if (depth > 8) return input;
  if (Array.isArray(input))
    return input.map((v) => normalizeNullableAxes(v, depth + 1));
  if (!isRecord(input)) return input;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input))
    out[k] = normalizeNullableAxes(v, depth + 1);
  const presentation = out.presentation;
  if (isRecord(presentation)) {
    const p: Record<string, unknown> = { ...presentation };
    // This field is derived by the server, not authored in model JSON.
    delete p.artDirection;
    for (const k of NULLABLE_PRESENTATION_FIELDS)
      if (p[k] === null) delete p[k];
    if (isRecord(p.composition)) {
      const c: Record<string, unknown> = { ...p.composition };
      for (const k of NULLABLE_COMPOSITION_AXES) if (c[k] === null) delete c[k];
      p.composition = c;
    }
    if (isRecord(p.creative)) {
      const cr: Record<string, unknown> = { ...p.creative };
      if (cr.imageMood === null) delete cr.imageMood;
      if (cr.lightingMood === null) delete cr.lightingMood;
      // Discard only an unusable optional mark from model output. API writes
      // still use the strict schema and fail validation on unknown markup.
      if (cr.brandMark !== undefined) {
        const mark = cr.brandMark;
        if (isRecord(mark)) {
          for (const key of ["viewBox", "accentColor"])
            if (mark[key] === null) delete mark[key];
          if (Array.isArray(mark.primitives)) {
            mark.primitives = mark.primitives.map((raw) => {
              if (!isRecord(raw)) return raw;
              const primitive = { ...raw };
              for (const key of ["fill", "stroke", "strokeWidth"])
                if (primitive[key] === null) delete primitive[key];
              if (primitive.type === "rect" && primitive.rx === null)
                delete primitive.rx;
              return primitive;
            });
          }
        }
        const parsed = brandMarkSpecSchema.safeParse(mark);
        if (parsed.success) cr.brandMark = parsed.data;
        else delete cr.brandMark;
      }
      if (cr.bespokeCss === null) cr.bespokeCss = "";
      p.creative = cr;
    }
    out.presentation = p;
  }
  return out;
}

/**
 * S36 review fix: names whose model codes ("VB-2G", "VG-83") are identifiers
 * rather than numeric claims — the frozen site name, product names and plan
 * node titles of this run.
 */
export function snapshotIdentifiers(run: AgentRunDoc): string[] {
  const s = run.inputSnapshot;
  return validationIdentifiers(s.site.name, s.products, s.site.plan?.nodes);
}

export function snapshotCoffeeProducts(run: AgentRunDoc) {
  const { site, products } = run.inputSnapshot;
  return coffeeProductBindings(site.plan?.nodes, products);
}

export function isCoffeeUnit(run: AgentRunDoc, unit: AgentStepUnit): boolean {
  return (
    unit.outputRecipe === COFFEE_HOME_RECIPE &&
    ["design", "content", "refine"].includes(run.step) &&
    usesCoffeeHome(run.inputSnapshot.site, unit.node)
  );
}

export function prepareCoffeePage(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  input: unknown,
): v.PageInput {
  ensure(isCoffeeUnit(run, unit), 409, "SOURCE_CHANGED");
  return assembleCoffeeHome(
    input,
    run.inputSnapshot,
    run.step === "design"
      ? { direction: unit.directionKey }
      : { selectedDirection: run.inputSnapshot.site.designDirection },
  );
}

type PageContext = Parameters<typeof validatePage>[2];

/**
 * S36 review fix: the shared deterministic pre-save repair chain for design
 * pages, whole-site content and refine. Order: drop fact values pasted onto
 * item ends, complete refs for facts the text already quotes, FAQ repair,
 * samples section, unsupported-claim removal, cut-out fragment removal. Every
 * step only cites, rebalances or deletes; none writes new claims.
 */
function collectAllowedImageAssets(run: AgentRunDoc): Set<string> {
  const allowed = new Set<string>();
  for (const p of run.inputSnapshot.products ?? []) {
    for (const id of p.assetIds ?? []) if (id) allowed.add(String(id));
  }
  for (const ca of run.inputSnapshot.coffeeAssets ?? []) {
    if (ca?.id) allowed.add(String(ca.id));
  }
  for (const step of run.steps ?? []) {
    for (const id of Object.values(step.generatedImages ?? {})) {
      if (id) allowed.add(String(id));
    }
    for (const b of step.draft?.blocks ?? []) {
      if (b.assetId) allowed.add(String(b.assetId));
      for (const it of b.items ?? []) {
        if (it.assetId) allowed.add(String(it.assetId));
      }
    }
  }
  return allowed;
}

function stripUnknownAssetIds(run: AgentRunDoc, page: v.PageInput): v.PageInput {
  const allowed = collectAllowedImageAssets(run);
  let changed = false;
  const blocks = page.blocks.map((b) => {
    let blockChanged = false;
    let assetId = b.assetId;
    if (assetId && !allowed.has(String(assetId))) {
      assetId = null;
      blockChanged = true;
    }
    let items = b.items;
    if (items?.length) {
      let itemsChanged = false;
      const nextItems = items.map((it) => {
        if (it.assetId && !allowed.has(String(it.assetId))) {
          itemsChanged = true;
          return { ...it, assetId: null };
        }
        return it;
      });
      if (itemsChanged) {
        items = nextItems;
        blockChanged = true;
      }
    }
    if (!blockChanged) return b;
    changed = true;
    return { ...b, assetId, ...(items ? { items } : {}) };
  });
  return changed ? { ...page, blocks } : page;
}

export function repairGeneratedPage(
  run: AgentRunDoc,
  page: v.PageInput,
  context: PageContext,
): v.PageInput {
  const facts = run.inputSnapshot.facts;
  let out = stripUnknownAssetIds(run, page);
  out = stripAppendedFactValues(out, facts, context);
  out = normalizeRequiredProductSections(out, facts, context);
  out = completeFactRefs(out, facts, context, run.inputSnapshot.products);
  out = repairFaq(out, facts, context, run.inputSnapshot.products);
  out = repairSamplesSection(out, facts, context);
  out = repairUnsourcedClaims(out, facts, context);
  out = repairBrokenFragments(out, facts, context);
  // Second pass: if claim-repair reset a required product section to the safe
  // placeholder even though citable facts exist for that section, fill verbatim.
  return normalizeRequiredProductSections(
    deduplicateRoleBlocks(out, context.type),
    facts,
    context,
  );
}

/**
 * S50 Step 1: Deterministic anti-repetition cleanup.
 * 1) Never keep BOTH `compliance-strip` and `certifications` on the same page
 *    (keep `certifications` on certifications pages, `compliance-strip` on home).
 * 2) Strip role-disallowed boilerplate blocks (e.g., compliance-strip/bento-grid/
 *    application-scenarios/faq pasted blindly onto about/contact/category/oem)
 *    as long as at least 2 meaningful non-image content blocks remain.
 */
export function deduplicateRoleBlocks(
  page: v.PageInput,
  pageType: string,
): v.PageInput {
  let blocks = [...page.blocks];

  const hasCompliance = blocks.some((b) => b.type === "compliance-strip");
  const hasCerts = blocks.some((b) => b.type === "certifications");
  if (hasCompliance && hasCerts) {
    const dropType =
      pageType === "certifications" ? "compliance-strip" : "certifications";
    blocks = blocks.filter((b) => b.type !== dropType);
  }

  const disallowed = ROLE_DISALLOWED_BLOCKS[pageType];
  if (disallowed?.length) {
    const disallowedSet = new Set(disallowed);
    const filtered = blocks.filter((b) => !disallowedSet.has(b.type));
    const coreCount = filtered.filter((b) => b.type !== "image").length;
    if (coreCount >= 2) {
      blocks = filtered;
    }
  }

  return blocks.length === page.blocks.length ? page : { ...page, blocks };
}

/**
 * S35: deterministic pre-save repair for whole-site generation (content and
 * refine). Same FAQ and unsupported-claim repair as design proposals; it only
 * rebalances, cites literal matching facts, or removes rejected claims.
 */
export function repairDraftPage(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  page: v.PageInput,
  options?: { preserveImageLayouts?: boolean },
): v.PageInput {
  const site = run.inputSnapshot.site;
  const node = unit.node;
  if (!node) return page;
  const context = {
    type: node.type,
    productId: node.productId,
    productIds: site.productIds,
    requiredProductSections: site.plan?.strategy?.productSections,
    paths: (site.plan?.nodes ?? []).map((n) => n.path),
    brandName: site.name,
    language: site.language,
    allowDemoFacts: !!site.demoMode,
    identifiers: snapshotIdentifiers(run),
    coffeeProducts: snapshotCoffeeProducts(run),
  };
  if (run.step === "content" || run.step === "refine")
    page = inheritArtDirection(page, site.designDirection);
  // The image pass still needs the proposed layout so it can fill its slots.
  // Validate and capture the final draft with the same layout fallback as design.
  return repairGeneratedPage(
    run,
    options?.preserveImageLayouts ? page : resolveAgentPage(page),
    context,
  );
}

export const outputSchemas = {
  design: z.toJSONSchema(v.designOutput, { unrepresentable: "any" }),
  review: z.toJSONSchema(reviewOutput),
  research: z.toJSONSchema(v.plan, { unrepresentable: "any" }),
  interview: z.toJSONSchema(v.interviewOutput, { unrepresentable: "any" }),
  content: z.toJSONSchema(z.object({ page: v.pageInput }).strict(), {
    unrepresentable: "any",
  }),
  rewrite: z.toJSONSchema(z.object({ block: v.block }).strict(), {
    unrepresentable: "any",
  }),
} as const;

const UNSUPPORTED_STRICT_KEYWORDS = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "uniqueItems",
  "propertyNames",
  "default",
]);

function makeNullable(node: Record<string, unknown>): Record<string, unknown> {
  if (node.type === "null") return node;
  if (typeof node.type === "string") {
    return { ...node, type: [node.type, "null"] };
  }
  if (Array.isArray(node.type)) {
    return node.type.includes("null")
      ? node
      : { ...node, type: [...node.type, "null"] };
  }
  if (Array.isArray(node.anyOf)) {
    const hasNull = node.anyOf.some(
      (item) =>
        item &&
        typeof item === "object" &&
        (item as Record<string, unknown>).type === "null",
    );
    return hasNull
      ? node
      : { ...node, anyOf: [...node.anyOf, { type: "null" }] };
  }
  return { anyOf: [node, { type: "null" }] };
}

/**
 * Converts a Zod-generated JSON Schema into the strict subset accepted by OpenAI
 * and OpenAI-compatible `response_format: { type: "json_schema", strict: true }`
 * endpoints:
 * - Every object declares `additionalProperties: false` and lists all property
 *   keys in `required`.
 * - Optional object properties are widened to nullable so strict mode accepts null.
 * - Validation keywords rejected by strict decoders (minLength, pattern, etc.)
 *   are stripped while full Zod + factual validation still runs server-side.
 */
export function toStrictOpenAiJsonSchema(
  schema: unknown,
): Record<string, unknown> {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    };
  }
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(src)) {
    if (UNSUPPORTED_STRICT_KEYWORDS.has(k) || k === "required") continue;
    if (
      k === "properties" &&
      val &&
      typeof val === "object" &&
      !Array.isArray(val)
    ) {
      const origReq = new Set(
        Array.isArray(src.required) ? src.required.map(String) : [],
      );
      const nextProps: Record<string, unknown> = {};
      const allKeys: string[] = [];
      for (const [pk, pv] of Object.entries(val as Record<string, unknown>)) {
        allKeys.push(pk);
        const converted = toStrictOpenAiJsonSchema(pv);
        nextProps[pk] = origReq.has(pk) ? converted : makeNullable(converted);
      }
      out.properties = nextProps;
      out.required = allKeys;
      out.additionalProperties = false;
    } else if (k === "items") {
      out.items = toStrictOpenAiJsonSchema(val);
    } else if (k === "anyOf" && Array.isArray(val)) {
      out.anyOf = val.map((item) => toStrictOpenAiJsonSchema(item));
    } else if (k === "oneOf" && Array.isArray(val)) {
      out.anyOf = val.map((item) => toStrictOpenAiJsonSchema(item));
    } else if (k === "allOf" && Array.isArray(val)) {
      out.allOf = val.map((item) => toStrictOpenAiJsonSchema(item));
    } else if (k === "additionalProperties") {
      out.additionalProperties = false;
    } else if (k === "$defs" && val && typeof val === "object") {
      const defs: Record<string, unknown> = {};
      for (const [dk, dv] of Object.entries(val as Record<string, unknown>)) {
        defs[dk] = toStrictOpenAiJsonSchema(dv);
      }
      out.$defs = defs;
    } else {
      out[k] = val;
    }
  }
  if (out.type === "object") {
    if (!out.properties) out.properties = {};
    if (!out.required)
      out.required = Object.keys(out.properties as Record<string, unknown>);
    out.additionalProperties = false;
  }
  return out;
}

const BLOCK_HEIGHT_WEIGHTS: Record<string, number> = {
  image: 520,
  "product-grid": 640,
  "category-grid": 540,
  gallery: 580,
  showcase: 620,
  split: 460,
  features: 440,
  process: 420,
  customization: 440,
  evidence: 420,
  "case-study": 480,
  comparison: 460,
  specs: 420,
  metrics: 280,
  certifications: 380,
  downloads: 340,
  faq: 480,
  cta: 260,
  text: 320,
};

export function estimateHomepageHeightPx(page: v.PageInput): number {
  const heroAndChrome = 920; // header + hero + footer
  let total = heroAndChrome;
  for (const b of page.blocks) {
    total += BLOCK_HEIGHT_WEIGHTS[b.type] ?? 380;
  }
  return total;
}

export function extractFailedBlockKeys(
  issues: Array<{ field: string; blockKey?: string | null }>,
): string[] {
  const keys = new Set<string>();
  for (const issue of issues) {
    if (issue.blockKey) {
      keys.add(issue.blockKey);
      continue;
    }
    const m = /^blocks\.([^.]+)/.exec(issue.field);
    if (m?.[1]) keys.add(m[1]);
  }
  return [...keys];
}

export function validationFeedback(error: unknown): AgentValidationFeedback[] {
  if (!(error instanceof z.ZodError))
    return [{ path: "response", code: "invalid_json" }];
  const fields = new Set([
    "strategy",
    "offering",
    "buyingJourney",
    "decisionFactors",
    "navigation",
    "nodeKeys",
    "productSections",
    "visualPriorities",
    "detail",
    "nodeKey",
    "design",
    "purpose",
    "frame",
    "ratio",
    "fit",
    "focus",
    "directions",
    "rationale",
    "presentation",
    "visualStyle",
    "heroLayout",
    "density",
    "composition",
    "version",
    "typography",
    "palette",
    "surface",
    "headerStyle",
    "radius",
    "pack",
    "productLayout",
    "nodes",
    "keywords",
    "clusters",
    "key",
    "path",
    "title",
    "type",
    "parentKey",
    "productId",
    "term",
    "intent",
    "cluster",
    "label",
    "page",
    "block",
    "blocks",
    "bespokeSource",
    "bespoke",
    "compiler",
    "html",
    "css",
    "metaDescription",
    "refs",
    "factId",
    "revision",
    "heading",
    "body",
    "table",
    "columns",
    "rows",
    "faq",
    "question",
    "answer",
    "detail",
    "assetId",
    "alt",
    "questions",
    "id",
    "subjectId",
    "items",
    "layout",
    "tone",
    "brief",
    "buyerQuestions",
    "requiredFactTypes",
    "sections",
    "href",
    "navigationLabel",
    "headline",
    "summary",
    "primaryActionLabel",
    "designNotes",
    "schemaVersion",
    "pageType",
    "language",
    "themeId",
    "seo",
    "hero",
    "categoryLabel",
    "primaryAction",
    "target",
    "secondaryActionLabel",
    "image",
    "variant",
    "trustBar",
    "kind",
    "fact",
    "documentAssetId",
    "productMatrix",
    "cards",
    "pitch",
    "specs",
    "applications",
    "scene",
    "buyerGuidance",
    "productIds",
    "factoryQc",
    "stage",
    "oemProcess",
    "mode",
    "steps",
    "faqRfq",
    "topic",
    "inquiry",
    "lead",
    "bespoke",
    "compiler",
  ]);
  const SAFE_OFFENDING_TOKEN_RE =
    /^(?:\d+(?:[.,]\d+){0,2}|[A-Za-z]{2,12}(?:[ -]?\d{2,5}(?::\d{4})?)?)$/;
  // Only validator field names, limits, and strictly bounded numeric/cert tokens — never model prose.
  return error.issues.slice(0, 12).map((issue) => {
    const customParams =
      issue.code === "custom"
        ? (issue.params as Record<string, unknown> | undefined)
        : undefined;
    const qualityCode =
      customParams &&
      /^(CONTENT|BESPOKE)_[A-Z0-9_]+$/.test(String(customParams.qualityCode ?? ""))
        ? String(customParams.qualityCode)
        : undefined;
    const rawToken =
      customParams && typeof customParams.token === "string"
        ? customParams.token.trim()
        : "";
    const offendingToken =
      (qualityCode === "CONTENT_UNSOURCED_NUMBER" ||
        qualityCode === "CONTENT_UNSOURCED_CERTIFICATION") &&
      rawToken.length > 0 &&
      rawToken.length <= 20 &&
      SAFE_OFFENDING_TOKEN_RE.test(rawToken)
        ? rawToken
        : undefined;
    const maximum =
      "maximum" in issue && typeof issue.maximum === "number"
        ? issue.maximum
        : undefined;
    const minimum =
      "minimum" in issue && typeof issue.minimum === "number"
        ? issue.minimum
        : undefined;
    return {
      path: issue.path
        .map((part) =>
          typeof part === "number"
            ? part
            : fields.has(String(part))
              ? String(part)
              : "field",
        )
        .join("."),
      code: issue.code,
      ...(qualityCode ? { qualityCode } : {}),
      ...(offendingToken ? { offendingToken } : {}),
      ...(maximum !== undefined ? { maximum } : {}),
      ...(minimum !== undefined ? { minimum } : {}),
    };
  });
}

export function validateGeneratedComposition(
  run: AgentRunDoc,
  page: v.PageInput,
  type: string,
): void {
  if (page.bespokeSource) return;
  // Frozen legacy runs keep their former contract. New B2B runs cannot silently
  // fall back to the old one-screen template or mark thin output as complete.
  if (
    !["brand-site-v3", "brand-site-v4"].includes(
      run.inputSnapshot.skillProfile?.version ?? "",
    ) ||
    !(
      run.inputSnapshot.site.buyerProfile ||
      run.inputSnapshot.site.plan?.strategy
    )
  )
    return;
  v.presentation
    .extend({ composition: v.composition })
    .parse(page.presentation);
  const issues = compositionIssues(page, type);
  if (issues.length)
    throw new z.ZodError(
      issues.map((i) => ({
        code: "custom" as const,
        path: ["page", ...i.field.split(".")],
        message: "Composition requirement",
        params: { qualityCode: i.code },
      })),
    );
}

export function countDirectionDifferences(
  a: v.PageInput,
  b: v.PageInput,
): number {
  const compA = a.presentation?.composition as
    | Record<string, unknown>
    | undefined;
  const compB = b.presentation?.composition as
    | Record<string, unknown>
    | undefined;
  const axes = [
    "typography",
    "navigation",
    "productLayout",
    "palette",
    "headerStyle",
    "pack",
  ] as const;
  let diff =
    axes.filter((k) => compA?.[k] !== compB?.[k]).length +
    (a.presentation?.heroLayout !== b.presentation?.heroLayout ? 1 : 0);
  const crA = a.presentation?.creative;
  const crB = b.presentation?.creative;
  if (crA || crB) {
    if (crA?.conceptName !== crB?.conceptName) diff += 1;
    if (
      crA?.tokens?.bgCanvas !== crB?.tokens?.bgCanvas ||
      crA?.tokens?.accent !== crB?.tokens?.accent ||
      crA?.tokens?.displayFont !== crB?.tokens?.displayFont
    ) {
      diff += 1;
    }
  }
  return diff;
}

export function prepareBespokeContentPage(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  input: unknown,
): v.PageInput {
  const site = run.inputSnapshot.site;
  const node = unit.node;
  ensure(node, 409, "PLAN_INVALID");
  let page: v.PageInput;
  if (
    typeof input === "string" ||
    (input &&
      typeof input === "object" &&
      typeof (input as { rawEnvelope?: unknown }).rawEnvelope === "string")
  ) {
    const parsed = parseBespokeAgentOutput(input, run, unit);
    if (parsed.compilerErrors.length) {
      throw new z.ZodError(
        parsed.compilerErrors.map((e) => ({
          code: "custom" as const,
          path: ["bespoke", "compiler"],
          message: e.detail.slice(0, 200),
          params: { qualityCode: "BESPOKE_" + e.code },
        })),
      );
    }
    page = parsed.page;
  } else {
    const rawOut = input as { page?: unknown } | null | undefined;
    page = v.pageInput.parse(rawOut?.page ?? input);
  }
  const pageContext = {
    type: node.type,
    productId: node.productId,
    productIds: site.productIds,
    requiredProductSections: site.plan?.strategy?.productSections,
    paths: (site.plan?.nodes ?? []).map((n) => n.path),
    brandName: site.name,
    language: site.language,
    allowDemoFacts: !!site.demoMode,
    identifiers: snapshotIdentifiers(run),
    coffeeProducts: snapshotCoffeeProducts(run),
  };
  const issues = validatePage(page, run.inputSnapshot.facts, pageContext);
  if (issues.length) {
    throw new z.ZodError(
      issues.map((i) => ({
        code: "custom" as const,
        path: ["bespoke", ...i.field.split(".")],
        message: "Draft validation requirement",
        params: {
          qualityCode: "CONTENT_" + i.code,
          ...(i.token ? { token: i.token } : {}),
        },
      })),
    );
  }
  return page;
}

export function prepareDesignPage(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  input: unknown,
) {
  if (isBespokeRun(run)) {
    const site = run.inputSnapshot.site;
    const node = unit.node;
    ensure(node, 409, "PLAN_INVALID");
    let d: z.infer<typeof v.designPageOutput>;
    if (
      typeof input === "string" ||
      (input &&
        typeof input === "object" &&
        typeof (input as { rawEnvelope?: unknown }).rawEnvelope === "string")
    ) {
      const parsed = parseBespokeAgentOutput(input, run, unit);
      if (parsed.compilerErrors.length) {
        throw new z.ZodError(
          parsed.compilerErrors.map((e) => ({
            code: "custom" as const,
            path: ["bespoke", "compiler"],
            message: e.detail.slice(0, 200),
            params: { qualityCode: "BESPOKE_" + e.code },
          })),
        );
      }
      if (unit.pageKind === "home") {
        ensure(parsed.bespokeDesignSystem, 502, "AI_OUTPUT_INVALID");
      }
      d = v.designPageOutput.parse({
        label: parsed.label ?? "Bespoke Direction",
        rationale: parsed.rationale ?? parsed.page.title,
        page: parsed.page,
        ...(parsed.bespokeDesignSystem
          ? { bespokeDesignSystem: parsed.bespokeDesignSystem }
          : {}),
      });
    } else {
      d = v.designPageOutput.parse(input);
    }
    const pageContext = {
      type: node.type,
      productId: node.productId,
      productIds: site.productIds,
      requiredProductSections: site.plan?.strategy?.productSections,
      paths: (site.plan?.nodes ?? []).map((n) => n.path),
      brandName: site.name,
      language: site.language,
      allowDemoFacts: !!site.demoMode,
      identifiers: snapshotIdentifiers(run),
      coffeeProducts: snapshotCoffeeProducts(run),
    };
    const issues = validatePage(d.page, run.inputSnapshot.facts, pageContext);
    if (issues.length) {
      throw new z.ZodError(
        issues.map((i) => ({
          code: "custom" as const,
          path: ["bespoke", ...i.field.split(".")],
          message: "Draft validation requirement",
          params: {
            qualityCode: "CONTENT_" + i.code,
            ...(i.token ? { token: i.token } : {}),
          },
        })),
      );
    }
    if (unit.directionKey === "alternate" && unit.pageKind === "home") {
      const primaryStep = run.steps.find(
        (u) => u.directionKey === "primary" && u.pageKind === "home",
      );
      const primaryOut = primaryStep?.output as
        | { page?: v.PageInput; bespokeDesignSystem?: { brandCss?: string } }
        | null
        | undefined;
      if (
        primaryOut?.page?.bespokeSource &&
        d.page.bespokeSource &&
        primaryOut.page.bespokeSource.html === d.page.bespokeSource.html &&
        primaryOut.page.bespokeSource.css === d.page.bespokeSource.css &&
        primaryOut.bespokeDesignSystem?.brandCss ===
          d.bespokeDesignSystem?.brandCss
      ) {
        throw new z.ZodError([
          {
            code: "custom",
            path: ["bespoke"],
            message: "Distinct bespoke layout required",
            params: { qualityCode: "CONTENT_DIRECTIONS_REQUIRED" },
          },
        ]);
      }
    }
    return d;
  }
  const coffee = isCoffeeUnit(run, unit);
  const d = coffee
    ? v.designPageOutput.parse({
        label:
          unit.directionKey === "alternate"
            ? "Alternative equipment selection"
            : "Coffee equipment selection",
        rationale:
          "A dedicated commercial coffee homepage organized around equipment fit, operating context and a trade inquiry.",
        page: prepareCoffeePage(run, unit, input),
      })
    : v.designPageOutput.parse(normalizeNullableAxes(input));
  const site = run.inputSnapshot.site;
  const node = unit.node;
  ensure(node, 409, "PLAN_INVALID");
  if (!coffee) d.page = resolveAgentPage(d.page);
  if (!coffee && unit.pageKind === "home" && unit.directionKey)
    d.page = lockMoodboard(d.page, run.inputSnapshot.genomes?.[unit.directionKey]);
  const pageContext = {
    type: node.type,
    productId: node.productId,
    productIds: site.productIds,
    requiredProductSections: site.plan?.strategy?.productSections,
    paths: (site.plan?.nodes ?? []).map((n) => n.path),
    brandName: site.name,
    language: site.language,
    allowDemoFacts: !!site.demoMode,
    identifiers: snapshotIdentifiers(run),
    coffeeProducts: snapshotCoffeeProducts(run),
  };
  // Strict slot validation must not be weakened by automatic ref-completion
  // or claim rewrites. Detail and pre-S38 runs still use the legacy repair.
  if (unit.pageKind === "detail" && d.page.presentation) {
    const home = run.steps.find(
      (u) =>
        u.directionKey === unit.directionKey &&
        u.pageKind === "home" &&
        u.status === "succeeded",
    );
    const identity = (home?.output as { page?: v.PageInput } | null)?.page?.presentation;
    if (identity) d.page = inheritArtDirection(d.page, identity);
  }
  if (!coffee) d.page = repairGeneratedPage(run, d.page, pageContext);
  validateGeneratedComposition(run, d.page, node.type);
  const missingDesign = d.page.blocks.filter((b) => !b.design);
  if (missingDesign.length) {
    throw new z.ZodError(
      missingDesign.map((b) => ({
        code: "custom" as const,
        path: ["page", "blocks", b.key, "design"],
        message: "Block design metadata required",
        params: { qualityCode: "CONTENT_SECTION_DESIGN_REQUIRED" },
      })),
    );
  }
  const issues = validatePage(d.page, run.inputSnapshot.facts, pageContext);
  if (issues.length)
    throw new z.ZodError(
      issues.map((i) => ({
        code: "custom" as const,
        path: ["page", ...i.field.split(".")],
        message: "Draft validation requirement",
        params: { qualityCode: "CONTENT_" + i.code },
      })),
    );
  if (unit.pageKind === "detail") {
    const home = run.steps.find(
      (u) =>
        u.directionKey === unit.directionKey &&
        u.pageKind === "home" &&
        u.status === "succeeded",
    );
    const homePage = (home?.output as { page?: v.PageInput } | null)?.page;
    ensure(
      homePage &&
        JSON.stringify(homePage.presentation?.composition) ===
          JSON.stringify(d.page.presentation?.composition),
      502,
      "AI_OUTPUT_INVALID",
    );
  }
  if (unit.directionKey === "alternate" && unit.pageKind === "home") {
    const primaryStep = run.steps.find(
      (u) => u.directionKey === "primary" && u.pageKind === "home",
    );
    const a = (primaryStep?.output as { page?: v.PageInput } | null | undefined)
      ?.page;
    ensure(a, 502, "AI_OUTPUT_INVALID");
    const rhythm = (p: v.PageInput) =>
      JSON.stringify(
        p.blocks.map((b) => [b.type, b.design?.frame, b.design?.ratio]),
      );
    // If the model echoed primary's pack/hero despite contrasting section rhythm
    // (common when operator instructions specify a strong brand palette),
    // deterministically apply the contrasting pack & hero axis so the user
    // always gets two visibly distinct design directions.
    if (
      rhythm(a) !== rhythm(d.page) &&
      d.page.presentation &&
      countDirectionDifferences(a, d.page) < 2
    ) {
      const aComp = a.presentation?.composition;
      const bComp = d.page.presentation.composition;
      const nextPack =
        bComp && aComp?.pack && bComp.pack === aComp.pack
          ? aComp.pack === "precision"
            ? ("flagship" as const)
            : ("precision" as const)
          : bComp?.pack;
      const nextHero =
        a.presentation?.heroLayout &&
        d.page.presentation.heroLayout === a.presentation.heroLayout
          ? a.presentation.heroLayout === "split"
            ? ("editorial" as const)
            : ("split" as const)
          : d.page.presentation.heroLayout;
      d.page = {
        ...d.page,
        presentation: {
          ...d.page.presentation,
          heroLayout: nextHero,
          ...(bComp
            ? {
                composition: {
                  ...bComp,
                  ...(nextPack ? { pack: nextPack } : {}),
                },
              }
            : {}),
        },
      };
    }
    const differences = countDirectionDifferences(a, d.page);
    const previousGrid = a.blocks.find((b) => b.key === coffeeBlocks.products);
    const nextGrid = d.page.blocks.find((b) => b.key === coffeeBlocks.products);
    if (
      differences < 2 ||
      rhythm(a) === rhythm(d.page) ||
      (coffee && previousGrid?.layout === nextGrid?.layout)
    )
      throw new z.ZodError([
        {
          code: "custom",
          path: ["page"],
          message: "Distinct layout required",
          params: { qualityCode: "CONTENT_DIRECTIONS_REQUIRED" },
        },
      ]);
  }
  return d;
}
