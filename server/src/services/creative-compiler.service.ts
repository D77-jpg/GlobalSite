import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { brandMarkSpecSchema } from "./svg-logo-compiler.service";

/**
 * S49-C1: Sandboxed Bespoke Creative Design & Static CSS AST Compiler.
 *
 * Enables genuinely original, non-enumerable visual design per brand while
 * preserving 100% strict CSP (zero inline <style>, zero style="" attributes,
 * zero <script>, zero external url(), zero XSS) and mathematical WCAG AA
 * contrast guarantees.
 */

export const CREATIVE_FONT_KEYS = [
  "inter",
  "plus-jakarta",
  "space-grotesk",
  "barlow",
  "barlow-condensed",
  "cormorant",
  "source-serif",
  "jetbrains-mono",
] as const;

export type CreativeFontKey = (typeof CREATIVE_FONT_KEYS)[number];

const FONT_STACKS: Record<CreativeFontKey, string> = {
  inter: '"Inter", system-ui, -apple-system, sans-serif',
  "plus-jakarta": '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
  "space-grotesk": '"Space Grotesk", "Inter", system-ui, sans-serif',
  barlow: '"Barlow", "Inter", system-ui, sans-serif',
  "barlow-condensed": '"Barlow Condensed", "Barlow", system-ui, sans-serif',
  cormorant: '"Cormorant Garamond", "Source Serif 4", Georgia, serif',
  "source-serif": '"Source Serif 4", Georgia, serif',
  "jetbrains-mono": '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
};

const hexColor = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/);

export const creativeTokensSchema = z
  .object({
    bgCanvas: hexColor,
    bgSurface: hexColor,
    bgContrast: hexColor,
    inkPrimary: hexColor,
    inkSecondary: hexColor,
    inkOnContrast: hexColor,
    accent: hexColor,
    accentInk: hexColor,
    hairline: hexColor,
    displayFont: z.enum(CREATIVE_FONT_KEYS),
    bodyFont: z.enum(CREATIVE_FONT_KEYS),
    monoFont: z.enum(["jetbrains-mono", "inter"]).default("jetbrains-mono"),
    radiusPx: z.number().int().min(0).max(28).default(4),
    sectionGapPx: z.number().int().min(48).max(144).default(88),
  })
  .strict();

export const lightingMoodSchema = z.enum([
  "nordic-daylight", "clinical-bright", "architectural-warm",
  "studio-minimal", "industrial-crisp", "cinematic-dark",
]);
export type LightingMood = z.infer<typeof lightingMoodSchema>;

export const creativeDesignSchema = z
  .object({
    version: z.literal("creative-v1"),
    conceptName: z.string().trim().min(2).max(80),
    moodSummary: z.string().trim().min(8).max(260),
    tokens: creativeTokensSchema,
    bespokeCss: z.string().max(8000).default(""),
    imageMood: z.string().trim().max(280).optional(),
    lightingMood: lightingMoodSchema.optional(),
    brandMark: brandMarkSpecSchema.optional(),
  })
  .strict();

export type CreativeTokens = z.infer<typeof creativeTokensSchema>;
export type CreativeDesign = z.infer<typeof creativeDesignSchema>;

export type CompiledCreativeResult = {
  css: string;
  hash: string;
  tokens: CreativeTokens;
  warnings: string[];
  rulesKept: number;
  declarationsKept: number;
  declarationsDropped: number;
};

// ── WCAG 2.1 Contrast Math ──────────────────────────────────────────────────

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function ensureMinContrast(
  fgHex: string,
  bgHex: string,
  minRatio: number,
  lightFallback: string,
  darkFallback: string,
): { hex: string; adjusted: boolean } {
  if (contrastRatio(fgHex, bgHex) >= minRatio) {
    return { hex: fgHex, adjusted: false };
  }
  const lightRatio = contrastRatio(lightFallback, bgHex);
  const darkRatio = contrastRatio(darkFallback, bgHex);
  return {
    hex: lightRatio >= darkRatio ? lightFallback : darkFallback,
    adjusted: true,
  };
}

export function enforceAccessibleTokens(
  raw: CreativeTokens,
  preserveLegacy = false,
): { tokens: CreativeTokens; adjustments: string[] } {
  const adjustments: string[] = [];
  const next = { ...raw };

  const primary = ensureMinContrast(
    next.inkPrimary,
    next.bgCanvas,
    4.5,
    "#f8fafc",
    "#0f1419",
  );
  if (primary.adjusted) {
    next.inkPrimary = primary.hex;
    adjustments.push("inkPrimary adjusted for WCAG AA on bgCanvas");
  }

  const secondary = ensureMinContrast(
    next.inkSecondary,
    next.bgCanvas,
    4.5,
    "#cbd5e1",
    "#3f4854",
  );
  if (secondary.adjusted) {
    next.inkSecondary = secondary.hex;
    adjustments.push("inkSecondary adjusted for WCAG AA on bgCanvas");
  }

  const inverse = ensureMinContrast(
    next.inkOnContrast,
    next.bgContrast,
    4.5,
    "#f8fafc",
    "#0f1419",
  );
  if (inverse.adjusted) {
    next.inkOnContrast = inverse.hex;
    adjustments.push("inkOnContrast adjusted for WCAG AA on bgContrast");
  }

  const accentText = ensureMinContrast(
    next.accentInk,
    next.accent,
    4.5,
    "#ffffff",
    "#0d1117",
  );
  if (accentText.adjusted) {
    next.accentInk = accentText.hex;
    adjustments.push("accentInk adjusted for WCAG AA on accent");
  }

  // The preferred muted swatches can both miss 4.5 on mid-tone backgrounds.
  // One of absolute black or white always reaches AA, even at the crossover.
  if (!preserveLegacy) {
    for (const [fg,bg] of [
      ["inkPrimary","bgCanvas"], ["inkSecondary","bgCanvas"],
      ["inkOnContrast","bgContrast"], ["accentInk","accent"],
    ] as const) next[fg] = readableInk(next[fg], next[bg]);
  }
  return { tokens: next, adjustments };
}

// ── Static Security CSS AST Allowlist ───────────────────────────────────────

const ALLOWED_PROPERTIES = new Set<string>([
  "display",
  "position",
  "inset",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "box-sizing",
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "aspect-ratio",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-inline",
  "margin-block",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-inline",
  "padding-block",
  "overflow",
  "overflow-x",
  "overflow-y",
  "flex",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "flex-direction",
  "flex-wrap",
  "align-items",
  "align-content",
  "align-self",
  "justify-content",
  "justify-items",
  "justify-self",
  "place-items",
  "place-content",
  "order",
  "grid-template-columns",
  "grid-template-rows",
  "grid-column",
  "grid-row",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "gap",
  "row-gap",
  "column-gap",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-transform",
  "text-align",
  "text-decoration",
  "text-underline-offset",
  "text-wrap",
  "white-space",
  "word-break",
  "max-inline-size",
  "color",
  "background",
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-width",
  "border-style",
  "border-radius",
  "outline",
  "outline-offset",
  "box-shadow",
  "opacity",
  "mix-blend-mode",
  "backdrop-filter",
  "filter",
  "clip-path",
  "object-fit",
  "object-position",
  "transform",
  "transform-origin",
  "transition",
  "content",
  "list-style",
  "cursor",
]);

