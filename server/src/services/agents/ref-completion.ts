import { evidenceText } from "../localized-copy";
// S36 review fix: deterministic citation completion for generated drafts.
//
// When a draft already quotes the full value of a citable fact (confirmed, or
// an ai-suggested demo candidate while the site is in demo mode) but the block
// does not cite it, the fact gate reports the figure as unsourced and models
// tend to delete the number ("lead time days"). This step only ADDS the
// matching {factId, revision} refs; it never changes wording, never cites a
// fact of another product (FACT_SUBJECT_MISMATCH rule) and never exceeds the
// 50-ref schema limit. Figures must appear with the fact's unit, or in a
// sentence whose group keyword (MOQ, lead time, samples ...) matches the fact.
import type { PageInput } from "../../validators/sites.validator";
import {
  NUMBER_UNIT,
  identifierKeys,
  isDemoFact,
  localClause,
  matchesGroup,
  numberGroup,
  validatePage,
} from "../page-validation.service";

type Context = Parameters<typeof validatePage>[2];
type Fact = Parameters<typeof validatePage>[1][number];
type Ref = { factId: string; revision: number };
export type FactLike = {
  _id?: unknown;
  id?: unknown;
  status?: string;
  type?: string;
  value?: unknown;
  unit?: unknown;
  revision?: number;
  subjectType?: string;
  subjectId?: unknown;
  source?: { kind?: string } | null;
};
export type ProductName = { id: string; name: string };

export const REFS_MAX = 50;
const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const literal = (value: string) =>
  new RegExp(
    "(?<![\\p{L}\\p{N}_])(?<!\\d[.,])" +
      escapeRe(norm(value)) +
      "(?![\\p{L}\\p{N}_]|[.,]\\d)",
    "u",
  );
const FIGURE = new RegExp(
  "(\\d+(?:[.,]\\d+)*)\\s*-?\\s*(" + NUMBER_UNIT + ")?(?![\\p{L}])",
  "giu",
);
const singleQuantity = new RegExp(
  "^\\d+(?:[.,]\\d+)*(?:\\s*-?\\s*(?:" + NUMBER_UNIT + "))?$",
  "i",
);
function sentenceAt(text: string, index: number) {
  const start = Math.max(0, text.lastIndexOf(".", index) + 1);
  const end = text.indexOf(".", index);
  return text.slice(start, end < 0 ? undefined : end);
}
const unitKey = (u: string) => u.toLowerCase().replace(/s$/, "");

export function factId(f: FactLike) {
  return String(f._id ?? f.id ?? "");
}
/** Same citability rule as validatePage (confirmed, or demo candidates in demo mode). */
export function citableFact(f: FactLike, context: Context) {
  return (
    !!factId(f) &&
    typeof f.revision === "number" &&
    (f.status === "confirmed" || (!!context.allowDemoFacts && isDemoFact(f)))
  );
}
/** Same subject rule as validatePage's FACT_SUBJECT_MISMATCH. */
export function subjectAllowed(f: FactLike, context: Context) {
  return !(
    f.subjectType === "product" &&
    (!context.productIds.includes(String(f.subjectId)) ||
      (!!context.productId && String(f.subjectId) !== context.productId))
  );
}

/**
 * Index in `text` (already normalized with norm) where the fact value is
 * quoted, or -1. Non-numeric values need the full literal value. Numeric
 * values match the full literal, a figure written with the fact's unit
 * ("25 days", "25-day"), or the bare figure in a sentence whose group keyword
 * matches the fact type ("MOQ is 5").
 */
function quoteIndex(t: string, f: FactLike, blockKey: string | null, language?: string) {
  const value = String(f.value ?? "").trim();
  if (!value) return -1;
  const unit = String(f.unit ?? "").trim();
  const full = evidenceText(
    unit && !norm(value).includes(norm(unit)) ? value + " " + unit : value,
    language,
  ).trim();
  // A full value with words or a unit ("25 days", "Titanium alloy") counts
  // wherever it is quoted; a bare figure ("5") needs its group keyword below.
  const whole = literal(full).exec(t);
  if (whole && (!/\d/.test(full) || /[\p{L}%]/u.test(full))) return whole.index;
  // S48: multi-part technical specs separated by /, ; or , (e.g.
  // "PN63 / Class 600, DN15–DN100" or "CF8M / 316L, ISO 5211") may be cited
  // when text quotes a specific alphanumeric segment verbatim ("PN63",
  // "Class 600", "316L"). Pure numeric segments stay gated below.
  const segments = full
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && /\d/.test(s) && /[\p{L}%]/u.test(s));
  if (segments.length > 1) {
    for (const seg of segments) {
      const m = literal(seg).exec(t);
      if (m) return m.index;
    }
  }
  if (!/\d/.test(value)) {
    const bare = literal(value).exec(t);
    return bare ? bare.index : -1;
  }
  if (!singleQuantity.test(norm(full))) return -1;
  const wanted = [...norm(full).matchAll(FIGURE)].map((m) => ({
    figure: m[1].replace(/,/g, ""),
    unit: m[2] ? unitKey(m[2]) : "",
  }));
  if (!wanted.length) return -1;
  for (const m of t.matchAll(FIGURE)) {
    const before = t[m.index - 1] ?? "";
    if (/[\p{L}\p{N}.,]/u.test(before) && !/[-\s]/.test(before)) continue;
    const figure = m[1].replace(/,/g, ""),
      u = m[2] ? unitKey(m[2]) : "";
    for (const w of wanted) {
      if (w.figure !== figure) continue;
      if (w.unit && u === w.unit) return m.index;
      const g = numberGroup(
        sentenceAt(t, m.index),
        blockKey,
        false,
        localClause(t, m.index, m.index + m[0].length),
        u || undefined,
      );
      if (!u && g && matchesGroup(f, g)) return m.index;
    }
  }
  return -1;
}

