import { catalogControls, compareOption, tabGroup } from "./storefront-inner.service";
import { sectionClasses, isEditorialBlock } from "./section-design.service";
import { getStorefrontCopy } from "./storefront-i18n.service";
import { intactSentences } from "./copy-integrity";
import { isCoffeeStorefront, storefrontPresets, themeFor } from "./storefront-presets";
import { COFFEE_SPEC_LABELS, coffeeSpecValue, type CoffeeSpecKey } from "./coffee-home-facts";
import {
  canvasBlockId,
  canvasField,
  type StaticRenderOptions,
} from "./canvas-render";
import type {
  Snapshot,
  SnapshotBlock,
  SnapshotBlockItem,
  SnapshotPage,
} from "./static-template.service";

const e = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export const pendingDetail = (v: string) =>
  /^(Contact our team for confirmed details\.|Details available on request\.|Information to be confirmed\.|Not yet confirmed\.?)$/i.test(
    v?.trim() ?? "",
  );

// S35 acceptance fix: product-card copy never shows a sentence whose figures
// were cut out ("Specify the VG- for …"). Intact summaries are returned as-is;
// otherwise only intact sentences, then the intact SEO description, else "".
export function cardSummary(v: SnapshotPage | null | undefined): string {
  const summary = v?.presentation?.summary;
  if (typeof summary !== "string" || !summary) return "";
  const kept = intactSentences(summary);
  if (kept) return kept;
  const meta = intactSentences(v?.metaDescription ?? "");
  return meta && !pendingDetail(meta) ? meta : "";
}

// S35 acceptance fix: card spec values skip placeholders and buying notes
// ("Confirm exact model code … on the quote") and Model/Name rows that only
// repeat the card title. On rendering-pack pages rows with figures come first.
const NOTE_VALUE =
  /^(?:confirm|review|check|verify|ask|contact|discuss|request|specify|share|tell us|please|subject to)\b|\b(?:on|in|with|via) (?:the|your|a|each) (?:quote|quotation|inquiry|enquiry|order)\b|\b(?:to be confirmed|tbc|tbd|on request|upon request)\b/i;
// Imperative guidance sentences ("Map the three-grouphead layout to …").
// Only whole sentences of four or more words ending in a full stop count, so
// spec values such as "Matte black" or "Plan view 600 mm" are not notes.
const INSTRUCTION_START =
  /^(?:map|plan|match|choose|select|share|include|send|ask|confirm|check|discuss|specify|review|use|tell|verify|contact|request|provide|compare|consider|attach|prepare|mention|align|agree|define)\b/i;
export function instructionNote(value: unknown) {
  const t = String(value ?? "").trim();
  return (
    INSTRUCTION_START.test(t) &&
    /[.!?]$/.test(t) &&
    t.split(/\s+/).length >= 4
  );
}
export function specNote(value: unknown) {
  const t = String(value ?? "").trim();
  return (
    !t ||
    /^[-–—·]+$/.test(t) ||
    pendingDetail(t) ||
    NOTE_VALUE.test(t) ||
    instructionNote(t) ||
    (t.split(/\s+/).length > 8 && /[.!?]$/.test(t))
  );
}
const IDENTITY_LABEL =
  /^(?:model|model name|model no\.?|model number|name|product|product name|item)$/i;
const plainText = (x: string) =>
  x
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const modelCodes = (x: string) =>
  (
    x
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []
  ).filter((w) => /\p{N}/u.test(w) && /\p{L}/u.test(w));
function repeatsTitle(label: string, value: string, titles: string[]) {
  if (!IDENTITY_LABEL.test(label.trim())) return false;
  const v = plainText(value),
    raw = value.normalize("NFKC").toLowerCase();
  return titles.some((title) => {
    const t = plainText(title);
    if (!t || !v) return false;
    return (
      v.includes(t) ||
      t.includes(v) ||
      modelCodes(title).some((code) => raw.includes(code))
    );
  });
}

// S35 acceptance fix (spec tables): buying-note columns and cells never reach
// public spec, comparison or catalogue tables. A column is a note column when
// its heading names notes/guidance, or when every filled cell is a note. The
// first column is the row label and is always kept.
const NOTE_COLUMN =
  /\b(?:notes?|remarks?|comments?|guidance|buyers?|buying|purchas\w*|planning|how to|tips?)\b/i;
const dashCell = (x: string) => /^[-–—·]+$/.test(x.trim());
const placeholderCell = (x: string) => dashCell(x) || pendingDetail(x);
const noteCell = (x: string) => {
  const t = x.trim();
  return (
    !!t && !placeholderCell(t) && (NOTE_VALUE.test(t) || instructionNote(t))
  );
};
const realCell = (x: string) =>
  !!x.trim() && !placeholderCell(x) && !noteCell(x);
function cellRows(rows: unknown): string[][] {
  return Array.isArray(rows)
    ? rows.map((r) =>
        Array.isArray(r) ? r.map((x) => String(x ?? "")) : [String(r ?? "")],
      )
    : [];
}
function valueColumns(heads: string[], rows: string[][]): number[] {
  const width = Math.max(heads.length, 0, ...rows.map((r) => r.length));
  const all: number[] = [];
  for (let i = 1; i < width; i++) all.push(i);
  const byContent = new Set(
    all.filter((i) => {
      const filled = rows
        .map((r) => (r[i] ?? "").trim())
        .filter((x) => x && !placeholderCell(x));
      return filled.length > 0 && filled.every(noteCell);
    }),
  );
  const content = all.filter((i) => !byContent.has(i));
  const kept = content.filter((i) => !NOTE_COLUMN.test(heads[i] ?? ""));
  // A heading alone never removes every value column.
  return kept.length ? kept : content;
}
/** Titles a Model/Name row may repeat on this page (card, headline, product). */
export function pageTitles(s: Snapshot, p?: SnapshotPage | null): string[] {
  return [
    p?.presentation?.navigationLabel,
    p?.presentation?.headline,
    String(p?.title ?? "").split("|")[0].trim(),
    s.products?.find((x) => x.id === p?.productId)?.name,
  ].filter((x): x is string => typeof x === "string" && !!x.trim());
}
/**
 * Public view of a spec/comparison table: note columns removed, single note
 * cells blanked, rows with neither a value nor a pending placeholder dropped
 * and, when titles are given, Model/Name rows repeating the page title
 * dropped. A table whose rows hold no real value returns no rows, so callers
 * fall back to the "information on request" summary instead of an empty table.
 */
