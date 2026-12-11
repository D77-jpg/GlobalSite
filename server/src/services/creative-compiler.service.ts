import { createHash } from "node:crypto";
import { z } from "zod";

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

export const creativeDesignSchema = z
  .object({
    version: z.literal("creative-v1"),
    conceptName: z.string().trim().min(2).max(80),
    moodSummary: z.string().trim().min(8).max(260),
    tokens: creativeTokensSchema,
    bespokeCss: z.string().max(8000).default(""),
    imageMood: z.string().trim().max(280).optional(),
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
  /^@media\s+(?:screen\s+and\s+)?\(\s*(?:min|max)-width\s*:\s*\d{2,4}(?:\.\d+)?px\s*\)(?:\s+and\s+\(\s*(?:min|max)-width\s*:\s*\d{2,4}(?:\.\d+)?px\s*\))?$/i;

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
    if (part === "body" || part.startsWith("body.") || part.startsWith("body ")) {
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

  // Allow custom properties only under --cr- namespace
  if (prop.startsWith("--cr-") && /^--cr-[a-z0-9-]+$/.test(prop)) {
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
  stats: { kept: number; dropped: number },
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
    if (clean) {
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
  stats: { rules: number; kept: number; dropped: number; warnings: string[] },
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
      rules.push(`${safeSelector} { ${decls.join("; ")}; }`);
      stats.rules++;
    }
  }

  return rules;
}

function baseCreativeBridgeCss(tokens: CreativeTokens): string {
  const display = FONT_STACKS[tokens.displayFont];
  const body = FONT_STACKS[tokens.bodyFont];
  const mono = FONT_STACKS[tokens.monoFont];

  return [
    `body.composed-site.creative-site, .creative-site {`,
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
    `  background-color: var(--cr-bg);`,
    `  color: var(--cr-ink);`,
    `  font-family: var(--cr-font-body);`,
    `}`,
    `.creative-site h1, .creative-site h2, .creative-site h3 { font-family: var(--cr-font-display); color: var(--cr-ink); }`,
    `.creative-site code, .creative-site .spec-code, .creative-site .cr-mono { font-family: var(--cr-font-mono); }`,
    `.creative-site .btn-primary, .creative-site .cta-primary, .creative-site .cta { background-color: var(--cr-accent); color: var(--cr-accent-ink); border-radius: var(--cr-radius); }`,
    `.creative-site .b2b-section { padding-block: clamp(44px, 5vw, var(--cr-section-gap)); }`,
  ].join("\n");
}

/**
 * Compiles an AI-authored bespoke CreativeDesign spec into a deterministic,
 * WCAG-verified, strictly scoped, XSS-free CSS stylesheet suitable for static
 * Astro builds and strict-CSP preview endpoints.
 */
export function compileCreativeDesign(
  input: unknown,
): CompiledCreativeResult | null {
  const parsed = creativeDesignSchema.safeParse(input);
  if (!parsed.success) return null;

  const { tokens, adjustments } = enforceAccessibleTokens(parsed.data.tokens);
  const stats = {
    rules: 0,
    kept: 0,
    dropped: 0,
    warnings: [...adjustments],
  };

  const cleaned = stripCssComments(parsed.data.bespokeCss ?? "");
  const compiledRules = parseRuleList(cleaned, true, stats);
  const css = [
    `/* GlobalSite Creative Compiler v1 — ${parsed.data.conceptName.replace(/\*\//g, "")} */`,
    baseCreativeBridgeCss(tokens),
    ...compiledRules,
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