/**
 * On pages that are not about one product, a sentence naming one of the
 * selected models ("VB-3G ships in 30 days") may only cite that model's facts.
 */
function namesOtherProduct(
  sentence: string,
  f: FactLike,
  products: ReadonlyArray<{ id: string; keys: Set<string> }>,
) {
  if (f.subjectType !== "product" || !products.length) return false;
  const said = identifierKeys([sentence]);
  if (!said.size) return false;
  const named = products.filter((p) => [...p.keys].some((k) => said.has(k)));
  return !!named.length && !named.some((p) => p.id === String(f.subjectId));
}

/** Facts whose value `text` quotes, in input order (already-cited ones skipped). */
export function quotedFacts(
  text: string,
  facts: Fact[],
  context: Context,
  blockKey: string | null,
  products: ReadonlyArray<ProductName> = [],
): FactLike[] {
  const language = context.legacyCopyRules ? "en" : context.language;
  const t = norm(evidenceText(text, language));
  if (!t) return [];
  const named = context.productId
    ? []
    : products.map((p) => ({
        id: String(p.id),
        keys: identifierKeys([p.name]),
      }));
  const out: FactLike[] = [];
  for (const f of facts as FactLike[]) {
    if (!citableFact(f, context) || !subjectAllowed(f, context)) continue;
    const at = quoteIndex(t, f, blockKey, language);
    if (at < 0) continue;
    const sentence = sentenceAt(t, at);
    if (namesOtherProduct(sentence, f, named)) continue;
    if (language && language !== "en" && /\d/.test(t[at])) {
      const g = numberGroup(sentence, blockKey, false, localClause(t, at, at + 1));
      if (g && !matchesGroup(f, g)) continue;
    }
    out.push(f);
  }
  return out;
}

/** Adds refs for quoted facts to `refs` (in place). Returns true when changed. */
export function citeQuotedFacts(
  refs: Ref[],
  text: string,
  facts: Fact[],
  context: Context,
  blockKey: string | null,
  products: ReadonlyArray<ProductName> = [],
  also: ReadonlyArray<Ref> = [],
): boolean {
  let changed = false;
  for (const f of quotedFacts(text, facts, context, blockKey, products)) {
    if (refs.length >= REFS_MAX) break;
    const id = factId(f);
    if (refs.some((r) => r.factId === id) || also.some((r) => r.factId === id))
      continue;
    refs.push({ factId: id, revision: f.revision as number });
    changed = true;
  }
  return changed;
}

/**
 * Completes missing citations across the page: SEO title, meta description
 * and presentation copy cite on page.refs; heading, body, alt, table and FAQ
 * text on the block; item text on the item (block refs already count there).
 * Returns the input object unchanged when nothing was added.
 */
/**
 * S48: reconciles LLM-emitted refs against the frozen snapshot of citable facts.
 * Real LLMs frequently emit `revision: 1` for confirmed facts (whose revision
 * bumped to `2` upon confirmation) or mistype a 24-hex ObjectId. Syncing the
 * revision to the exact frozen snapshot fact and dropping unresolvable/foreign
 * refs never weakens `validatePage`: any unsourced number or claim in the text
 * still fails validation unless backed by a real confirmed fact.
 */
function reconcileRefs(
  refs: Ref[],
  byId: Map<string, FactLike>,
  context: Context,
): boolean {
  if (!refs.length) return false;
  let changed = false;
  const seen = new Set<string>();
  const kept: Ref[] = [];
  for (const r of refs) {
    const f = byId.get(r.factId);
    if (!f || !citableFact(f, context) || !subjectAllowed(f, context)) {
      changed = true;
      continue;
    }
    if (seen.has(r.factId)) {
      changed = true;
      continue;
    }
    seen.add(r.factId);
    const rev = f.revision as number;
    if (r.revision !== rev) changed = true;
    kept.push({ factId: r.factId, revision: rev });
  }
  if (changed) refs.splice(0, refs.length, ...kept);
  return changed;
}

export function completeFactRefs(
  input: PageInput,
  facts: Fact[],
  context: Context,
  products: ReadonlyArray<ProductName> = [],
): PageInput {
  const page = structuredClone(input);
  let changed = false;
  const byId = new Map((facts as FactLike[]).map((f) => [factId(f), f]));
  if (reconcileRefs(page.refs, byId, context)) changed = true;
  const p = page.presentation;
  const pageText = [
    page.title,
    page.metaDescription,
    p?.navigationLabel,
    p?.headline,
    p?.summary,
    p?.primaryActionLabel,
    p?.inquiryHeading,
    p?.inquiryLead,
  ];
  for (const value of pageText)
    if (
      value &&
      citeQuotedFacts(page.refs, value, facts, context, null, products)
    )
      changed = true;
  for (const b of page.blocks) {
    if (reconcileRefs(b.refs, byId, context)) changed = true;
    const texts = [
      b.heading,
      b.body,
      b.alt,
      ...(b.table
        ? [b.table.columns, ...b.table.rows].map((r) => r.join(" "))
        : []),
      ...b.faq.map((f) => f.question + " " + f.answer + " " + f.detail),
    ];
    for (const value of texts)
      if (
        value &&
        citeQuotedFacts(b.refs, value, facts, context, b.key, products)
      )
        changed = true;
    for (const item of b.items ?? []) {
      if (reconcileRefs(item.refs, byId, context)) changed = true;
      if (
        citeQuotedFacts(
          item.refs,
          item.title + " " + item.body + " " + item.alt,
          facts,
          context,
          b.key,
          products,
          b.refs,
        )
      )
        changed = true;
    }
  }
  return changed ? page : input;
}