export type PublicTable = { columns: string[]; rows: string[][] };
export function publicTable(
  table: unknown,
  titles: string[] = [],
): PublicTable {
  const t = (table ?? {}) as { columns?: unknown; rows?: unknown };
  const heads = Array.isArray(t.columns)
    ? t.columns.map((c) => String(c ?? ""))
    : [];
  const rows = cellRows(t.rows);
  if (Math.max(heads.length, 0, ...rows.map((r) => r.length)) <= 1) {
    // Single-column table: the only column carries the values.
    const single = rows.filter((r) => realCell(r[0] ?? ""));
    return {
      columns: heads.slice(0, 1),
      rows: single.map((r) => r.slice(0, 1)),
    };
  }
  const values = valueColumns(heads, rows);
  // Every value column holds only buying notes: nothing public remains.
  if (!values.length) return { columns: [], rows: [] };
  const keep = [0, ...values];
  const informative = (r: string[]) =>
    values.some((i) => realCell(r[i] ?? "") || placeholderCell(r[i] ?? ""));
  let kept = rows.filter(
    (r) =>
      informative(r) &&
      !(titles.length && repeatsTitle(r[0] ?? "", r[values[0]] ?? "", titles)),
  );
  if (!kept.some((r) => values.some((i) => realCell(r[i] ?? "")))) kept = [];
  return {
    columns: keep.map((i) => heads[i] ?? ""),
    rows: kept.map((r) =>
      keep.map((i) => {
        const x = r[i] ?? "";
        return i > 0 && noteCell(x) ? "" : x;
      }),
    ),
  };
}
// Do not turn buying instructions, private notes or empty placeholders into
// new filter options, purchasing highlights or comparison values.
export function publicModelRows(b: SnapshotBlock, titles: string[]) {
  return publicTable(b.table, titles).rows.filter(
    (row) =>
      row.length > 1 &&
      !!row[0].trim() &&
      !NOTE_COLUMN.test(row[0]) &&
      !row.some((cell) =>
        /^(?:internal|private|draft|reviewer|内部|审核)[\s:：-]/i.test(cell.trim()),
      ) &&
      row.slice(1).some((value) => !!value && !placeholderCell(value)),
  );
}
export function cardSpecs(
  v: SnapshotPage,
  titles: string[],
  preferFigures = false,
) {
  const table = v.blocks.find(
    (b) => b.type === "specs" && b.table?.rows?.length,
  )?.table;
  const rows = cellRows(table?.rows);
  const heads: string[] = Array.isArray(table?.columns)
    ? table.columns.map((c: unknown) => String(c ?? ""))
    : [];
  // Only the first value column (the specification value) is shown on cards.
  const column = valueColumns(heads, rows)[0];
  if (column === undefined) return [];
  const specs = rows
    .map((r) => ({ label: r[0] ?? "", value: (r[column] ?? "").trim() }))
    .filter(
      (r) =>
        r.value &&
        !specNote(r.value) &&
        !repeatsTitle(r.label, r.value, titles),
    );
  if (preferFigures)
    specs.sort((a, b) => Number(/\d/.test(b.value)) - Number(/\d/.test(a.value)));
  return specs.slice(0, 2);
}
const packOf = (s: Snapshot, p?: SnapshotPage | null): string | undefined => {
  const home = s.pages.find((v) => v.path === "/");
  const theme = themeFor(s.site);
  if (theme) return (storefrontPresets[theme] as { pack?: string }).pack;
  const comp = (s.site.designDirection?.composition ??
    home?.presentation?.composition ??
    p?.presentation?.composition) as { pack?: string } | undefined;
  return comp?.pack;
};

/**
 * S36 review fix (rendering pack only): later specs blocks whose public rows
 * are all covered by the first public spec table are not rendered (and not
 * linked from the product guide). Every value cell must already appear in the
 * first table; labels may differ ("Specification" vs "Burr size").
 */
export function redundantSpecKeys(
  s: Snapshot,
  p?: SnapshotPage | null,
): Set<string> {
  const out = new Set<string>();
  if (!packOf(s, p) || !Array.isArray(p?.blocks)) return out;
  const titles = pageTitles(s, p);
  const specs = p.blocks
    .filter((b) => b.type === "specs" && b.table)
    .map((b) => ({ key: String(b.key), rows: publicTable(b.table, titles).rows }))
    .filter((x) => x.rows.length);
  const first = specs[0];
  if (!first) return out;
  const cells = first.rows
    .flatMap((r) => r.slice(1))
    .map(plainText)
    .filter(Boolean);
  const known = (x: string) =>
    !x ||
    cells.includes(x) ||
    (x.length >= 4 && cells.some((c) => c.includes(x)));
  for (const x of specs.slice(1))
    if (x.rows.every((r) => r.slice(1).map(plainText).every(known)))
      out.add(x.key);
  return out;
}

// S35 acceptance fix: href of the action a cta block renders (same rule as below).
export function ctaTarget(b: SnapshotBlock): string {
  return (
    (b.items ?? []).filter((i) => !pendingDetail(i.body))[0]?.href ??
    "#inquiry"
  );
}

// S35: localized "Illustrative" label for generated concept images.
const ILLUSTRATIVE: Record<string, string> = {
  en: "Illustrative",
  es: "Ilustrativa",
  fr: "Illustration",
  de: "Illustrativ",
  ja: "イメージ",
  ar: "صورة توضيحية",
  ru: "Иллюстрация",
  zh: "示意图",
};
export function conceptNote(s: Snapshot, id?: string | null) {
  return id && s.assets[id]?.concept
    ? '<small class="concept-note">' +
        e(s.site.demoOnly ? (s.site.language === "zh" ? "行业示意图" : "Industry reference photo") : ILLUSTRATIVE[s.site.language ?? "en"] ?? ILLUSTRATIVE.en) +
        "</small>"
    : "";
}

function productImage(s: Snapshot, v: SnapshotPage, fallbackId?: string | null, photosOnly = false) {
  const source = s.products?.find((x) => x.id === v.productId);
  const id =
    v.blocks.find((b) => b.type === "image" && b.assetId && s.assets[b.assetId])?.assetId ??
    source?.assetIds
      .filter(
        (id) =>
          s.assets[id] &&
          (!photosOnly ||
            (s.assets[id].mime !== "application/pdf" &&
              !s.assets[id].path.endsWith(".pdf"))),
      )
      .at(-1) ??
    // S35: grid item illustration is used only when the product has no image.
    (fallbackId && s.assets[fallbackId] ? fallbackId : undefined);
  const a = id ? s.assets[id] : null;
  return a
    ? '<img loading="lazy" src="' +
        e(a.path) +
        '" alt="' +
        e(v.presentation?.headline ?? v.title.split("|")[0].trim()) +
        '" width="' +
        a.width +
        '" height="' +
        a.height +
        '">' +
        conceptNote(s, id)
    : "";
}

