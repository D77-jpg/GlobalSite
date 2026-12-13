import { z } from "zod";
import type { AgentCaptureData, PageInput } from "./agents/types";
import type { SkillGuardrails } from "./skill-registry.service";
import {
  compileCreativeDesign,
  enforceAccessibleTokens,
  type CompiledCreativeResult,
  type CreativeDesign,
} from "./creative-compiler.service";

/**
 * S49-C1: Deterministic Playwright 1440/390 Visual Self-Critique & Auto-Polish Engine.
 *
 * Evaluates real rendered browser geometry against a Skill bundle's guardrails.json
 * and automatically applies bounded (max 2 rounds) contrast/layout/overflow repairs
 * or generates targeted critique instructions for a creative refinement pass.
 */

export type ViewportMetrics = {
  label: string;
  width: number;
  height: number;
  horizontalOverflowPx: number;
  heroHeightPx: number;
  heroImgHeightPx: number;
  ctaVisibleAboveFold: boolean;
  trustBarHasEllipsis: boolean;
  emptyQuoteBarVisible: boolean;
  previewInvalidInFooter: boolean;
  maxSectionPaddingPx: number;
  navLinkWrapped: boolean;
  brokenImages?: number;
};

export type VisualCritiqueReport = {
  score: number;
  passed: boolean;
  hardFailures: string[];
  suggestions: string[];
  viewports: ViewportMetrics[];
};

export const DEFAULT_CREATIVE_GUARDRAILS: SkillGuardrails = {
  schemaVersion: "1.0",
  viewports: [
    { label: "desktop", width: 1440, height: 900 },
    { label: "mobile", width: 390, height: 844 },
  ],
  maxHorizontalOverflowPx: 2,
  requireFullBleedHomeHero: false,
  requireLeftAlignedDesktopHomeHero: false,
  requireHiddenEmptyQuoteBar: true,
  requireZeroEllipsisTrustBar: true,
  minSingleProductCardWidthRatio: 0.65,
  minBreadcrumbBottomPaddingPx: 6,
  forbidPreviewInvalidFooter: true,
};