const FORBIDDEN_VALUE_RE =
  /(?:url\s*\(|image-set\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|<|>|\\)/i;

const SAFE_MEDIA_RE =
  /^@media\s*(?:screen\s+and\s+)?\(\s*(?:min|max)-width\s*:\s*\d{2,4}(?:\.\d+)?px\s*\)(?:\s+and\s+\(\s*(?:min|max)-width\s*:\s*\d{2,4}(?:\.\d+)?px\s*\))?$/i;

const SAFE_SELECTOR_PART_RE =
  /^[a-zA-Z0-9_.\-#\s>+~:*(),[\]="'-]+$/;

const FORBIDDEN_SELECTOR_RE =
  /(?:^|[\s>+~,(])(?:html|head|script|style|iframe|object|embed|link|meta)\b/i;

function sanitizeSelectorList(rawSelector: string): string | null {
  const parts = rawSelector
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length || parts.length > 8) return null;

  const scoped: string[] = [];
  for (const part of parts) {
    if (part.length > 140) return null;
    if (!SAFE_SELECTOR_PART_RE.test(part)) return null;
    if (FORBIDDEN_SELECTOR_RE.test(part)) return null;
    if (part === ":root") {
      scoped.push(".creative-site");
    } else if (part === "body" || part.startsWith("body.") || part.startsWith("body ")) {
      const rest = part.slice(4);
      scoped.push(`.creative-site${rest}`);
    } else if (part.startsWith(".creative-site")) {
      scoped.push(part);
    } else {
      scoped.push(`.creative-site ${part}`);
    }
  }
  return scoped.join(", ");
}

function sanitizeDeclaration(propRaw: string, valRaw: string): string | null {
  const prop = propRaw.trim().toLowerCase();
  const val = valRaw.trim().replace(/\s*!important\s*$/i, "");
  if (!prop || !val || val.length > 320) return null;
  if (FORBIDDEN_VALUE_RE.test(val)) return null;

  // Allow safe custom properties (including --cr-* and bespoke token namespaces)
  if (prop.startsWith("--") && /^--[a-z][a-z0-9-]{1,40}$/.test(prop)) {
    return `${prop}: ${val}`;
  }
  if (!ALLOWED_PROPERTIES.has(prop)) return null;

  if (prop === "position") {
    if (!/^(?:static|relative|sticky|absolute)$/.test(val)) return null;
  }
  if (prop === "z-index") {
    const n = Number(val);
    if (!Number.isInteger(n) || n < -1 || n > 20) return null;
  }
  if (prop === "font-family") {
    if (!/^var\(--cr-font-(?:display|body|mono)\)$/.test(val)) return null;
  }
  if (prop === "content") {
    if (!/^"(?:[^"\\]{0,8})"$|^'(?:[^'\\]{0,8})'$|^none$/.test(val)) {
      return null;
    }
  }
  return `${prop}: ${val}`;
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseDeclarationsBlock(
  body: string,
  stats: { kept: number; dropped: number; preserveLegacy: boolean },
): string[] {
  const out: string[] = [];
  for (const chunk of body.split(";")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) {
      stats.dropped++;
      continue;
    }
    const clean = sanitizeDeclaration(
      trimmed.slice(0, colon),
      trimmed.slice(colon + 1),
    );
    // The layout layer owns these variables and all buyer-facing copy.
    // Bespoke CSS cannot override AA pairs, raise the type scale, inject
    // unreferenced claims via generated content or raise rule priority.
    const reserved = !stats.preserveLegacy && clean && (
      /^--(?:s65-|sheet(?:-|:)|tracks:)/.test(clean) ||
      (clean.startsWith("content:") && clean !== "content: none") ||
      /!\s*important/i.test(clean)
    );
    if (clean && !reserved) {
      out.push(clean);
      stats.kept++;
    } else {
      stats.dropped++;
    }
  }
  return out;
}

function parseRuleList(
  input: string,
  allowMedia: boolean,
  stats: { rules: number; kept: number; dropped: number; warnings: string[]; preserveLegacy: boolean },
): string[] {
  const rules: string[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    while (i < len && /\s/.test(input[i])) i++;
    if (i >= len) break;

    const open = input.indexOf("{", i);
    const semi = input.indexOf(";", i);
    if (semi !== -1 && (open === -1 || semi < open)) {
      const stmt = input.slice(i, semi).trim();
      if (stmt) stats.warnings.push(`Blocked statement: ${stmt.slice(0, 40)}`);
      i = semi + 1;
      continue;
    }
    if (open === -1) break;
    const prelude = input.slice(i, open).trim();

    // Find matching closing brace with nesting awareness
    let depth = 1;
    let j = open + 1;
    while (j < len && depth > 0) {
      if (input[j] === "{") depth++;
      else if (input[j] === "}") depth--;
      j++;
    }
    if (depth !== 0) {
      stats.warnings.push("Unclosed CSS block ignored");
      break;
    }
    const inner = input.slice(open + 1, j - 1);
    i = j;

    if (!prelude) continue;

    if (prelude.startsWith("@")) {
      if (allowMedia && SAFE_MEDIA_RE.test(prelude)) {
        const nested = parseRuleList(inner, false, stats);
        if (nested.length) {
          rules.push(`${prelude} {\n${nested.map((r) => "  " + r).join("\n")}\n}`);
        }
      } else {
        stats.warnings.push(`Blocked at-rule: ${prelude.slice(0, 40)}`);
      }
      continue;
    }

    const safeSelector = sanitizeSelectorList(prelude);
    if (!safeSelector) {
      stats.warnings.push(`Blocked unsafe selector: ${prelude.slice(0, 48)}`);
      continue;
    }
    const decls = parseDeclarationsBlock(inner, stats);
    if (decls.length) {
      let hasExplicitColor = false;
      let bgValue: string | null = null;
      for (const d of decls) {
        if (d.startsWith("color:")) hasExplicitColor = true;
        if (d.startsWith("background:") || d.startsWith("background-color:")) {
          bgValue = d.slice(d.indexOf(":") + 1).trim().toLowerCase();
        }
      }
      const isRootScope = safeSelector === ".creative-site";
      const isLightBg =
        !!bgValue &&
        /(?:surface|canvas|paper|white|#fff\b|#ffffff\b|#f[0-9a-f]{5}\b|#e[8-9a-f][0-9a-f]{4}\b)/i.test(
          bgValue,
        );
      const isDarkBg =
        !!bgValue &&
        /(?:navy|contrast|dark|obsidian|carbon|#[0-2][0-9a-f]{5}\b)/i.test(
          bgValue,
        );
      if (!isRootScope && bgValue && !hasExplicitColor) {
        if (isLightBg) {
          decls.push("color: var(--cr-ink)");
          hasExplicitColor = true;
        } else if (isDarkBg) {
          decls.push("color: var(--cr-ink-contrast)");
          hasExplicitColor = true;
        }
      }
      rules.push(`${safeSelector} { ${decls.join("; ")}; }`);
      stats.rules++;
      // Propagate card text contrast to headings/paragraphs with high enough
      // specificity to beat pack alternating-band `main > section h3` rules.
      if (!isRootScope && bgValue && hasExplicitColor) {
        const headingTargets = safeSelector
          .split(",")
          .map((s) => {
            const innerSel = s.trim().replace(/^\.creative-site\s*/, "");
            return `body.composed-site.b2b-site.creative-site main > section ${innerSel} :is(h1, h2, h3, h4, p, dt, dd, li, span)`;
          })
          .join(", ");
        if (isLightBg) {
          rules.push(`${headingTargets} { color: var(--cr-ink); }`);
        } else if (isDarkBg) {
          rules.push(`${headingTargets} { color: var(--cr-ink-contrast); }`);
        } else {
          rules.push(`${headingTargets} { color: inherit; }`);
        }
      }
    }
  }

  return rules;
}

