// S35 B2 / S39c: deterministic brand wordmark. It is the guaranteed fallback logo:
// generated from the exact site name (never AI-written lettering), so spelling
// is always correct. Uses pure Swiss geometric marks (never squashed letters inside
// a small box) and natural untampered typography (no textLength glyph stretching).

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const clean = (name: string) =>
  [...String(name ?? "")]
    .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60) || "Brand";

/** Approximate advance width of the name at font-size 20 (with clean breathing room). */
export function wordmarkTextWidth(name: string) {
  let w = 0;
  for (const ch of clean(name))
    w += /[\u2E80-\u9FFF\uAC00-\uD7AF\u3040-\u30FF]/.test(ch)
      ? 22
      : /[\u0600-\u06FF\u0750-\u077F]/.test(ch)
        ? 14
        : /[\u0400-\u04FF]/.test(ch)
          ? 14
          : /[MWmw@]/.test(ch)
            ? 18
            : /[ilIj.,'!|:;]/.test(ch)
              ? 7
              : ch === " "
                ? 8
                : 13.5;
  return Math.max(32, Math.round(w * 1.12));
}

export type BrandMarkStyle =
  | "precision"
  | "engineering"
  | "monolith"
  | "atelier"
  | "default";

/** Pure geometric vector emblems (zero crammed text inside a 28px box). */
function geometricMark(style: BrandMarkStyle = "default"): string {
  if (style === "precision") {
    // Swiss 2-stroke precision aperture chevron + crimson/accent signal dot
    return (
      '<path class="wordmark-stroke" d="M6 10V30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>' +
      '<path class="wordmark-stroke" d="M22 10L11 20L22 30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>' +
      '<circle class="wordmark-accent" cx="23.5" cy="10.5" r="2.4"/>'
    );
  }
  if (style === "engineering") {
    // Clean precision twin-beam architectural frame
    return (
      '<rect class="wordmark-stroke" x="4" y="9" width="22" height="22" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<path class="wordmark-stroke" d="M10 25L15 14L20 25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/>' +
      '<circle class="wordmark-accent" cx="22.5" cy="12.5" r="2"/>'
    );
  }
  if (style === "monolith") {
    // Architectural structural columns
    return (
      '<path class="wordmark-mark" d="M5 10h4.5v20H5zm7.5 6H17v14h-4.5zm7.5-6h4.5v20H20z"/>'
    );
  }
  if (style === "atelier") {
    // Refined studio circle + editorial horizon arc
    return (
      '<circle class="wordmark-stroke" cx="15" cy="20" r="11" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
      '<path class="wordmark-stroke" d="M8 22.5C11.5 17 18.5 17 22 22.5" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    );
  }
  return (
    '<path class="wordmark-stroke" d="M6 28L15 10L24 28" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="square"/>' +
    '<circle class="wordmark-accent" cx="15" cy="25" r="2.2"/>'
  );
}

/** Inline SVG wordmark for the page header/footer (styled by site CSS, zero glyph stretching). */
export function wordmarkSvg(
  name: string,
  options: { decorative?: boolean; style?: BrandMarkStyle } = {},
) {
  const label = clean(name);
  const text = wordmarkTextWidth(label);
  const width = 38 + text;
  return (
    '<svg class="brand-wordmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    ' 40" width="' +
    width +
    '" height="40"' +
    (options.decorative
      ? ' aria-hidden="true" focusable="false"'
      : ' role="img" aria-label="' + esc(label) + '"') +
    ">" +
    geometricMark(options.style ?? "default") +
    '<text x="36" y="26.5">' +
    esc(label) +
    "</text></svg>"
  );
}

const safeColor = (c: string | undefined, fallback: string) =>
  c && /^#[0-9a-f]{6}$/i.test(c) ? c : fallback;

/** Standalone SVG wordmark (download / logo picker preview). */
export function standaloneWordmarkSvg(
  name: string,
  colors: { mark?: string; text?: string } = {},
) {
  const label = clean(name);
  const text = wordmarkTextWidth(label);
  const width = 38 + text;
  const mark = safeColor(colors.mark, "#111214");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    ' 40" width="' +
    width * 4 +
    '" height="160" role="img" aria-label="' +
    esc(label) +
    '"><path d="M6 10V30M22 10L11 20L22 30" fill="none" stroke="' +
    mark +
    '" stroke-width="2.2" stroke-linecap="square"/><circle cx="23.5" cy="10.5" r="2.4" fill="#c83226"/><text x="36" y="26.5" font-family="\'Plus Jakarta Sans\',\'Noto Sans SC\',\'PingFang SC\',\'Hiragino Sans\',\'Noto Sans Arabic\',Arial,sans-serif" font-weight="600" font-size="20" letter-spacing="0.08em" fill="' +
    safeColor(colors.text, "#111214") +
    '">' +
    esc(label) +
    "</text></svg>"
  );
}

/** Square favicon: pure Swiss geometric mark only (legible at 16px). */
export function faviconSvg(color?: string) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="' +
    safeColor(color, "#101113") +
    '"/><path d="M9 8V24M22 8L13 16L22 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="square"/><circle cx="23" cy="9" r="2.4" fill="#c83226"/></svg>'
  );
}

// Shared by the bounded S65-B mark compiler. Keep legacy escaping and sizing identical.
export { clean as cleanBrandName, esc as escapeBrandText };