export function productGuide(s: Snapshot, p: SnapshotPage) {
  const copy = getStorefrontCopy(s.site.language);
  const redundant = redundantSpecKeys(s, p);
  const links = p.blocks.filter(
    (b) =>
      (b.type === "specs" &&
        !redundant.has(b.key) &&
        publicTable(b.table, pageTitles(s, p)).rows.length > 0) ||
      (b.type === "faq" && b.faq?.length) ||
      (b.type === "gallery" &&
        b.items?.some((i) => i.assetId && s.assets[i.assetId])) ||
      (b.type === "downloads" &&
        b.items?.some((i) => i.assetId && s.assets[i.assetId]?.path.endsWith(".pdf"))),
  );
  if (!links.length) return "";
  return (
    '<nav class="product-guide" aria-label="' +
    e(copy.productInfoNav) +
    '">' +
    links
      .map(
        (b) =>
          '<a href="#block-' +
          e(b.key) +
          '">' +
          e(
            b.heading ||
              (b.type === "faq" ? copy.questions : copy.specifications),
          ) +
          "</a>",
      )
      .join("") +
    '<a href="#inquiry">' +
    e(copy.inquireAboutProduct) +
    "</a></nav>"
  );
}

// Explicit page-local opt-in uses an existing stable block key, so no schema,
// approval or snapshot change is needed. Resolve the same copy for preview and
// builds, and only mark it editable when there is exactly one saved source.
const CANVAS_PITCH_GRID_KEY = "s38-canvas-product-grid";

function productPitch(
  s: Snapshot,
  source: SnapshotBlock,
  products: SnapshotPage[],
  detail: SnapshotPage,
) {
  const id = detail.productId;
  if (
    !id ||
    !s.products?.some((p) => p.id === id) ||
    products.some((p) => p !== detail && p.productId === id)
  )
    return null;
  const matches = (source.items ?? []).filter((item) => item.href === detail.path);
  const body = matches.length === 1 ? matches[0].body : "";
  return body.trim() && !pendingDetail(body) && intactSentences(body) === body
    ? { id, body }
    : null;
}

function coffeeCardSpecs(s: Snapshot, block: SnapshotBlock, detail: SnapshotPage) {
  const product = s.products?.find((row) => row.id === detail.productId);
  const item = block.items?.find((row) => row.href === detail.path);
  const table = block.table;
  if (!product || !item || !table || table.columns.join("|") !== "Model|Specification|Value") return [];
  const seen = new Set<string>();
  return table.rows.flatMap(([name, label, value]) => {
    if (name !== product.name || seen.has(label)) return [];
    const key = (Object.keys(COFFEE_SPEC_LABELS) as CoffeeSpecKey[]).find((k) => COFFEE_SPEC_LABELS[k] === label);
    if (!key || !(item.refs ?? []).some((ref) => s.facts.some((fact) =>
      (fact.id ?? String(fact._id ?? "")) === ref.factId && fact.revision === ref.revision &&
      fact.subjectType === "product" && String(fact.subjectId) === product.id &&
      (fact.status === undefined || fact.status === "confirmed" || (s.site.demoOnly && fact.status === "candidate")) &&
      coffeeSpecValue(key, fact) === value
    ))) return [];
    seen.add(label);
    return [{ label, value }];
  }).slice(0, 4);
}