function baseCreativeBridgeCss(tokens: CreativeTokens): string {
  const display = FONT_STACKS[tokens.displayFont];
  const body = FONT_STACKS[tokens.bodyFont];
  const mono = FONT_STACKS[tokens.monoFont];
  const isLightCanvas = relativeLuminance(tokens.bgCanvas) > 0.45;
  const keepUppercaseHeadings = tokens.displayFont === "barlow-condensed";
  const surfaceInk = ensureMinContrast(
    tokens.inkPrimary,
    tokens.bgSurface,
    4.5,
    "#f8fafc",
    "#0f1419",
  ).hex;
  const surfaceMuted = ensureMinContrast(
    tokens.inkSecondary,
    tokens.bgSurface,
    4.5,
    "#cbd5e1",
    "#3f4854",
  ).hex;
  const footerInk = ensureMinContrast(
    tokens.inkOnContrast,
    tokens.bgContrast,
    4.5,
    "#f8fafc",
    "#0f1419",
  ).hex;

  const lines = [
    `body.composed-site.b2b-site.creative-site, body.composed-site.creative-site, .creative-site {`,
    `  --cr-bg: ${tokens.bgCanvas};`,
    `  --cr-surface: ${tokens.bgSurface};`,
    `  --cr-contrast: ${tokens.bgContrast};`,
    `  --cr-ink: ${tokens.inkPrimary};`,
    `  --cr-muted: ${tokens.inkSecondary};`,
    `  --cr-ink-contrast: ${tokens.inkOnContrast};`,
    `  --cr-accent: ${tokens.accent};`,
    `  --cr-accent-ink: ${tokens.accentInk};`,
    `  --cr-hairline: ${tokens.hairline};`,
    `  --cr-font-display: ${display};`,
    `  --cr-font-body: ${body};`,
    `  --cr-font-mono: ${mono};`,
    `  --cr-radius: ${tokens.radiusPx}px;`,
    `  --cr-section-gap: ${tokens.sectionGapPx}px;`,
    `  --paper: ${tokens.bgCanvas};`,
    `  --surface: ${tokens.bgSurface};`,
    `  --surface-2: ${tokens.bgSurface};`,
    `  --ink: ${tokens.inkPrimary};`,
    `  --muted: ${tokens.inkSecondary};`,
    `  --line: ${tokens.hairline};`,
    `  --line-strong: ${tokens.hairline};`,
    `  --accent: ${tokens.accent};`,
    `  --accent-ink: ${tokens.accentInk};`,
    `  --band-dark-bg: ${tokens.bgContrast};`,
    `  --band-dark-ink: ${tokens.inkOnContrast};`,
    `  --card-radius: ${tokens.radiusPx}px;`,
    `  --btn-radius: ${tokens.radiusPx}px;`,
    `  --media-radius: ${tokens.radiusPx}px;`,
    `  --display: ${display};`,
    `  --body: ${body};`,
    `  --mono: ${mono};`,
    /* Bridge pack-precision tokens so bespoke creative palette/fonts take full visual ownership */
    `  --pp-ink: ${tokens.bgContrast};`,
    `  --pp-char: color-mix(in srgb, ${tokens.bgContrast} 90%, #ffffff);`,
    `  --pp-char-2: color-mix(in srgb, ${tokens.bgContrast} 82%, #ffffff);`,
    `  --pp-cream: ${tokens.bgCanvas};`,
    `  --pp-sand: ${tokens.bgSurface};`,
    `  --pp-copper: ${tokens.accent};`,
    `  --pp-copper-hover: color-mix(in srgb, ${tokens.accent} 86%, #ffffff);`,
    `  --pp-copper-deep: ${tokens.accent};`,
    `  --pp-btn-bg: ${tokens.accent};`,
    `  --pp-btn-ink: ${tokens.accentInk};`,
    `  --pp-btn-hover: color-mix(in srgb, ${tokens.accent} 88%, #000000);`,
    `  --pp-muted-l: ${tokens.inkSecondary};`,
    `  --pp-muted-d: color-mix(in srgb, ${tokens.inkOnContrast} 76%, transparent);`,
    `  --pp-line-l: ${tokens.hairline};`,
    `  --pp-line-d: color-mix(in srgb, ${tokens.inkOnContrast} 16%, transparent);`,
    `  --pp-head: ${display};`,
    `  --pp-ui: ${body};`,
    `  --pp-serif: ${body};`,
    /* Bridge pack-flagship, pack-atelier, and pack-monolith tokens */
    `  --fl-white: ${tokens.bgSurface};`,
    `  --fl-paper: ${tokens.bgCanvas};`,
    `  --fl-carbon: ${tokens.bgContrast};`,
    `  --fl-carbon-2: color-mix(in srgb, ${tokens.bgContrast} 90%, #ffffff);`,
    `  --fl-ink: ${tokens.inkPrimary};`,
    `  --fl-ink-2: ${tokens.inkSecondary};`,
    `  --fl-inv: ${tokens.inkOnContrast};`,
    `  --fl-signal: ${tokens.accent};`,
    `  --fl-sans: ${display};`,
    `  --at-paper: ${tokens.bgCanvas};`,
    `  --at-sand: ${tokens.bgSurface};`,
    `  --at-espresso: ${tokens.bgContrast};`,
    `  --at-clay: ${tokens.accent};`,
    `  --at-display: ${display};`,
    `  --at-sans: ${body};`,
    `  --mn-stone: ${tokens.bgCanvas};`,
    `  --mn-ash: ${tokens.bgSurface};`,
    `  --mn-slate: ${tokens.bgContrast};`,
    `  --mn-cobalt: ${tokens.accent};`,
    `  --mn-head: ${display};`,
    `  --mn-body: ${body};`,
    `  --mn-mono: ${mono};`,
    `  background-color: var(--cr-bg);`,
    `  color: var(--cr-ink);`,
    `  font-family: var(--cr-font-body);`,
    `}`,
    `body.composed-site.b2b-site.creative-site :is(h1, h2, h3, h4), .creative-site h1, .creative-site h2, .creative-site h3 { font-family: var(--cr-font-display); hyphens: none; ${keepUppercaseHeadings ? "" : "text-transform: none; letter-spacing: -0.025em; line-height: 1.08;"} }`,
    `body.composed-site.b2b-site.creative-site main > section.hero .hero-copy h1 { font-family: var(--cr-font-display); hyphens: none; max-width: 15ch; ${keepUppercaseHeadings ? "" : "text-transform: none; letter-spacing: -0.028em; line-height: 1.08;"} font-size: clamp(2rem, 3.1vw + 0.45rem, 3.35rem); }`,
    `body.composed-site.b2b-site.creative-site:not(.page-home) main > section.hero .hero-copy h1 { font-size: clamp(1.85rem, 2.6vw + 0.4rem, 2.85rem); max-width: 20ch; }`,
    `body.composed-site.b2b-site.creative-site .site-header .brand { font-family: var(--cr-font-display); text-transform: none; letter-spacing: -0.015em; font-weight: 600; font-size: 16px; white-space: nowrap; }`,
    `body.composed-site.b2b-site.creative-site .site-header .brand img { max-height: 32px; width: auto; max-width: 150px; object-fit: contain; }`,
    `body.composed-site.b2b-site.creative-site .desktop-nav :is(a, summary) { font-family: var(--cr-font-body); font-size: 13px; font-weight: 600; letter-spacing: 0.05em; white-space: nowrap; }`,
    `body.composed-site.b2b-site.creative-site code, .creative-site .spec-code, .creative-site .cr-mono { font-family: var(--cr-font-mono); }`,
    `body.composed-site.b2b-site.creative-site :is(.btn-primary, .cta-primary, .cta, .header-action), body.composed-site.b2b-site.creative-site main > section.hero .hero-actions a.cta, body.composed-site.b2b-site.creative-site main > section.hero .cta { background-color: var(--cr-accent); color: var(--cr-accent-ink); border-color: var(--cr-accent); border-radius: var(--cr-radius); }`,
    `body.composed-site.b2b-site.creative-site .b2b-section { padding-block: clamp(44px, 5vw, var(--cr-section-gap)); }`,
    /* Symmetrical 3-col metrics grid with zero mid-word splitting */
    `body.composed-site.b2b-site.creative-site main > section.block-metrics .metrics-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); }`,
    `body.composed-site.b2b-site.creative-site main > section.block-metrics .metric-card dt { font-family: var(--cr-font-display); text-transform: none; font-size: clamp(1.6rem, 1.9vw + 0.45rem, 2.35rem); line-height: 1.1; overflow-wrap: normal; word-break: normal; }`,
    `@media (max-width: 960px) { body.composed-site.b2b-site.creative-site main > section.block-metrics .metrics-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); } }`,
    `@media (max-width: 600px) { body.composed-site.b2b-site.creative-site main > section.block-metrics .metrics-strip { grid-template-columns: minmax(0, 1fr); } }`,
  ];

  if (isLightCanvas) {
    lines.push(
      `body.composed-site.b2b-site.creative-site .site-header { background: var(--cr-surface); color: var(--cr-ink); border-bottom: 1px solid var(--cr-hairline); }`,
      `body.composed-site.b2b-site.creative-site .site-header .brand, body.composed-site.b2b-site.creative-site .desktop-nav :is(a, summary), body.composed-site.b2b-site.creative-site .mobile-navigation summary { color: var(--cr-ink); }`,
      `body.composed-site.b2b-site.creative-site .buyer-menu, body.composed-site.b2b-site.creative-site .mobile-navigation nav { background: var(--cr-surface); color: var(--cr-ink); border-color: var(--cr-hairline); }`,
      `body.composed-site.b2b-site.creative-site .buyer-menu a { color: var(--cr-ink); }`,
      `body.composed-site.b2b-site.creative-site .buyer-menu a:hover { background: var(--cr-bg); color: var(--cr-accent); }`,
      `body.composed-site.b2b-site.creative-site main > section.hero { background: var(--cr-contrast); color: var(--cr-ink-contrast); }`,
      `body.composed-site.b2b-site.creative-site main > section.hero :is(h1, h2, h3, .hero-lead, p) { color: var(--cr-ink-contrast); }`,
    );
  } else {
    lines.push(
      `body.composed-site.b2b-site.creative-site main > section:not(.hero) { color: ${surfaceInk}; }`,
      `body.composed-site.b2b-site.creative-site main > section:not(.hero) :is(h2, h3, h4, .section-head h2, .section-head a, .product-card, .product-card h3, .product-card a, .text-link) { color: ${surfaceInk}; }`,
      `body.composed-site.b2b-site.creative-site main > section:not(.hero) :is(.section-lead, .product-card p, .product-category) { color: ${surfaceMuted}; }`,
      `body.composed-site.b2b-site.creative-site .product-card { background: var(--cr-surface); border-color: var(--cr-hairline); color: ${surfaceInk}; }`,
    );
  }

  lines.push(
    `body.composed-site.b2b-site.creative-site .quote-add { background: transparent; color: ${surfaceInk}; border: 1px solid var(--cr-hairline); }`,
    `body.composed-site.b2b-site.creative-site .quote-add:hover, body.composed-site.b2b-site.creative-site .quote-add[aria-pressed="true"] { background: var(--cr-accent); color: var(--cr-accent-ink); border-color: var(--cr-accent); }`,
    `body.composed-site.b2b-site.creative-site footer { background: var(--cr-contrast); color: ${footerInk}; --at-paper: ${footerInk}; --pp-cream: ${footerInk}; --mn-stone: ${footerInk}; }`,
    `body.composed-site.b2b-site.creative-site footer :is(a, button, strong, p, h3, .brand-wordmark) { color: ${footerInk}; }`,
    `body.composed-site.b2b-site.creative-site footer .brand-wordmark :is(.wordmark-mark, text, tspan) { fill: currentColor; }`,
  );

  return lines.join("\n");
}

