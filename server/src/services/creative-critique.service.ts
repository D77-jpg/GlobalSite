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