export function productCards(
  s: Snapshot,
  p: SnapshotPage,
  source?: SnapshotBlock,
  options?: StaticRenderOptions,
) {
  const copy = getStorefrontCopy(s.site.language);
  const catalog = options?.storefront && p.type === "category";
  // The script-free editor's parent owns its existing search and category
  // select. Public pages alone opt into chips and in-memory comparison.
  const interactiveCatalog = catalog && !options?.canvas && !options?.preview && !s.site.demoOnly;
  const resolvedHeading = source?.heading || copy.exploreRangeHeading;
  const coffee = isCoffeeStorefront(s.site);
  const body = source?.body ?? "";
  const design = source?.design;
  const items = source?.items ?? [];
  const selection = design
    ? items.map((i) => i.href).filter(
        (href): href is string => typeof href === "string" && href.startsWith("/"),
      )
    : undefined;
  const itemAssets = Object.fromEntries(
    items
      .filter(
        (i): i is SnapshotBlockItem & { href: string; assetId: string } =>
          typeof i.href === "string" && typeof i.assetId === "string",
      )
      .map((i) => [i.href, i.assetId]),
  );
  const products = s.pages.filter((v) => v.type === "product"),
    categories = s.pages.filter((v) => v.type === "category");
  const selected =
    p.type === "category"
      ? products.filter((v) =>
          v.path.startsWith(p.path.replace(/\/$/, "") + "/"),
        )
      : products;
  const available = selected.length ? selected : products;
  const selectedRows = selection?.length
    ? selection
        .map((path) => available.find((v) => v.path === path))
        .filter((v): v is SnapshotPage => !!v)
    : [];
  // S50 Step 1: When home/category was authored during the 2-page pilot (only 1
  // product page existed then), automatically backfill any newly generated
  // product pages after their explicit selection so all site products appear.
  const selectedPaths = new Set(selectedRows.map((v) => v.path));
  const rows = selectedRows.length
    ? [
        ...selectedRows,
        ...available.filter((v) => !selectedPaths.has(v.path)),
      ]
    : available;
  if (!rows.length) return "";
  const categoryFor = (entry: SnapshotPage) => coffee
    ? categories.filter((c) => entry.path.startsWith(c.path.replace(/\/$/, "") + "/"))
      .reduce<SnapshotPage | undefined>((best, c) => !best || best.path.length < c.path.length ? c : best, undefined)
    : categories.find((c) => entry.path.startsWith(c.path.replace(/\/$/, "") + "/"));
  const facets = coffee
    ? categories.filter((c) => rows.some((row) => categoryFor(row)?.path === c.path))
    : categories;
  const pitchSource =
    (p.type === "home" || p.type === "category") &&
    source?.key === CANVAS_PITCH_GRID_KEY
      ? source
      : null;
  const lineSheet =
    p.type === "home" &&
    !s.site.designDirection?.composition &&
    !p.presentation?.composition &&
    p.blocks.some((b) => b.type === "category-grid");
  return (
    '<section class="b2b-section catalog-section' +
    (lineSheet ? " line-sheet" : "") +
    (catalog ? (source ? " sf-catalog" : " sf-catalog sf-index") : "") +
    sectionClasses(design) +
    '" id="collection"><div class="section-heading"' +
    (source ? canvasBlockId(options, source.key) : "") +
    '><div><p class="section-kicker">' +
    e(copy.productRangeKicker) +
    "</p><h2" +
    (source ? canvasField(options, `block:${source.key}:heading`) : "") +
    ">" +
    e(resolvedHeading) +
    "</h2>" +
    (body && !pendingDetail(body)
      ? "<p" +
        (source ? canvasField(options, `block:${source.key}:body`) : "") +
        ">" + e(body) + "</p>"
      : "") +
    '</div>' +
    (s.site.demoOnly
      ? (p.path !== "/products" && categories.some((c) => c.path === "/products")
        ? '<a class="text-link" href="/products">' + e(copy.viewFullCatalogue) + '</a>' : '')
      : '<a class="text-link" href="/catalogue.html" download>' + e(copy.downloadCatalogue) + '</a>') +
    '</div>' +
    (interactiveCatalog ? catalogControls(s) : '<div class="catalog-tools" data-catalog-tools hidden><label>' +
    e(copy.findProduct) +
    '<input type="search" data-product-search placeholder="' +
    e(copy.searchPlaceholder) +
    '"></label><label>' +
    e(copy.categoryLabel) +
    '<select data-category-filter><option value="">' +
    e(copy.allCategories) +
    "</option>" +
    facets
      .map(
        (c) =>
          '<option value="' +
          e(c.path) +
          '">' +
          e(c.presentation?.navigationLabel ?? c.title.split("|")[0]) +
          "</option>",
      )
      .join("") +
    '</select></label><p role="status" data-filter-status></p></div>') +
    '<div class="product-grid">' +
    rows
      .map((v) => {
        const category = categoryFor(v);
        const cardTitle =
          v.presentation?.navigationLabel ?? v.title.split("|")[0].trim();
        const curatedSpecs = coffee && pitchSource ? coffeeCardSpecs(s, pitchSource, v) : [];
        const comparison = catalog
          ? v.blocks.flatMap((b) =>
              (b.type === "specs" || b.type === "spec-matrix") && b.table
                ? publicModelRows(b, pageTitles(s, v))
                : [],
            )
          : [];
        const specs = curatedSpecs.length
          ? curatedSpecs
          : catalog
            ? comparison.slice(0, 2).map(([label, value]) => ({ label, value }))
            : cardSpecs(
                v,
                [
                  cardTitle,
                  v.title.split("|")[0].trim(),
                  s.products?.find((x) => x.id === v.productId)?.name ?? "",
                ],
                !!packOf(s, p),
              );
        const pitch = pitchSource ? productPitch(s, pitchSource, products, v) : null;
        const summary = pitch?.body ?? cardSummary(v);
        const attribute = catalog
          ? s.products?.find((pr) => pr.id === v.productId)?.category ||
            category?.presentation?.navigationLabel ||
            category?.title.split("|")[0].trim() ||
            ""
          : "";
        if (catalog && attribute) comparison.unshift([copy.categoryLabel, attribute]);
        return (
          '<article class="product-card" data-product-card data-category="' +
          e(category?.path ?? "") +
          '" data-product-name="' +
          e(v.title) +
          '"><a class="product-visual" href="' +
          e(v.path) +
          '" tabindex="-1" aria-hidden="true">' +
          productImage(s, v, itemAssets?.[v.path], catalog) +
          '</a><div class="product-copy"><p class="product-category">' +
          e(
            attribute || (category?.presentation?.navigationLabel ??
              category?.title.split("|")[0] ??
              copy.navDefaults.category),
          ) +
          '</p><h3><a href="' +
          e(v.path) +
          '">' +
          e(cardTitle) +
          "</a></h3>" +
          (summary
            ? "<p" +
              (pitch ? canvasField(options, `product:${pitch.id}:pitch`) : "") +
              ">" + e(summary) + "</p>"
            : "") +
          (specs.length
            ? '<dl class="card-specs">' +
              specs
                .map(
                  (r) =>
                    "<div><dt>" +
                    e(r.label) +
                    "</dt><dd>" +
                    e(r.value) +
                    "</dd></div>",
                )
                .join("") +
              "</dl>"
            : "") +
          (interactiveCatalog && rows.length > 1 ? compareOption(s,cardTitle,attribute,comparison) : "") +
          '<div class="card-actions"><a class="text-link" href="' +
          e(v.path) +
          '">' +
          e(copy.viewDetails) +
          '</a><button type="button" class="quote-add" data-quote-add="' +
          e(v.productId) +
          '">' +
          e(copy.addToInquiry) +
          "</button></div></div></article>"
        );
      })
      .join("") +
    '</div><p data-no-products hidden>' +
    e(copy.noMatchingProducts) +
    "</p></section>"
  );
}

// SVG geometry is derived entirely from the row count. No model paths, scales,
// interpolated measurements or executable markup. Long notes stay fluid in HTML.
function engineeringDiagram(b: SnapshotBlock, rtl: boolean) {
  const columns = b.table?.columns ?? [];
  const nodes = [
    ...(b.table?.rows ?? []).map(([title, ...row]) => ({
      title,
      body: row
        .map((value, i) =>
          row.length > 1 ? columns[i + 1] + " · " + value : value,
        )
        .join(" / "),
    })),
    ...(b.items ?? []),
  ];
  if (!nodes.length) return "";
  const x = rtl ? 302 : 18;
  const textX = rtl ? 275 : 45;
  // Never shorten an identifier or a measurement inside the illustration.
  // Oversized values are typeset in the fluid legend below the diagram.
  const fits = (text: string) =>
    Array.from(text).reduce(
      (width, char) => width + (/[a-z0-9 .,:/-]/.test(char) ? 9 : 15),
      0,
    ) <= 250;
  const lines = nodes.map(({ title, body }, i) => {
    const y = 30 + i * 68;
    const label = (text: string, y: number, kind: string) =>
      '<text class="diagram-' +
      kind +
      '" x="' +
      textX +
      '" y="' +
      y +
      '">' +
      (fits(text) ? e(text) : "…") +
      "</text>";
    return (
      "<g>" +
      (i
        ? '<line x1="' +
          x +
          '" x2="' +
          x +
          '" y1="' +
          (y - 60) +
          '" y2="' +
          (y - 8) +
          '"/>'
        : "") +
      '<circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="8"/>' +
      '<circle class="diagram-center" cx="' +
      x +
      '" cy="' +
      y +
      '" r="3"/>' +
      label(title, y - 2, "label") +
      label(body, y + 18, "value") +
      "</g>"
    );
  });
  const legend = nodes
    .map(
      ({ title, body }) =>
        "<div" +
        (fits(title) && fits(body) ? ' class="diagram-sr"' : "") +
        "><dt>" +
        e(title) +
        "</dt><dd>" +
        e(body) +
        "</dd></div>",
    )
    .join("");
  return (
    '<figure class="s65-diagram">' +
    (columns.length
      ? "<figcaption>" + columns.map(e).join(" · ") + "</figcaption>"
      : "") +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 ' +
    nodes.length * 68 +
    '" role="img" aria-label="' +
    e(b.heading) +
    '">' +
    lines.join("") +
    "</svg>" +
    '<dl class="diagram-legend">' +
    legend +
    "</dl></figure>"
  );
}