function mobileSafetyTailCss(): string {
  return [
    `@media (max-width: 767px) {`,
    `  body.composed-site.creative-site .compliance-strip,`,
    `  body.composed-site.creative-site .bento-grid,`,
    `  body.composed-site.creative-site .application-scenarios,`,
    `  body.composed-site.creative-site .scenario-grid,`,
    `  body.composed-site.creative-site .swatch-grid,`,
    `  body.composed-site.creative-site .metrics-band,`,
    `  body.composed-site.creative-site .s49c-hero,`,
    `  body.composed-site.creative-site .s49c-cta { grid-template-columns: minmax(0, 1fr); }`,
    `  body.composed-site.creative-site main,`,
    `  body.composed-site.creative-site main > section { max-width: 100%; overflow-x: clip; }`,
    `}`,
  ].join("\n");
}

// Some packs use a canvas token as the ink for their masthead or footer.
// A dark creative canvas would otherwise produce dark ink on dark stone.
// Keep these overrides local to the corresponding brand surfaces.
function brandInkCss(tokens: CreativeTokens) {
  const ink = (preferred: string, background: string) =>
    ensureMinContrast(preferred, background, 4.5, "#ffffff", "#000000").hex;
  const lightCanvas = relativeLuminance(tokens.bgCanvas) > 0.45;
  const precisionInk = ink(tokens.bgCanvas, "#1d1b1a"); // 96% dark over white
  const footerInk = ink(tokens.bgCanvas, tokens.bgContrast);
  return [
    ".creative-site .brand-wordmark tspan { fill: currentColor; text-transform: none; font-size: 20px; }",
    `.creative-site.pack-precision :is(.site-header, footer) { --pp-cream: ${precisionInk}; }`,
    `.creative-site.pack-atelier footer { --at-paper: ${footerInk}; }`,
    `.creative-site.pack-monolith footer { --mn-stone: ${footerInk}; }`,
    `.creative-site.pack-flagship:not(.page-home) .site-header { --fl-ink: ${ink(tokens.inkPrimary, "#f5f5f5")}; }`,
    ...(lightCanvas
      ? [`body.composed-site.b2b-site.creative-site .site-header .brand { color: ${ink(tokens.inkPrimary, tokens.bgSurface)}; }`]
      : [
          `.creative-site.pack-atelier .site-header { --at-espresso: ${ink(tokens.bgContrast, "#ebe8e3")}; }`,
          `.creative-site.pack-monolith .site-header { --mn-slate: ${ink(tokens.bgContrast, "#ebebe9")}; }`,
        ]),
  ];
}