export function evaluatePageGuardrails(
  metrics: ViewportMetrics[],
  guardrails: SkillGuardrails = DEFAULT_CREATIVE_GUARDRAILS,
): VisualCritiqueReport {
  const hardFailures: string[] = [];
  const suggestions: string[] = [];
  let penalty = 0;

  for (const vp of metrics) {
    if (vp.horizontalOverflowPx > guardrails.maxHorizontalOverflowPx) {
      hardFailures.push(`${vp.label}_horizontal_overflow:${vp.horizontalOverflowPx}px`);
      suggestions.push(
        `Eliminate ${vp.horizontalOverflowPx}px horizontal overflow on ${vp.label} (${vp.width}px) by constraining media/tables to max-width: 100% and clipping oversized grid tracks.`,
      );
      penalty += 22;
    }
    if (guardrails.requireHiddenEmptyQuoteBar && vp.emptyQuoteBarVisible) {
      hardFailures.push(`${vp.label}_empty_quote_bar_visible`);
      penalty += 15;
    }
    if (guardrails.forbidPreviewInvalidFooter && vp.previewInvalidInFooter) {
      hardFailures.push(`${vp.label}_preview_invalid_footer`);
      penalty += 15;
    }
    if (guardrails.requireZeroEllipsisTrustBar && vp.trustBarHasEllipsis) {
      hardFailures.push(`${vp.label}_trust_bar_ellipsis`);
      suggestions.push(
        `Shorten trust bar fact phrases so zero "..." truncation appears on ${vp.label}.`,
      );
      penalty += 10;
    }
    if (!vp.ctaVisibleAboveFold && vp.heroHeightPx > 0) {
      suggestions.push(
        `Tighten hero vertical padding or display headline scale on ${vp.label} so the primary CTA sits cleanly above the ${vp.height}px fold.`,
      );
      penalty += 8;
    }
    if (vp.navLinkWrapped && vp.width >= 1200) {
      suggestions.push(
        `Shorten top navigation labels or tighten header link spacing on ${vp.label} to prevent two-line nav wrapping.`,
      );
      penalty += 6;
    }
    if (vp.maxSectionPaddingPx > 148) {
      suggestions.push(
        `Reduce oversized section vertical padding (${vp.maxSectionPaddingPx}px) on ${vp.label} to eliminate hollow whitespace voids.`,
      );
      penalty += 6;
    }
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  return {
    score,
    passed: hardFailures.length === 0 && score >= 85,
    hardFailures,
    suggestions,
    viewports: metrics,
  };
}

export type AutoPolishResult = {
  creative: CreativeDesign;
  compiled: CompiledCreativeResult;
  appliedFixes: string[];
  polishRound: number;
};

/**
 * Deterministically repairs common layout, overflow, fold-balance, and WCAG
 * contrast flaws in an AI-authored CreativeDesign spec (bounded to max 2 rounds).
 */
export function autoPolishCreativeSpec(
  input: CreativeDesign,
  report: VisualCritiqueReport,
  round = 1,
): AutoPolishResult {
  const polishRound = Math.min(Math.max(1, round), 2);
  const appliedFixes: string[] = [];

  const { tokens, adjustments } = enforceAccessibleTokens(input.tokens);
  appliedFixes.push(...adjustments);

  let nextGap = tokens.sectionGapPx;
  const extraCss: string[] = [];

  const hasOverflow = report.hardFailures.some((f) =>
    f.includes("horizontal_overflow"),
  );
  if (hasOverflow) {
    extraCss.push(
      `@media (max-width: 820px) { .creative-site .b2b-section, .creative-site .composition-hero { overflow-x: clip; } .creative-site img, .creative-site table { max-width: 100%; } }`,
    );
    appliedFixes.push("Added mobile overflow containment rule");
  }

  const hasFoldIssue = report.suggestions.some((s) =>
    s.includes("above the"),
  );
  if (hasFoldIssue) {
    extraCss.push(
      `.creative-site .composition-hero { padding-block: clamp(44px, 5.5vh, 72px); }`,
    );
    appliedFixes.push("Tightened hero padding so primary CTA sits above the fold");
  }

  const hasVoidIssue = report.suggestions.some((s) =>
    s.includes("hollow whitespace"),
  );
  if (hasVoidIssue && nextGap > 76) {
    nextGap = 72;
    appliedFixes.push("Tightened sectionGapPx to 72px to eliminate whitespace voids");
  }

  const polished: CreativeDesign = {
    ...input,
    tokens: { ...tokens, sectionGapPx: nextGap },
    bespokeCss: [input.bespokeCss.trim(), ...extraCss]
      .filter(Boolean)
      .join("\n")
      .slice(0, 8000),
  };

  const compiled = compileCreativeDesign(polished);
  if (!compiled) {
    throw new Error("CREATIVE_POLISH_COMPILE_FAILED");
  }
  return { creative: polished, compiled, appliedFixes, polishRound };
}

export function buildCreativePolishPrompt(
  creative: CreativeDesign,
  report: VisualCritiqueReport,
): string {
  return [
    `Visual critique for bespoke creative concept "${creative.conceptName}" (score ${report.score}/100):`,
    report.hardFailures.length
      ? `Hard failures to fix immediately: ${report.hardFailures.join("; ")}.`
      : "No hard failures.",
    report.suggestions.length
      ? `Targeted visual improvements: ${report.suggestions.join(" | ")}.`
      : "Layout geometry passed; refine typographic hierarchy and subtle surface rhythm only if needed.",
    "Preserve all confirmed facts, factRefs, and the brand's distinct creative identity. Return updated presentation.creative with safe scoped CSS (no url(), no @import, no position:fixed).",
  ].join("\n");
}

// S65-E. The model supplies six observations, never the decision to edit,
// the budget, arbitrary CSS or a trusted total.
const dimension = z.enum([
  "brand",
  "hero",
  "typography",
  "surfaces",
  "imagery",
  "mobile",
]);
const score = z.number().int().min(0).max(100);
export const aestheticInput = z
  .object({
    scores: z
      .object({
        brand: score,
        hero: score,
        typography: score,
        surfaces: score,
        imagery: score,
        mobile: score,
      })
      .strict(),
    corrections: z
      .array(
        z
          .object({
            dimension,
            target: z.string().min(1).max(60).nullable(),
            action: z.enum([
              "spacing",
              "framing",
              "contrast",
              "overflow",
              "copy",
              "block",
              "manual",
            ]),
            severity: z.enum(["warning", "error"]),
            instruction: z.string().trim().min(1).max(360),
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
export function scoreVisualCritique(input: unknown) {
  const parsed = aestheticInput.parse(input);
  const total = Math.round(
    Object.values(parsed.scores).reduce((a, b) => a + b, 0) / 6,
  );
  return { ...parsed, total };
}
export type Aesthetics = ReturnType<typeof scoreVisualCritique>;
export const MAX_LOCAL_ROUNDS = 2;
export const MAX_AI_ROUNDS = 1;

export function measuredDefects(capture: AgentCaptureData) {
  const defects = new Set(
    evaluatePageGuardrails(capture.guardrails ?? []).hardFailures,
  );
  for (const v of capture.guardrails ?? []) {
    if (v.horizontalOverflowPx > 0) defects.add(v.width + "_overflow");
    if (v.brokenImages) defects.add(v.width + "_broken_images");
  }
  for (const m of capture.metrics) {
    if (m.overflow) defects.add(m.width + "_overflow");
    if (m.brokenImages) defects.add(m.width + "_broken_images");
  }
  return [...defects];
}
export function polishPlan(
  card: Aesthetics | undefined,
  capture: AgentCaptureData,
) {
  const corrections = card?.corrections ?? [];
  const triggered =
    (card && card.total < 82) ||
    corrections.some((c) => c.severity === "error") ||
    measuredDefects(capture).length > 0;
  const targets = triggered
    ? corrections.filter((c) => c.action === "copy" || c.action === "block")
    : [];
  return { triggered, targets };
}

// Pure, page-local layout pass. Do not override a shared site direction or
// apply raw instructions to the output. Re-measure before the second pass.
export function localPolish(
  page: PageInput,
  capture: AgentCaptureData,
  card: Aesthetics | undefined,
  round: number,
  allowCreative = true,
) {
  if (!Number.isInteger(round) || round < 1 || round > MAX_LOCAL_ROUNDS)
    return null;
  const next = structuredClone(page);
  const report = evaluatePageGuardrails(capture.guardrails ?? []);
  const actions = new Set(card?.corrections.map((c) => c.action));
  const overflow =
    capture.metrics.some((m) => m.overflow) ||
    report.viewports.some((v) => v.horizontalOverflowPx > 0) ||
    report.hardFailures.some((f) => f.includes("horizontal_overflow")) ||
    actions.has("overflow");
  const fold =
    actions.has("framing") ||
    report.viewports.some((v) => v.heroHeightPx > 0 && !v.ctaVisibleAboveFold);
  const spacing =
    actions.has("spacing") ||
    report.viewports.some((v) => v.maxSectionPaddingPx > 148);
  const p = next.presentation;
  if (round === 1 && allowCreative && p?.creative) {
    if (overflow) report.hardFailures.push("mobile_horizontal_overflow");
    if (fold) report.suggestions.push("Keep CTA above the fold");
    if (spacing) report.suggestions.push("Reduce hollow whitespace");
    const polished = autoPolishCreativeSpec(p.creative, report, round);
    if (polished.appliedFixes.length) p.creative = polished.creative;
  }
  if (p && (fold || overflow)) {
    const pictured = next.blocks.some((b) => b.type === "image" && b.assetId);
    p.heroLayout = pictured && round === 1 ? "split" : "stacked";
  }
  if (spacing && p) p.density = "compact";
  if (spacing || overflow) {
    for (const block of next.blocks)
      if (block.design) {
        block.design.density = "compact";
        if (overflow && round === 2) block.design.fit = "contain";
      }
  }
  return JSON.stringify(next) === JSON.stringify(page) ? null : next;
}

export const targetedEdit = z
  .object({
    edits: z
      .array(
        z
          .object({
            target: z.string().min(1).max(60).nullable(),
            field: z.enum(["headline", "summary", "heading", "body"]),
            text: z
              .string()
              .trim()
              .min(1)
              .max(1000)
              .regex(/^[^<>]+$/),
          })
          .strict(),
      )
      .min(1)
      .max(6),
  })
  .strict();
export function applyTargetedEdit(
  page: PageInput,
  card: Aesthetics,
  raw: unknown,
  protectedTokens: RegExp = /\d+(?:[.,]\d+)*/g,
) {
  const next = structuredClone(page);
  const allowed = card.corrections.filter(
    (c) => c.action === "copy" || c.action === "block",
  );
  for (const { target, field, text } of targetedEdit.parse(raw).edits) {
    if (!allowed.some((c) => c.target === target)) return null;
    const owner =
      target === null
        ? next.presentation
        : next.blocks.find((b) => b.key === target);
    if (
      !owner ||
      !(field in owner) ||
      ["headline", "summary"].includes(field) !== (target === null)
    )
      return null;
    const previous = Reflect.get(owner, field);
    // Aesthetic edits cannot introduce, remove or renumber specifications.
    const numbers = (s: string) => s.match(protectedTokens)?.join("|") ?? "";
    if (
      typeof previous !== "string" ||
      !previous.trim() ||
      numbers(previous) !== numbers(text)
    )
      return null;
    Reflect.set(owner, field, text);
  }
  return next;
}