function renderEditorialBlock(
  s: Snapshot,
  b: SnapshotBlock,
  options?: StaticRenderOptions,
) {
  const items = b.items ?? [];
  const field = (name: "heading" | "body" | "image") =>
    canvasField(options, `block:${b.key}:${name}`);
  const media = (source: SnapshotBlock | SnapshotBlockItem) => {
    const id = source.assetId;
    const asset = id && s.assets[id];
    if (!id || !asset || !/^\/(?!\/)/.test(asset.path)) return "";
    const caption =
      b.design?.mediaTreatment === "editorial-caption" && source.alt
        ? "<figcaption>" + e(source.alt) + "</figcaption>"
        : "";
    return (
      '<figure class="s65-media"><img loading="lazy" src="' +
      e(asset.path) +
      '" alt="' +
      e(source.alt) +
      '" width="' +
      e(asset.width) +
      '" height="' +
      e(asset.height) +
      '"' +
      (source === b ? field("image") : "") +
      ">" +
      conceptNote(s, id) +
      caption +
      "</figure>"
    );
  };
  const title = (item: SnapshotBlockItem) =>
    item.href && /^(?:\/(?!\/)(?!.*\.\.)[\w/#.-]*|#[\w-]+)$/.test(item.href)
      ? '<a href="' + e(item.href) + '">' + e(item.title) + "</a>"
      : e(item.title);
  const intro =
    '<div class="s65-copy"><h2' +
    field("heading") +
    ">" +
    e(b.heading) +
    "</h2>" +
    (b.body ? "<p" + field("body") + ">" + e(b.body) + "</p>" : "");
  let content = "";
  if (b.type === "capability-tabs") {
    if (!items.length) return "";
    content =
      intro +
      media(b) +
      '</div><div class="s65-panels">' +
      items
        .map(
          (item, i) =>
            "<details" +
            (i ? "" : " open") +
            "><summary>" +
            e(item.title) +
            '</summary><div class="s65-panel"><p>' +
            e(item.body) +
            "</p>" +
            media(item) +
            (item.href ? title(item) : "") +
            "</div></details>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "editorial-feature") {
    content =
      intro +
      (items.length
        ? '<ul class="s65-points">' +
          items
            .map(
              (item) =>
                "<li>" +
                media(item) +
                "<strong>" +
                title(item) +
                "</strong><p>" +
                e(item.body) +
                "</p></li>",
            )
            .join("") +
          "</ul>"
        : "") +
      "</div>" +
      media(b);
  } else {
    const diagram = engineeringDiagram(b, s.site.language === "ar");
    if (!diagram) return "";
    content = intro + media(b) + items.map(media).join("") + "</div>" + diagram;
  }
  const id = canvasBlockId(options, b.key) || ' id="block-' + e(b.key) + '"';
  return (
    '<section class="b2b-section s65-section block-' +
    e(b.type) +
    sectionClasses(b.design) +
    '"' +
    id +
    ">" +
    content +
    "</section>"
  );
}

export function renderB2BBlock(
  s: Snapshot,
  p: SnapshotPage | undefined,
  b: SnapshotBlock,
  options?: StaticRenderOptions,
): string | null {
  if (isEditorialBlock(b.type)) return renderEditorialBlock(s, b, options);
  if (["text", "image", "specs", "faq"].includes(b.type)) return null;
  const copy = getStorefrontCopy(s.site.language);
  if (b.type === "product-grid")
    return p ? productCards(s, p, b, options) : "";
  const a = b.assetId ? s.assets[b.assetId] : null,
    items = (b.items ?? []).filter((i) => !pendingDetail(i.body));
  const picture = (id: string, alt: string) =>
    s.assets[id]
      ? '<img loading="lazy" src="' +
        e(s.assets[id].path) +
        '" alt="' +
        e(alt) +
        '" width="' +
        s.assets[id].width +
        '" height="' +
        s.assets[id].height +
        '">' +
        conceptNote(s, id)
      : "";
  const heading =
    '<div class="section-intro"><p class="section-kicker">' +
    e(s.site.demoOnly && b.type === "metrics" ? "Demo figures" : s.site.demoOnly && b.type === "evidence" ? "Illustrative workflow" : copy.blockKickers[b.type] ?? "") +
    "</p><h2" +
    canvasField(options, `block:${b.key}:heading`) +
    ">" +
    e(b.heading) +
    "</h2>" +
    (b.body && !pendingDetail(b.body)
      ? "<p" + canvasField(options, `block:${b.key}:body`) + ">" + e(b.body) + "</p>"
      : "") +
    "</div>";
  let content = "";
  if (b.type === "category-grid") {
    const categories = s.pages.filter((v) => v.type === "category");
    const products = s.pages.filter((v) => v.type === "product");
    const available =
      categories.length < 2 && products.length ? products : categories;
    const listed = (b.items ?? [])
      .filter((i) => i.href)
      .map((i) => available.find((v) => v.path === i.href))
      .filter((v): v is SnapshotPage => !!v);
    const destinations: SnapshotPage[] =
      b.design && listed.length
        ? [...new Map(listed.map((pg) => [pg.path, pg])).values()]
        : available;
    if (!destinations.length) return "";
    content =
      '<div class="category-grid">' +
      destinations
        .map((v) => {
          const child = products.find((product) =>
            product.path.startsWith(v.path.replace(/\/$/, "") + "/"),
          );
          const card = (b.items ?? []).find((item) => item.href === v.path);
          const visual =
            (card?.assetId ? picture(card.assetId, card.alt ?? "") : "") ||
            productImage(s, v) ||
            (child ? productImage(s, child) : "");
          const title =
            card?.title ||
            v.presentation?.navigationLabel ||
            v.title.split("|")[0].trim();
          const description =
            card?.body && !pendingDetail(card.body)
              ? "<small>" + e(card.body) + "</small>"
              : "";
          return (
            '<a href="' +
            e(v.path) +
            '">' +
            visual +
            "<span>" +
            e(title) +
            '</span><span aria-hidden="true">↗</span>' +
            description +
            "</a>"
          );
        })
        .join("") +
      "</div>";
  } else if (
    options?.storefront &&
    (b.type === "capability-tabs" ||
      (["factory", "customization"].includes(p?.type ?? "") &&
        ["features", "customization"].includes(b.type) &&
        items.length > 1))
  ) {
    const panels = items
      .filter((i) => b.type !== "customization" || i.refs?.length || b.refs?.length)
      .map((i) => ({
        title: i.title,
        body:
          '<article class="sf-capability">' +
          (i.assetId && s.assets[i.assetId] && !s.assets[i.assetId].path.endsWith(".pdf")
            ? picture(i.assetId, i.alt || i.title)
            : "") +
          "<div><h3>" +
          e(i.title) +
          "</h3><p>" +
          e(i.body) +
          "</p>" +
          (i.href
            ? '<a class="text-link" href="' +
              e(i.href) +
              '">' +
              e(copy.exploreDetails) +
              "</a>"
            : "") +
          "</div></article>",
      }));
    if (!panels.length) return "";
    content =
      '<div class="capability-tabs">' +
      tabGroup("sf-process-" + b.key, b.heading || copy.capabilities, panels) +
      "</div>";
  } else if (
    options?.storefront &&
    (b.type === "engineering-diagram" ||
      (["factory", "customization"].includes(p?.type ?? "") && b.type === "process"))
  ) {
    const steps = items.length
      ? items
      : publicTable(b.table).rows.map(([title, ...values]) => ({
          title,
          body: values.join(" · "),
        }));
    if (!steps.length && !b.body) return "";
    content =
      '<ol class="engineering-diagram">' +
      steps
        .map(
          (step, i) =>
            '<li><svg aria-hidden="true" viewBox="0 0 160 32" width="160" height="32"><path d="M14 16H160" stroke="currentColor" fill="none"/><circle cx="14" cy="16" r="10" fill="none" stroke="currentColor"/><circle cx="14" cy="16" r="4" fill="currentColor"/></svg>' +
            "<span>" +
            String(i + 1).padStart(2, "0") +
            "</span><h3>" +
            e(step.title) +
            "</h3><p>" +
            e(step.body) +
            "</p>" +
            ("assetId" in step && step.assetId
              ? picture(String(step.assetId), step.title)
              : "") +
            ("href" in step && step.href
              ? '<a class="text-link" href="' +
                e(step.href) +
                '">' +
                e(copy.exploreDetails) +
                "</a>"
              : "") +
            "</li>",
        )
        .join("") +
      "</ol>";
  } else if (b.type === "gallery") {
    const photos = items.filter(
      (i): i is SnapshotBlockItem & { assetId: string } =>
        !!i.assetId &&
        !!s.assets[i.assetId] &&
        !s.assets[i.assetId].path.endsWith(".pdf"),
    );
    if (!photos.length) return "";
    content =
      '<div class="media-gallery" data-lightbox-group="' +
      e(b.key) +
      '">' +
      photos
        .map((i, idx) => {
          const asset = s.assets[i.assetId];
          const alt = i.alt || i.title || b.heading || "";
          const caption = [i.title, i.body].filter(Boolean).join(" — ");
          return (
            '<figure class="gallery-item"><button type="button" class="gallery-trigger" data-lightbox-trigger data-lightbox-group="' +
            e(b.key) +
            '" data-lightbox-index="' +
            idx +
            '" data-lightbox-src="' +
            e(asset.path) +
            '" data-lightbox-alt="' +
            e(alt) +
            '" data-lightbox-caption="' +
            e(caption) +
            '" aria-label="' +
            e(copy.inspectImage + ": " + alt) +
            '">' +
            picture(i.assetId, alt) +
            "</button>" +
            (i.title || i.body
              ? "<figcaption>" +
                (i.title ? "<strong>" + e(i.title) + "</strong>" : "") +
                (i.body ? "<span>" + e(i.body) + "</span>" : "") +
                "</figcaption>"
              : "") +
            "</figure>"
          );
        })
        .join("") +
      "</div>";
  } else if (b.type === "metrics") {
    const verified = items.filter((i) => i.refs?.length || b.refs?.length);
    if (!verified.length) return "";
    content =
      '<dl class="metrics-strip">' +
      verified
        .map(
          (i) =>
            '<div class="metric-card"><dt>' +
            e(i.title) +
            "</dt><dd>" +
            e(i.body) +
            "</dd></div>",
        )
        .join("") +
      "</dl>";
  } else if (b.type === "certifications") {
    const verified = items.filter((i) => i.refs?.length || b.refs?.length);
    if (!verified.length) return "";
    content =
      '<div class="cert-wall">' +
      verified
        .map((i) => {
          const asset = i.assetId ? s.assets[i.assetId] : null;
          const isPdf =
            asset &&
            (asset.path.endsWith(".pdf") || asset.mime === "application/pdf");
          return (
            '<article class="cert-card">' +
            (asset && !isPdf && i.assetId
              ? '<div class="cert-media">' +
                picture(i.assetId, i.alt || i.title) +
                "</div>"
              : "") +
            '<div class="cert-copy"><span class="cert-badge">' +
            e(copy.verifiedFactBadge) +
            "</span><h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (isPdf
              ? '<a class="text-link" download href="' +
                e(asset.path) +
                '">' +
                e(copy.downloadDocument) +
                "</a>"
              : i.href
                ? '<a class="text-link" href="' +
                  e(i.href) +
                  '">' +
                  e(copy.exploreDetails) +
                  "</a>"
                : "") +
            "</div></article>"
          );
        })
        .join("") +
      "</div>";
  } else if (b.type === "showcase") {
    if (!items.length) return "";
    content =
      '<div class="showcase-grid">' +
      items
        .map(
          (i, idx) =>
            '<article class="showcase-card' +
            (idx === 0 ? " showcase-lead" : "") +
            '">' +
            (i.assetId && s.assets[i.assetId]
              ? '<div class="showcase-visual">' +
                picture(i.assetId, i.alt || i.title) +
                "</div>"
              : "") +
            '<div class="showcase-copy"><h3>' +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (i.href
              ? '<a class="text-link" href="' +
                e(i.href) +
                '">' +
                e(copy.exploreDetails) +
                "</a>"
              : "") +
            "</div></article>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "bento-grid") {
    content =
      '<div class="bento-grid">' +
      items
        .map(
          (i, idx) =>
            '<article class="bento-card' +
            (idx === 0 ? " is-lead" : "") +
            '">' +
            (i.assetId && s.assets[i.assetId]
              ? '<figure class="bento-media">' +
                picture(i.assetId, i.alt || i.title) +
                "</figure>"
              : "") +
            '<div class="bento-copy"><span class="bento-index">' +
            String(idx + 1).padStart(2, "0") +
            "</span><h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (i.href
              ? '<a class="text-link" href="' +
                e(i.href) +
                '">' +
                e(copy.exploreDetails) +
                "</a>"
              : "") +
            "</div></article>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "compliance-strip") {
    content =
      '<ul class="compliance-strip">' +
      items
        .map(
          (i) =>
            '<li class="compliance-item"><span class="compliance-badge" aria-hidden="true">✓</span><div class="compliance-copy"><h3>' +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p></div></li>",
        )
        .join("") +
      "</ul>";
  } else if (b.type === "application-scenarios") {
    content =
      '<div class="scenario-grid">' +
      items
        .map(
          (i, idx) =>
            '<article class="scenario-card">' +
            (i.assetId && s.assets[i.assetId]
              ? '<figure class="scenario-media">' +
                picture(i.assetId, i.alt || i.title) +
                "</figure>"
              : "") +
            '<div class="scenario-copy"><span class="scenario-tag">' +
            String(idx + 1).padStart(2, "0") +
            "</span><h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (i.href
              ? '<a class="text-link" href="' +
                e(i.href) +
                '">' +
                e(copy.exploreDetails) +
                "</a>"
              : "") +
            "</div></article>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "material-swatches") {
    content =
      '<div class="swatch-grid">' +
      items
        .map(
          (i) =>
            '<article class="swatch-card">' +
            (i.assetId && s.assets[i.assetId]
              ? '<figure class="swatch-media">' +
                picture(i.assetId, i.alt || i.title) +
                "</figure>"
              : '<div class="swatch-chip" aria-hidden="true"></div>') +
            '<div class="swatch-copy"><h3>' +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p></div></article>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "spec-matrix") {
    const chips = items.length
      ? '<ul class="spec-matrix-chips">' +
        items
          .map(
            (i) =>
              '<li class="spec-matrix-chip"><strong>' +
              e(i.title) +
              "</strong>" +
              (i.body ? "<span>" + e(i.body) + "</span>" : "") +
              "</li>",
          )
          .join("") +
        "</ul>"
      : "";
    const matrixTable =
      b.table && b.table.columns?.length && b.table.rows?.length
        ? '<div class="table-scroll"><table class="spec-matrix-table"><thead><tr>' +
          b.table.columns.map((c) => '<th scope="col">' + e(c) + "</th>").join("") +
          "</tr></thead><tbody>" +
          b.table.rows
            .map(
              (row) =>
                "<tr>" +
                row
                  .map((cell, idx) =>
                    idx === 0
                      ? '<th scope="row">' + e(cell) + "</th>"
                      : "<td>" + e(cell) + "</td>",
                  )
                  .join("") +
                "</tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : "";
    content = '<div class="spec-matrix-section">' + chips + matrixTable + "</div>";
  } else if (b.type === "trust-dossier") {
    content =
      '<div class="trust-dossier-grid">' +
      items
        .map(
          (i, idx) =>
            '<article class="trust-dossier-card"><span class="dossier-index">' +
            String(idx + 1).padStart(2, "0") +
            "</span><h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (i.href
              ? '<a class="text-link" href="' +
                e(i.href) +
                '">' +
                e(copy.downloadDocument) +
                " ↗</a>"
              : "") +
            "</article>",
        )
        .join("") +
      "</div>";
  } else if (b.type === "split" || (options?.storefront && b.type === "editorial-feature"))
    content =
      (a && b.assetId ? "<figure>" + picture(b.assetId, b.alt ?? "") + "</figure>" : "") +
      '<div class="split-copy">' +
      heading +
      items
        .map((i) => "<h3>" + e(i.title) + "</h3><p>" + e(i.body) + "</p>")
        .join("") +
      "</div>";
  else if (b.type === "cta")
    content =
      '<div class="cta-band">' +
      heading +
      '<a class="cta" href="' +
      e(items[0]?.href ?? "#inquiry") +
      '">' +
      e(items[0]?.title ?? copy.discussRequirements) +
      "</a></div>";
  else if (b.type === "comparison") {
    // S35 acceptance fix: no buying-note columns/cells, and no empty table.
    const table = publicTable(b.table);
    content = table.rows.length
      ? '<div class="table-scroll"><table><caption>' +
        e(b.heading) +
        "</caption><thead><tr>" +
        table.columns
          .map((v) => '<th scope="col">' + e(v) + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        table.rows
          .map(
            (r) =>
              "<tr>" + r.map((v) => "<td>" + e(v) + "</td>").join("") + "</tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : "";
  } else if (b.type === "downloads")
    content =
      '<div class="resource-grid">' +
      items
        .filter(
          (i): i is SnapshotBlockItem & { assetId: string } =>
            !!i.assetId &&
            (!!s.assets[i.assetId]?.path.endsWith(".pdf") ||
              s.assets[i.assetId]?.mime === "application/pdf"),
        )
        .map(
          (i) =>
            '<article><span class="resource-type">' +
            e(copy.pdfDocument) +
            "</span><h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            '</p><a class="text-link" download href="' +
            e(s.assets[i.assetId].path) +
            '">' +
            e(copy.downloadDocument) +
            "</a></article>",
        )
        .join("") +
      '<article><span class="resource-type">' +
      e(copy.productCatalogueTag) +
      "</span><h3>" +
      e(copy.browseCurrentRange) +
      "</h3><p>" +
      e(copy.saveCatalogueNote) +
      '</p><a class="text-link" href="/catalogue.html" download>' +
      e(copy.downloadCatalogue) +
      "</a></article></div>";
  else
    content =
      "<" +
      (b.type === "process" ? "ol" : "div") +
      ' class="' +
      (b.type === "process" ? "process-grid" : "feature-grid") +
      '">' +
      items
        .filter(
          (i) =>
            !["evidence", "case-study", "customization"].includes(b.type) ||
            i.refs?.length ||
            b.refs?.length,
        )
        .map(
          (i) =>
            "<" +
            (b.type === "process" ? "li" : "article") +
            ">" +
            (i.assetId ? picture(i.assetId, i.alt ?? "") : "") +
            "<h3>" +
            e(i.title) +
            "</h3><p>" +
            e(i.body) +
            "</p>" +
            (i.href
              ? '<a class="text-link" href="' +
                e(i.href) +
                '">' +
                e(copy.exploreDetails) +
                "</a>"
              : "") +
            "</" +
            (b.type === "process" ? "li" : "article") +
            ">",
        )
        .join("") +
      "</" +
      (b.type === "process" ? "ol" : "div") +
      ">";
  if (
    !content ||
    ([
      "evidence",
      "case-study",
      "customization",
      "metrics",
      "certifications",
      "compliance-strip",
    ].includes(b.type) &&
      !items.some((i) => i.refs?.length || b.refs?.length))
  )
    return "";
  return (
    '<section class="b2b-section block-' +
    e(b.type) +
    " layout-" +
    e(b.layout ?? "cards") +
    " tone-" +
    e(b.tone ?? "light") +
    sectionClasses(b.design) +
    '" id="block-' +
    e(b.key) +
    '">' +
    (b.type === "split" || b.type === "cta" || (options?.storefront && b.type === "editorial-feature") ? "" : heading) +
    content +
    "</section>"
  );
}

export function brandDock(s: Snapshot, p?: SnapshotPage, inline = false) {
  const ch = s.site.brandChannels;
  if (!ch) return "";
  const copy = getStorefrontCopy(s.site.language);
  const matchedProduct =
    p?.type === "product" && p.productId
      ? (s.products ?? []).find((pr) => String(pr.id) === String(p.productId))
      : undefined;
  const pageTitle = p ? String(p.title).split(/[|—–]/)[0].trim() : "";
  const canonicalHref =
    p && s.settings.canonicalBaseUrl && !/\.invalid(?:\/|$)/i.test(s.settings.canonicalBaseUrl)
      ? new URL(p.path.endsWith("/") ? p.path : p.path + "/", s.settings.canonicalBaseUrl).href
      : "";
  const contextSubject = matchedProduct
    ? `${matchedProduct.name}${matchedProduct.sku ? ` (SKU: ${matchedProduct.sku})` : ""}`
    : pageTitle || s.site.name;
  const waText = matchedProduct
    ? `Hi ${s.site.name}, I am interested in ${contextSubject}${canonicalHref ? ` (${canonicalHref})` : ""}. Could you share specifications, MOQ, and lead time?`
    : p && p.path !== "/"
      ? `Hi ${s.site.name}, I am inquiring about ${contextSubject}${canonicalHref ? ` (${canonicalHref})` : ""}. Please share your catalog and quotation.`
      : `Hi ${s.site.name}, I would like to request a B2B catalog and quotation.`;

  const actions: string[] = [];
  if (ch.whatsapp) {
    const digits = String(ch.whatsapp).replace(/[^\d]/g, "");
    if (digits.length >= 7) {
      actions.push(
        '<a class="dock-btn dock-whatsapp" href="https://wa.me/' +
          e(digits) +
          "?text=" +
          encodeURIComponent(waText) +
          '" target="_blank" rel="noopener noreferrer">' +
          e(copy.chatWhatsapp) +
          "</a>",
      );
    }
  }
  if (ch.wechat) {
    actions.push(
      '<details class="dock-wechat"><summary class="dock-btn">' +
        e(copy.wechatLabel) +
        '</summary><div class="dock-popover"><strong>' +
        e(copy.wechatLabel) +
        "</strong><code>" +
        e(ch.wechat) +
        "</code></div></details>",
    );
  }
  if (ch.phone) {
    actions.push(
      '<a class="dock-btn" href="tel:' +
        e(String(ch.phone).replace(/\s+/g, "")) +
        '">' +
        e(copy.callUs) +
        "</a>",
    );
  }
  if (ch.email) {
    actions.push(
      '<a class="dock-btn" href="mailto:' +
        e(ch.email) +
        "?subject=" +
        encodeURIComponent(`Inquiry: ${contextSubject}`) +
        '">' +
        e(copy.emailUs) +
        "</a>",
    );
  }
  if (!actions.length) return "";
  return (
    (inline ? '<aside class="sf-direct" aria-label="' : '<aside class="brand-dock" aria-label="') +
    e(copy.quickContact) +
    '">' +
    actions.join("") +
    "</aside>"
  );
}

export function catalogueHtml(s: Snapshot) {
  const copy = getStorefrontCopy(s.site.language);
  return (
    '<!DOCTYPE html><html lang="' +
    e(copy.lang) +
    '" dir="' +
    e(copy.dir) +
    '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    e(s.site.name + " " + copy.catalogueTitleSuffix) +
    '</title><meta name="description" content="' +
    e(copy.catalogueSubtitle) +
    '"><link rel="stylesheet" href="/assets/site.css"></head><body class="b2b-site"><main><header class="catalogue-header"><h1>' +
    e(s.site.name + " " + copy.catalogueTitleSuffix) +
    "</h1><p>" +
    e(copy.catalogueSubtitle) +
    "</p></header>" +
    s.pages
      .filter((p) => p.type === "product")
      .map(
        (p) =>
          '<article class="catalogue-product"><h2><a href="' +
          e(new URL(p.path, s.settings.canonicalBaseUrl).href) +
          '">' +
          e(p.title.split("|")[0]) +
          "</a></h2><p>" +
          e(
            p.presentation?.summary
              ? cardSummary(p)
              : intactSentences(p.metaDescription ?? ""),
          ) +
          "</p>" +
          p.blocks
            .filter((b) => b.type === "specs" && b.table?.rows.length)
            .map(
              (b): PublicTable => publicTable(b.table, pageTitles(s, p)),
            )
            .filter((table: PublicTable) => table.rows.length > 0)
            .map(
              (table: PublicTable) =>
                "<table><caption>" +
                e(copy.confirmedSpecsCaption) +
                "</caption><tbody>" +
                table.rows
                  .map(
                    (r: string[]) =>
                      "<tr>" +
                      r.map((x: string) => "<td>" + e(x) + "</td>").join("") +
                      "</tr>",
                  )
                  .join("") +
                "</tbody></table>",
            )
            .join("") +
          "</article>",
      )
      .join("") +
    "</main></body></html>"
  );
}

export function quoteBar(s: Snapshot, p: SnapshotPage) {
  if (!s.site.buyerProfile) return "";
  const copy = getStorefrontCopy(s.site.language);
  return (
    '<aside class="quote-bar" hidden aria-label="' +
    e(copy.inquiryShortlist) +
    '"><a href="#inquiry">' +
    e(copy.inquiryList) +
    ' <span data-quote-count>0</span></a><span data-quote-status role="status"></span>' +
    (p.productId
      ? '<button type="button" data-quote-add="' +
        e(p.productId) +
        '">' +
        e(copy.addThisProduct) +
        "</button>"
      : "") +
    '<button type="button" data-quote-review>' +
    e(copy.reviewInquiry) +
    '</button><button type="button" data-quote-clear>' +
    e(copy.clearList) +
    "</button></aside>"
  );
}