/**
 * Compiles an AI-authored bespoke CreativeDesign spec into a deterministic,
 * WCAG-verified, strictly scoped, XSS-free CSS stylesheet suitable for static
 * Astro builds and strict-CSP preview endpoints.
 */
export function compileCreativeDesign(
  input: unknown,
  preserveLegacy = false,
): CompiledCreativeResult | null {
  const parsed = creativeDesignSchema.safeParse(input);
  if (!parsed.success) return null;

  const { tokens, adjustments } = enforceAccessibleTokens(parsed.data.tokens, preserveLegacy);
  const stats = {
    preserveLegacy,
    rules: 0,
    kept: 0,
    dropped: 0,
    warnings: [...adjustments],
  };

  const cleaned = stripCssComments(parsed.data.bespokeCss ?? "");
  const compiledRules = parseRuleList(cleaned, true, stats);
  const css = [
    preserveLegacy ? `/* GlobalSite Creative Compiler v1 — ${parsed.data.conceptName.replace(/\*\//g, "")} */` : "/* GlobalSite Creative Compiler v1 */",
    baseCreativeBridgeCss(tokens),
    ...compiledRules,
    mobileSafetyTailCss(),
    ...(parsed.data.brandMark ? brandInkCss(tokens) : []),
  ].join("\n");

  const hash = createHash("sha256").update(css).digest("hex").slice(0, 16);

  return {
    css,
    hash,
    tokens,
    warnings: stats.warnings,
    rulesKept: stats.rules,
    declarationsKept: stats.kept,
    declarationsDropped: stats.dropped,
  };
}

function readableInk(preferred: string, background: string) {
  return ensureMinContrast(preferred, background, 4.5, "#ffffff", "#000000")
    .hex;
}

// Only constants, verified hex values and bounded typography reach the sheet.
// Scope the variables per palette and cadence so pages can share site.css.
export function compileEditorialLayout(
  cadence: unknown,
  brandColor: unknown,
  creative: CreativeDesign | null,
) {
  const rhythm =
    cadence === "airy-gallery" || cadence === "dense-engineering"
      ? cadence
      : "balanced-editorial";
  const [home, inner, section, gap, weight, leading, tracking] = {
    "airy-gallery": [3.6, 2.85, 2.6, 8, 500, 1.08, -0.035],
    "balanced-editorial": [3.4, 2.7, 2.25, 6, 600, 1.12, -0.028],
    "dense-engineering": [3, 2.45, 1.875, 4, 700, 1.16, -0.018],
  }[rhythm];
  const spec = creativeTokensSchema.safeParse(creative?.tokens);
  const t = spec.success ? enforceAccessibleTokens(spec.data).tokens : null;
  const brand =
    typeof brandColor === "string" && /^#[0-9a-f]{6}$/i.test(brandColor)
      ? brandColor
      : "#49694c";
  const canvas = t?.bgCanvas ?? "#ffffff";
  const ink = t?.inkPrimary ?? "#18242c";
  const surface = t?.bgSurface ?? "#f3f5f6";
  const contrast = t?.bgContrast ?? "#19292f";
  const vars = {
    brand,
    "s65-canvas": canvas,
    "s65-ink": ink,
    "s65-muted": t?.inkSecondary ?? "#46555f",
    "s65-surface": surface,
    "s65-on-surface": readableInk(ink, surface),
    "s65-contrast": contrast,
    "s65-on-contrast": t?.inkOnContrast ?? "#f7fafb",
    "s65-accent": t?.accent ?? brand,
    "s65-on-accent": t?.accentInk ?? readableInk("#ffffff", brand),
    "s65-title-home": "clamp(2rem, 1.35rem + 2.8vw, " + home + "rem)",
    "s65-title-inner": "clamp(1.8rem, 1.2rem + 2.2vw, " + inner + "rem)",
    "s65-heading": "clamp(1.55rem, 1.1rem + 1.7vw, " + section + "rem)",
    "s65-gap": "clamp(2rem, " + gap + "vw, " + gap + "rem)",
    "s65-weight": weight,
    "s65-leading": leading,
    "s65-tracking": tracking + "em",
  };
  const declarations = Object.entries(vars)
    .map(([key, value]) => "--" + key + ":" + value + ";")
    .join("");
  const scope =
    "s65-" +
    createHash("sha256").update(declarations).digest("hex").slice(0, 16);
  return { scope, rhythm, css: "body.s65." + scope + "{" + declarations + "}" };
}

// ── S66-A: Bespoke CSS AST Compiler & Self-Hosted OFL Font Registry ─────────

export type LocalFontFace = {
  family: string;
  weight: number;
  style: "normal" | "italic";
  file: string;
};

const KNOWN_FONT_FILE_MAP: Array<{
  prefix: string;
  family: string;
  fallback: string;
}> = [
  { prefix: "inter-", family: "Inter", fallback: "system-ui, -apple-system, sans-serif" },
  { prefix: "plus-jakarta-sans-", family: "Plus Jakarta Sans", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "space-grotesk-", family: "Space Grotesk", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "barlow-condensed-", family: "Barlow Condensed", fallback: '"Barlow", system-ui, sans-serif' },
  { prefix: "barlow-", family: "Barlow", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "oswald-", family: "Oswald", fallback: '"Barlow Condensed", system-ui, sans-serif' },
  { prefix: "syne-", family: "Syne", fallback: '"Space Grotesk", system-ui, sans-serif' },
  { prefix: "archivo-", family: "Archivo", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "outfit-", family: "Outfit", fallback: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { prefix: "dm-sans-", family: "DM Sans", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "manrope-", family: "Manrope", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "playfair-display-", family: "Playfair Display", fallback: 'Georgia, serif' },
  { prefix: "instrument-serif-", family: "Instrument Serif", fallback: 'Georgia, serif' },
  { prefix: "instrument-sans-", family: "Instrument Sans", fallback: '"Inter", system-ui, sans-serif' },
  { prefix: "cormorant-garamond-", family: "Cormorant Garamond", fallback: '"Source Serif 4", Georgia, serif' },
  { prefix: "source-serif-4-", family: "Source Serif 4", fallback: "Georgia, serif" },
  { prefix: "jetbrains-mono-", family: "JetBrains Mono", fallback: "ui-monospace, SFMono-Regular, monospace" },
];

const EXTRA_OFL_FALLBACKS: Record<string, string> = {
  serif: "Georgia, serif",
  mono: "ui-monospace, SFMono-Regular, monospace",
  sans: '"Inter", system-ui, -apple-system, sans-serif',
};

function titleCaseFontName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Discovers self-hosted SIL OFL / Apache-2.0 `.woff2` fonts in `server/builder/fonts/`
 * so bespoke sites can automatically use all locally shipped typefaces with zero external CDN.
 */
export function discoverLocalFontStacks(
  fontsDir: string = path.resolve(__dirname, "../../builder/fonts"),
): {
  stacks: Record<string, string>;
  faces: LocalFontFace[];
  families: Set<string>;
} {
  const stacks: Record<string, string> = {};
  const faces: LocalFontFace[] = [];
  const families = new Set<string>([
    "system-ui",
    "-apple-system",
    "sans-serif",
    "serif",
    "monospace",
    "ui-monospace",
    "georgia",
  ]);
  if (!existsSync(fontsDir)) return { stacks, faces, families };
  for (const file of readdirSync(fontsDir).sort()) {
    if (!file.endsWith(".woff2")) continue;
    const match = file.match(/^([a-z0-9-]+?)-(\d{3})(-italic)?\.woff2$/i);
    if (!match) continue;
    const [, rawBase, weightStr, italicFlag] = match;
    const weight = Number(weightStr);
    const style: "normal" | "italic" = italicFlag ? "italic" : "normal";
    const known = KNOWN_FONT_FILE_MAP.find((k) => file.toLowerCase().startsWith(k.prefix));
    const family = known ? known.family : titleCaseFontName(rawBase);
    const key = rawBase.toLowerCase();
    const fallback = known
      ? known.fallback
      : /serif|garamond|playfair|fraunces|bodoni|newsreader|instrument-serif/i.test(rawBase)
        ? EXTRA_OFL_FALLBACKS.serif
        : /mono|code/i.test(rawBase)
          ? EXTRA_OFL_FALLBACKS.mono
          : EXTRA_OFL_FALLBACKS.sans;
    stacks[key] = `"${family}", ${fallback}`;
    families.add(family.toLowerCase());
    faces.push({ family, weight, style, file });
  }
  return { stacks, faces, families };
}

export function compileLocalFontFacesCss(
  fontsDir: string = path.resolve(__dirname, "../../builder/fonts"),
  basePath = "/assets/fonts",
): string {
  const { faces } = discoverLocalFontStacks(fontsDir);
  return faces
    .map(
      (f) =>
        `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};font-display:swap;src:url("${basePath}/${f.file}") format("woff2");}`,
    )
    .join("\n");
}

const BESPOKE_ALLOWED_PROPERTIES = new Set<string>([
  ...ALLOWED_PROPERTIES,
  "font",
  "-webkit-backdrop-filter",
  "background-repeat",
  "background-blend-mode",
  "list-style-type",
  "list-style-position",
  "columns",
  "column-count",
  "column-rule",
  "break-inside",
  "text-decoration-color",
  "text-decoration-thickness",
  "font-feature-settings",
  "accent-color",
  "appearance",
  "-webkit-appearance",
  "scroll-snap-type",
  "scroll-snap-align",
  "scrollbar-width",
  "grid-template-areas",
  "grid-area",
  "place-self",
  "inset-block",
  "inset-block-start",
  "inset-block-end",
  "inset-inline",
  "inset-inline-start",
  "inset-inline-end",
  "padding-block-start",
  "padding-block-end",
  "padding-inline-start",
  "padding-inline-end",
  "margin-block-start",
  "margin-block-end",
  "margin-inline-start",
  "margin-inline-end",
  "border-block",
  "border-block-start",
  "border-block-end",
  "border-inline",
  "border-inline-start",
  "border-inline-end",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "text-wrap",
  "border-collapse",
  "border-spacing",
  "table-layout",
  "vertical-align",
  "container-type",
  "container-name",
  "scroll-margin-top",
  "scroll-behavior",
  "overscroll-behavior",
  "overscroll-behavior-inline",
  "font-variant-numeric",
  "overflow-wrap",
  "hyphens",
  "text-overflow",
  "pointer-events",
  "user-select",
  "touch-action",
  "visibility",
  "isolation",
  "will-change",
  "mix-blend-mode",
  "perspective",
  "perspective-origin",
  "transform-style",
  "backface-visibility",
  "mask-image",
  "-webkit-mask-image",
  "background-clip",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "animation",
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-fill-mode",
  "animation-iteration-count",
  "animation-play-state",
]);

const BESPOKE_KEYFRAME_PROPERTIES = new Set<string>([
  "opacity",
  "transform",
  "clip-path",
  "filter",
  "background-position",
  "background-size",
  "letter-spacing",
  "box-shadow",
  "stroke-dashoffset",
]);

const BESPOKE_KEYFRAMES_RULE_RE = /^@keyframes\s+([a-z][a-z0-9_-]{0,40})$/i;
const BESPOKE_KEYFRAME_STOP_RE = /^(?:from|to|100(?:\.0+)?%|\d{1,2}(?:\.\d{1,2})?%)$/i;
const BESPOKE_SAFE_ANIMATION_NAME_RE = /^(?:none|[a-z][a-z0-9_-]{0,40})$/i;
const BESPOKE_SAFE_ANIMATION_VAL_RE =
  /^[a-z0-9_.,%\s()+-]{1,180}$/i;

const BESPOKE_AT_RULE_RE =
  /^@(?:media|container)(?:\s+[a-z0-9_-]+)?\s*(?:screen\s+and\s+)?\(\s*(?:(?:min|max)-(?:width|inline-size)\s*:\s*\d{2,4}(?:\.\d+)?(?:px|rem)|prefers-reduced-motion\s*:\s*(?:reduce|no-preference))\s*\)(?:\s+and\s+\(\s*(?:(?:min|max)-(?:width|inline-size)\s*:\s*\d{2,4}(?:\.\d+)?(?:px|rem)|prefers-reduced-motion\s*:\s*(?:reduce|no-preference))\s*\))?$/i;

function sanitizeBespokeSelectorList(
  rawSelector: string,
  scopeClass: string,
): string | null {
  const parts = rawSelector
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length || parts.length > 12) return null;

  const scoped: string[] = [];
  for (const part of parts) {
    if (part.length > 180) return null;
    if (!SAFE_SELECTOR_PART_RE.test(part)) return null;
    if (FORBIDDEN_SELECTOR_RE.test(part)) return null;
    if (part === ":root") {
      scoped.push(scopeClass);
    } else if (
      part === "body" ||
      part.startsWith("body.") ||
      part.startsWith("body ") ||
      part.startsWith("body:")
    ) {
      scoped.push(`${scopeClass}${part.slice(4)}`);
    } else if (part.startsWith(scopeClass)) {
      scoped.push(part);
    } else {
      scoped.push(`${scopeClass} ${part}`);
    }
  }
  return scoped.join(", ");
}

const BESPOKE_FONT_SHORTHAND_RE =
  /^(?:(?:italic|oblique|normal|small-caps|bold|bolder|lighter|[1-9]00)\s+){0,3}(?:clamp\([0-9a-zA-Z%.,\s+-]+\)|\d*\.?\d+(?:px|rem|em|vw|vh|%|pt))(?:\/(?:\d*\.?\d+(?:px|rem|em|%)?|normal))?\s+(.+)$/i;

function sanitizeBespokeFontFamily(
  val: string,
  allowedFamilies: ReadonlySet<string>,
): boolean {
  if (/^var\(--[a-z][a-z0-9-]{0,44}(?:,\s*[^()]+)?\)$/.test(val)) return true;
  const parts = val
    .split(",")
    .map((p) => p.trim().replace(/^['"]|['"]$/g, "").toLowerCase())
    .filter(Boolean);
  if (!parts.length || parts.length > 6) return false;
  return parts.every((p) => allowedFamilies.has(p));
}

function sanitizeBespokeDeclaration(
  propRaw: string,
  valRaw: string,
  selector: string,
  allowedFamilies: ReadonlySet<string>,
): string | null {
  const prop = propRaw.trim().toLowerCase();
  const val = valRaw.trim().replace(/\s*!important\s*$/i, "");
  if (!prop || !val || val.length > 480) return null;
  if (FORBIDDEN_VALUE_RE.test(val)) return null;

  if (prop.startsWith("--") && /^--[a-z][a-z0-9-]{0,44}$/.test(prop)) {
    if (/^--(?:s65-|sheet(?:-|:)|tracks:)/.test(prop)) return null;
    return `${prop}: ${val}`;
  }
  if (!BESPOKE_ALLOWED_PROPERTIES.has(prop)) return null;

  if (prop === "position") {
    const allowsFixed =
      /(?:header|nav|dialog|drawer|lightbox|modal|overlay|progress)/i.test(
        selector,
      );
    const ok = allowsFixed
      ? /^(?:static|relative|sticky|absolute|fixed)$/.test(val)
      : /^(?:static|relative|sticky|absolute)$/.test(val);
    if (!ok) return null;
  }
  if (prop === "mix-blend-mode") {
    if (
      !/^(?:normal|multiply|screen|overlay|darken|lighten|soft-light|hard-light|difference|luminosity)$/.test(
        val.toLowerCase(),
      )
    ) {
      return null;
    }
  }
  if (prop === "transform-style") {
    if (!/^(?:flat|preserve-3d)$/.test(val.toLowerCase())) return null;
  }
  if (prop === "backface-visibility") {
    if (!/^(?:visible|hidden)$/.test(val.toLowerCase())) return null;
  }
  if (prop === "touch-action") {
    if (
      !/^(?:auto|none|pan-x|pan-y|pan-left|pan-right|pan-up|pan-down|manipulation)$/.test(
        val.toLowerCase(),
      )
    ) {
      return null;
    }
  }
  if (prop === "mask-image" || prop === "-webkit-mask-image") {
    if (
      val.toLowerCase() !== "none" &&
      !/^(?:linear|radial|conic)-gradient\([0-9a-zA-Z%#.,\s()+-]+\)$/i.test(val)
    ) {
      return null;
    }
  }
  if (prop === "animation-play-state") {
    if (!/^(?:running|paused)$/.test(val.toLowerCase())) return null;
  }
  if (prop === "z-index") {
    const n = Number(val);
    if (!Number.isInteger(n) || n < -1 || n > 60) return null;
  }
  if (prop === "font-family") {
    if (!sanitizeBespokeFontFamily(val, allowedFamilies)) return null;
  }
  if (prop === "font") {
    const m = val.match(BESPOKE_FONT_SHORTHAND_RE);
    if (!m || !sanitizeBespokeFontFamily(m[1].trim(), allowedFamilies)) {
      return null;
    }
  }
  if (prop === "hyphens") {
    if (val.toLowerCase() !== "none") return null;
  }
  if (prop === "content") {
    if (
      !/^(?:""|''|none|"[-+×•·—–/|→↗↘▾▸✓\s]{0,6}"|'[-+×•·—–/|→↗↘▾▸✓\s]{0,6}')$/.test(
        val,
      )
    ) {
      return null;
    }
  }
  if (prop === "clip-path") {
    if (
      !/^(?:none|(?:inset|polygon|circle|ellipse)\([0-9a-zA-Z%,.\s()*/+-]+\))$/.test(
        val,
      )
    ) {
      return null;
    }
  }
  if (prop === "animation-name") {
    if (!BESPOKE_SAFE_ANIMATION_NAME_RE.test(val)) return null;
  }
  if (
    prop === "animation" ||
    prop === "animation-duration" ||
    prop === "animation-timing-function" ||
    prop === "animation-delay" ||
    prop === "animation-fill-mode" ||
    prop === "animation-iteration-count"
  ) {
    if (!BESPOKE_SAFE_ANIMATION_VAL_RE.test(val)) return null;
  }
  return `${prop}: ${val}`;
}

export type CompiledBespokeCssResult = {
  css: string;
  hash: string;
  warnings: string[];
  rulesKept: number;
  declarationsKept: number;
  declarationsDropped: number;
};

/**
 * S66-A: Compiles AI-authored bespoke brand/page CSS through a strict CSS AST
 * allowlist, scoping every selector under `.bespoke-site`, rejecting `url()`,
 * `@import`, `expression()`, inline-script vectors, and non-local fonts.
 */
export function compileBespokeCss(
  rawCss: string,
  options: { scopeClass?: string; fontsDir?: string } = {},
): CompiledBespokeCssResult {
  const scopeClass = options.scopeClass ?? ".bespoke-site";
  const { families } = discoverLocalFontStacks(options.fontsDir);
  const stats = {
    rules: 0,
    kept: 0,
    dropped: 0,
    keyframes: 0,
    warnings: [] as string[],
  };
  const cleaned = stripCssComments(String(rawCss ?? ""));

  const parseKeyframesBody = (input: string): string[] => {
    const frames: string[] = [];
    let i = 0;
    const len = input.length;
    while (i < len) {
      while (i < len && /\s/.test(input[i])) i++;
      if (i >= len) break;
      const open = input.indexOf("{", i);
      if (open === -1) break;
      const stopRaw = input.slice(i, open).trim();
      const close = input.indexOf("}", open + 1);
      if (close === -1) {
        stats.warnings.push("Unclosed @keyframes stop ignored");
        break;
      }
      const body = input.slice(open + 1, close);
      i = close + 1;
      const stops = stopRaw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (
        !stops.length ||
        stops.length > 8 ||
        !stops.every((s) => BESPOKE_KEYFRAME_STOP_RE.test(s))
      ) {
        stats.warnings.push(`Blocked unsafe keyframe stop: ${stopRaw.slice(0, 32)}`);
        continue;
      }
      const decls: string[] = [];
      for (const chunk of body.split(";")) {
        const trimmed = chunk.trim();
        if (!trimmed) continue;
        const colon = trimmed.indexOf(":");
        if (colon <= 0) {
          stats.dropped++;
          continue;
        }
        const propName = trimmed.slice(0, colon).trim().toLowerCase();
        if (!BESPOKE_KEYFRAME_PROPERTIES.has(propName)) {
          stats.dropped++;
          stats.warnings.push(`Dropped keyframe declaration: ${trimmed.slice(0, 48)}`);
          continue;
        }
        const decl = sanitizeBespokeDeclaration(
          propName,
          trimmed.slice(colon + 1),
          "@keyframes",
          families,
        );
        if (decl) {
          decls.push(decl);
          stats.kept++;
        } else {
          stats.dropped++;
          stats.warnings.push(`Dropped keyframe declaration: ${trimmed.slice(0, 48)}`);
        }
      }
      if (decls.length) {
        frames.push(`${stops.join(", ")} { ${decls.join("; ")}; }`);
      }
    }
    return frames;
  };

  const parseRules = (input: string, allowAtRule: boolean): string[] => {
    const out: string[] = [];
    let i = 0;
    const len = input.length;
    while (i < len) {
      while (i < len && /\s/.test(input[i])) i++;
      if (i >= len) break;
      const open = input.indexOf("{", i);
      const semi = input.indexOf(";", i);
      if (semi !== -1 && (open === -1 || semi < open)) {
        const stmt = input.slice(i, semi).trim();
        if (stmt) stats.warnings.push(`Blocked statement: ${stmt.slice(0, 48)}`);
        i = semi + 1;
        continue;
      }
      if (open === -1) break;
      const prelude = input.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < len && depth > 0) {
        if (input[j] === "{") depth++;
        else if (input[j] === "}") depth--;
        j++;
      }
      if (depth !== 0) {
        stats.warnings.push("Unclosed CSS block ignored");
        break;
      }
      const inner = input.slice(open + 1, j - 1);
      i = j;
      if (!prelude) continue;

      if (prelude.startsWith("@")) {
        const kfMatch = allowAtRule ? prelude.match(BESPOKE_KEYFRAMES_RULE_RE) : null;
        if (kfMatch && stats.keyframes < 18) {
          const frames = parseKeyframesBody(inner);
          if (frames.length) {
            stats.keyframes++;
            stats.rules++;
            out.push(`@keyframes ${kfMatch[1]} {\n${frames.map((f) => "  " + f).join("\n")}\n}`);
          }
        } else if (allowAtRule && BESPOKE_AT_RULE_RE.test(prelude)) {
          const nested = parseRules(inner, false);
          if (nested.length) {
            out.push(`${prelude} {\n${nested.map((r) => "  " + r).join("\n")}\n}`);
          }
        } else {
          stats.warnings.push(`Blocked at-rule: ${prelude.slice(0, 48)}`);
        }
        continue;
      }

      const safeSelector = sanitizeBespokeSelectorList(prelude, scopeClass);
      if (!safeSelector) {
        stats.warnings.push(`Blocked unsafe selector: ${prelude.slice(0, 48)}`);
        continue;
      }
      const decls: string[] = [];
      for (const chunk of inner.split(";")) {
        const trimmed = chunk.trim();
        if (!trimmed) continue;
        const colon = trimmed.indexOf(":");
        if (colon <= 0) {
          stats.dropped++;
          continue;
        }
        const decl = sanitizeBespokeDeclaration(
          trimmed.slice(0, colon),
          trimmed.slice(colon + 1),
          safeSelector,
          families,
        );
        if (decl) {
          decls.push(decl);
          stats.kept++;
        } else {
          stats.dropped++;
          stats.warnings.push(`Dropped declaration: ${trimmed.slice(0, 48)}`);
        }
      }
      if (decls.length) {
        stats.rules++;
        out.push(`${safeSelector} { ${decls.join("; ")}; }`);
      }
    }
    return out;
  };

  const compiled = parseRules(cleaned, true);
  const css = compiled.join("\n");
  const hash = createHash("sha256").update(css).digest("hex").slice(0, 16);
  return {
    css,
    hash,
    warnings: stats.warnings,
    rulesKept: stats.rules,
    declarationsKept: stats.kept,
    declarationsDropped: stats.dropped,
  };
}
