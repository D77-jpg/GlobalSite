import { createHash } from "node:crypto";
import { z } from "zod";
import {
  confirmedTerms,
  productPdf,
  productSections,
  editorialSections,
  productGallery,
} from "./storefront-inner.service";
import { sectionClasses, needsEditorialLayout } from "./section-design.service";
import { composition as compositionSchema } from "../validators/sites.validator";
import {
  compileBespokePage,
  type BespokeDesignSystem,
  type BespokeSource,
} from "./bespoke-compiler.service";
import {
  creativeDesignSchema,
  compileEditorialLayout,
  type CreativeDesign,
} from "./creative-compiler.service";
import { getStorefrontCopy } from "./storefront-i18n.service";
import {
  renderB2BBlock,
  productCards,
  productGuide,
  quoteBar,
  brandDock,
  conceptNote,
  cardSummary,
  ctaTarget,
  pageTitles,
  publicTable,
  publicModelRows,
  specNote,
  pendingDetail,
  redundantSpecKeys,
} from "./b2b-template.service";
import { intactSentences } from "./copy-integrity";
import {
  canvasBlockId,
  canvasField,
  type StaticRenderOptions,
} from "./canvas-render";
import { compileBrandWordmarkSvg } from "./svg-logo-compiler.service";
import { isCoffeeStorefront, storefrontPresets, themeFor } from "./storefront-presets";
import {
  renderInquiry,
  renderConsent,
  privacyPath,
  inquiryHeadingText,
} from "./inquiry-template.service";

export const e = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export type SnapshotBlockItem = {
  title: string;
  body: string;
  assetId?: string | null;
  alt?: string;
  href?: string | null;
  refs?: Array<{ factId: string; revision: number }>;
};

export type SnapshotBlock = {
  key: string;
  type: string;
  heading?: string;
  body?: string;
  table?: { columns: string[]; rows: string[][] } | null;
  faq?: Array<{ question: string; answer: string; detail?: string }>;
  assetId?: string | null;
  alt?: string;
  refs?: Array<{ factId: string; revision: number }>;
  items?: SnapshotBlockItem[];
  design?: Record<string, unknown>;
  layout?: string;
  tone?: string;
};

export type SnapshotPage = {
  id?: string;
  nodeKey?: string;
  path: string;
  type: string;
  productId?: string | null;
  title: string;
  metaDescription?: string;
  revision?: number;
  hash?: string;
  contentValidationVersion?: string | null;
  refs?: Array<{ factId: string; revision: number }>;
  presentation?: {
    navigationLabel?: string;
    headline?: string;
    summary?: string;
    primaryActionLabel?: string;
    primaryActionTarget?: string;
    inquiryHeading?: string;
    inquiryLead?: string;
    visualStyle?: string;
    heroLayout?: string;
    density?: string;
    composition?: Record<string, unknown>;
    creative?: CreativeDesign;
  };
  bespokeSource?: BespokeSource | null;
  blocks: SnapshotBlock[];
};

export type SnapshotFact = {
  id?: string;
  _id?: unknown;
  subjectType?: string;
  subjectId?: unknown;
  type: string;
  value?: unknown;
  unit?: unknown;
  status?: string;
  revision?: number;
};

export type SnapshotSite = {
  id?: string;
  revision?: number;
  name: string;
  renderMode?: "structured" | "bespoke";
  bespokeDesignSystem?: BespokeDesignSystem | null;
  businessBrief?: string;
  templateId?: string;
  language?: string;
  storefrontTheme?: string | null;
  storefrontRecipe?: string | null;
  demoOnly?: boolean;
  brandColor?: string;
  logoId?: string | null;
  productIds?: string[];
  buyerProfile?: Record<string, unknown> | null;
  brandChannels?: {
    whatsapp?: string;
    phone?: string;
    email?: string;
    wechat?: string;
    linkedin?: string;
    youtube?: string;
  } | null;
  designDirection?: {
    visualStyle?: string;
    density?: string;
    composition?: Record<string, unknown>;
    creative?: CreativeDesign;
  } | null;
  plan?: {
    nodes?: Array<{ key: string; path: string; parentKey?: string | null; type?: string; title?: string }>;
    strategy?: {
      navigation?: Array<{ label: string; nodeKeys: string[] }>;
      productSections?: string[];
    };
  } | null;
};

export type SnapshotSettings = {
  canonicalBaseUrl: string;
  alternateSites?: Array<{
    language: string;
    canonicalBaseUrl: string;
    name?: string;
  }>;
  seoAnalytics?: {
    ogImageAssetId?: string | null;
    googleSiteVerification?: string | null;
    bingSiteVerification?: string | null;
    ga4MeasurementId?: string | null;
    gtmContainerId?: string | null;
    metaPixelId?: string | null;
    redirects?: Array<{ from: string; to: string; status?: number }>;
  };
};

export type SnapshotInquiry = {
  enabled?: boolean;
  publicId?: string;
  gatewayUrl?: string;
  privacyPath?: string;
  privacyVersion?: string;
  policyFacts?: SnapshotFact[];
};

export type Snapshot = {
  site: SnapshotSite;
  pages: SnapshotPage[];
  products?: Array<{
    id: string;
    name: string;
    sku?: string;
    category: string | null;
    summary?: string;
    description?: string;
    assetIds: string[];
  }>;
  facts: SnapshotFact[];
  settings: SnapshotSettings;
  assets: Record<
    string,
    // concept: S35 generated illustration (labelled "Illustrative" on render).
    { path: string; width: number; height: number; mime?: string; concept?: boolean; responsive?: Array<{ path: string; width: number }> }
  >;
  createdAt: string;
  inquiry?: SnapshotInquiry;
};

export const templateVersion = "b2b-site-v8";

// S65-D reads the existing pack or an explicitly opted-in S65 snapshot.
// Keep compatibility local to the renderer; no new authoring/API surface.
const storefrontComposition = compositionSchema.extend({
  headerBehavior: z.enum(["solid", "transparent-overlay"]).optional(),
  surfaceStyle: z
    .enum(["frameless", "hairline", "soft-card", "tonal-band"])
    .optional(),
  rhythmCadence: z
    .enum(["airy-gallery", "balanced-editorial", "dense-engineering"])
    .optional(),
});
export function storefrontMode(s: Snapshot, p: SnapshotPage) {
  const c = pageComposition(s, p);
  if (!c) return false;
  // A legacy pack by itself opts in only the four inner-page families.
  // Headers explicitly requesting an overlay also enhance their home page.
  return Boolean(
    c.headerBehavior ||
      c.surfaceStyle ||
      c.rhythmCadence ||
      (c.pack &&
        (c.headerStyle === "floating-glass" ||
          [
            "category",
            "product",
            "customization",
            "factory",
            "about",
            "certifications",
          ].includes(p.type))),
  );
}
// The application/ld+json data block is inert. Executable code is external only.
// Retain the existing consent-controlled integrations when explicitly configured.
function storefrontPolicy(s: Snapshot) {
  const seo = s.settings.seoAnalytics;
  const scripts = ["'self'"];
  const connections = ["'self'"];
  const pixels = ["'self'", "data:"];
  const challenge = "https://challenges.cloudflare.com";
  if (s.inquiry?.enabled) {
    scripts.push(challenge);
    if (s.inquiry.gatewayUrl && URL.canParse(s.inquiry.gatewayUrl)) {
      const gateway = new URL(s.inquiry.gatewayUrl);
      if (/^https?:$/.test(gateway.protocol)) connections.push(gateway.origin);
    }
  }
  if (seo?.ga4MeasurementId || seo?.gtmContainerId) {
    scripts.push("https://www.googletagmanager.com");
    connections.push(
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
      "https://www.googletagmanager.com",
    );
    pixels.push(
      "https://*.google-analytics.com",
      "https://www.googletagmanager.com",
    );
  }
  if (seo?.metaPixelId) {
    scripts.push("https://connect.facebook.net");
    connections.push("https://www.facebook.com");
    pixels.push("https://www.facebook.com");
  }
  const policy = [
    "default-src 'none'",
    "script-src " + scripts.join(" "),
    "style-src 'self'",
    "font-src 'self'",
    "img-src " + pixels.join(" "),
    "connect-src " + connections.join(" "),
    "frame-src " + (s.inquiry?.enabled ? challenge : "'none'"),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return (
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy.join("; ") +
    '">'
  );
}
export function storefrontBrand(s: Snapshot) {
  const color = s.site.brandColor;
  return (
    ":root{--brand:" +
    (color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#49694c") +
    "}"
  );
}

// S35: same composition resolution as renderStaticPage, exported so the builder and
// private preview only bundle an optional rendering pack when a page actually uses it.
export function pageComposition(s: Snapshot, p?: SnapshotPage | null) {
  const home = s.pages.find((v) => v.path === "/");
  const theme = themeFor(s.site);
  const parsed = storefrontComposition.safeParse(
    (theme ? storefrontPresets[theme] : undefined) ??
      s.site.designDirection?.composition ??
      home?.presentation?.composition ??
      p?.presentation?.composition,
  );
  return parsed.success ? parsed.data : null;
}

// A site has one mark and one favicon, including when inner pages carry
// their own creative palettes. Explicitly selected image assets always win.
export function siteBrandMark(s: Snapshot) {
  if (s.site.logoId) return undefined;
  return (
    s.site.bespokeDesignSystem?.brandMark ??
    s.site.designDirection?.creative?.brandMark ??
    s.pages.find((page) => page.path === "/")?.presentation?.creative?.brandMark
  );
}

export function pageCreative(
  s: Snapshot,
  p?: SnapshotPage | null,
): CreativeDesign | null {
  const home = s.pages.find((v) => v.path === "/");
  const candidate =
    p?.presentation?.creative ??
    s.site.designDirection?.creative ??
    home?.presentation?.creative;
  if (!candidate) return null;
  const parsed = creativeDesignSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
export function pageLayout(s: Snapshot, p: SnapshotPage) {
  // Existing preset/pack precedence stays unchanged. Only the new controls
  // can override the site defaults on a saved page or an unsaved draft.
  const base = pageComposition(s, p);
  const home = compositionSchema.safeParse(
    s.pages.find((v) => v.path === "/")?.presentation?.composition,
  ).data;
  const page = compositionSchema.safeParse(p.presentation?.composition).data;
  const composition = {
    pack: base?.pack,
    surfaceStyle:
      page?.surfaceStyle ?? home?.surfaceStyle ?? base?.surfaceStyle,
    headerBehavior:
      page?.headerBehavior ?? home?.headerBehavior ?? base?.headerBehavior,
    rhythmCadence:
      page?.rhythmCadence ?? home?.rhythmCadence ?? base?.rhythmCadence,
  };
  if (!needsEditorialLayout(composition, p.blocks)) return null;
  const layout = compileEditorialLayout(
    composition.rhythmCadence,
    s.site.brandColor,
    pageCreative(s, p),
  );
  return {
    css: layout.css,
    // Pack-only pages need typography but no unused editorial grids or media.
    extended: needsEditorialLayout({ ...composition, pack: undefined }, p.blocks),
    classes:
      " s65 " +
      layout.scope +
      (p.path === "/" ? " s65-home" : " s65-inner") +
      " rhythm-" +
      layout.rhythm +
      (composition?.surfaceStyle
        ? " surface-" + composition.surfaceStyle
        : "") +
      (composition?.headerBehavior
        ? " header-" + composition.headerBehavior
        : ""),
  };
}

const json = (o: unknown) => JSON.stringify(o).replace(/</g, "\\u003c");

function image(
  s: Snapshot,
  id: string,
  alt: string,
  hero = false,
  note = true,
  marker = "",
) {
  const a = s.assets[id];
  if (!a) return "";
  return (
    '<img src="' +
    e(a.path) +
    (hero && a.responsive?.length ? '" srcset="' + e([...a.responsive, { path: a.path, width: a.width }].map((entry) => entry.path + " " + entry.width + "w").join(", ")) + '" sizes="(max-width: 600px) 100vw, (max-width: 980px) 70vw, 100vw' : "") +
    '" alt="' +
    e(alt) +
    '" width="' +
    a.width +
    '" height="' +
    a.height +
    '" ' +
    (hero ? 'fetchpriority="high"' : 'loading="lazy"') +
    ' decoding="async"' + marker + '>' +
    (note ? conceptNote(s, id) : "")
  );
}

// S35: first-screen fallback for pages using a rendering pack. Only approved
// assets already present in the frozen snapshot are used. Pages with their own
// hero image are unchanged.
// S36 review fix: inner pages no longer all reuse the first product photo.
// Order: an asset already used on this page -> this page's product main image
// -> main image of a product in this category (child product pages) -> another
// product's main image that is not the home hero (stable per path) -> the home
// hero -> the first product page image (former behaviour). AI illustration
// fill (autoImages) creates the hero image block itself before rendering and
// skips pages that already have one of the first three sources.
function heroFallback(s: Snapshot, p: SnapshotPage): { assetId: string; alt: string } | null {
  const usable = (id: unknown): id is string =>
    typeof id === "string" &&
    !!s.assets[id] &&
    !s.assets[id].path.endsWith(".pdf") &&
    s.assets[id].mime !== "application/pdf";
  const pageImage = (v: SnapshotPage) => {
    const block = v.blocks.find(
      (b) => b.type === "image" && usable(b.assetId),
    );
    return block && block.assetId
      ? { assetId: block.assetId, alt: block.alt || v.title }
      : null;
  };
  const mainImage = (productId: unknown) => {
    const product = s.products?.find((x) => x.id === productId);
    const id = product?.assetIds.filter(usable).at(-1);
    return id ? { assetId: id, alt: product!.name } : null;
  };
  // 1. Assets already used on this page (split, gallery, features, cards ...).
  for (const b of p.blocks) {
    if (["downloads", "certifications"].includes(b.type)) continue;
    if (b.type !== "image" && usable(b.assetId))
      return { assetId: b.assetId, alt: b.alt || b.heading || p.title };
    const item = (b.items ?? []).find((i) => usable(i.assetId));
    if (item && item.assetId)
      return { assetId: item.assetId, alt: item.alt || item.title || b.heading || p.title };
  }
  // 2. This page's product.
  const own = p.productId ? mainImage(p.productId) : null;
  if (own) return own;
  // Never present a sibling model or site-wide campaign as a product photo.
  if (p.type === "product" && storefrontMode(s, p)) return null;
  // 3. Products in this category: child product pages by path or plan parent.
  const node = s.site.plan?.nodes?.find((n) => n.path === p.path);
  const prefix = String(p.path ?? "").replace(/\/$/, "") + "/";
  const products = s.pages.filter((v) => v.type === "product" && v !== p);
  const children = products.filter(
    (v) =>
      (prefix !== "/" && String(v.path).startsWith(prefix)) ||
      (!!node &&
        (s.site.plan?.nodes ?? []).some(
          (n) => n.path === v.path && n.parentKey === node.key,
        )),
  );
  for (const v of children) {
    const hit = mainImage(v.productId) ?? pageImage(v);
    if (hit) return hit;
  }
  // 4. Another product's main image that is not the home hero.
  const home = s.pages.find((v) => v.path === "/");
  const homeHero = home && home !== p ? pageImage(home) : null;
  const others = products
    .map((v) => mainImage(v.productId) ?? pageImage(v))
    .filter(
      (x): x is { assetId: string; alt: string } =>
        !!x && x.assetId !== homeHero?.assetId,
    );
  if (others.length) {
    let h = 0;
    for (const c of String(p.path ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return others[h % others.length];
  }
  // 5. The home hero, then the former first-product fallback.
  if (homeHero) return homeHero;
  for (const v of products) {
    const hit = mainImage(v.productId) ?? pageImage(v);
    if (hit) return hit;
  }
  return null;
}

// S36 review fix (rendering pack only): short required product sections are
// listed together as purchasing terms instead of one tall band per line.
const TERM_KEYS = new Set([
  "material",
  "application",
  "oem",
  "packaging",
  "moq",
  "samples",
  "certifications",
  "lead-time",
  "leadtime",
  "delivery",
]);
const countWords = (...parts: unknown[]) =>
  parts
    .map((x) => String(x ?? ""))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
function termBlock(b: SnapshotBlock) {
  return (
    TERM_KEYS.has(b.key) &&
    b.type === "text" &&
    !b.assetId &&
    !b.table?.rows?.length &&
    !(b.items ?? []).length &&
    !b.faq?.length &&
    !!b.body?.trim() &&
    !pendingDetail(b.body) &&
    countWords(b.body) <= 30
  );
}
// Low-word sections get tighter vertical spacing on rendering-pack pages.
function compactBlock(b: SnapshotBlock) {
  return (
    !["product-grid", "category-grid", "gallery", "showcase", "comparison", "specs", "downloads", "metrics", "image"].includes(b.type) &&
    !b.assetId &&
    !b.table?.rows?.length &&
    !b.faq?.length &&
    !(b.items ?? []).some((i) => i.assetId) &&
    countWords(
      b.heading,
      b.body,
      ...(b.items ?? []).flatMap((i) => [i.title, i.body]),
    ) < 40
  );
}
const plainHeading = (x: unknown) =>
  String(x ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function section(
  s: Snapshot,
  b: SnapshotBlock,
  p: SnapshotPage,
  pack: boolean,
  options?: StaticRenderOptions,
) {
  const rich = renderB2BBlock(s, p, b, options);
  if (rich !== null) return rich;
  const copy = getStorefrontCopy(s.site.language);
  let html = "";
  if (b.type === "image" && b.assetId) html = image(s, b.assetId, b.alt ?? "", false, true, canvasField(options, `block:${b.key}:image`));
  else if (b.type === "specs" && b.table) {
    // S35 acceptance fix: buying-note columns/cells and Model/Name rows that
    // repeat this page's product title are not part of the public table.
    const table = publicTable(b.table, p ? pageTitles(s, p) : []);
    if (!table.rows.length) return "";
    html =
      '<div class="table-scroll"><table><caption>' +
      e(b.heading || copy.specifications) +
      "</caption><thead><tr>" +
      table.columns
        .map((c) => '<th scope="col">' + e(c) + "</th>")
        .join("") +
      "</tr></thead><tbody>" +
      table.rows
        .map(
          (r) =>
            "<tr>" + r.map((c) => "<td>" + e(c) + "</td>").join("") + "</tr>",
        )
        .join("") +
      "</tbody></table></div>";
  } else if (b.type === "faq") {
    // S37 §1.3: skip empty FAQ blocks so no heading-only section is rendered.
    if (!b.faq?.length) return "";
    const mobileFaq = pack && b.faq.length > 4;
    html = b.faq
      .map(
        (f, index) =>
          (mobileFaq && index === 0 ? "<details data-mobile-faq>" : "<details>") +
          "<summary>" +
          e(f.question) +
          "</summary><p>" +
          e(f.answer) +
          "</p>" +
          (f.detail ? "<p>" + e(f.detail) + "</p>" : "") +
          "</details>",
      )
      .join("");
  } else
    html =
      "<p" +
      canvasField(options, `block:${b.key}:body`) +
      ">" +
      e(b.body).replace(/\n/g, "<br>") +
      "</p>";
  return (
    '<section class="section section-' +
    e(b.key) +
    sectionClasses(b.design) +
    '" id="block-' +
    e(b.key) +
    '"><h2' +
    canvasField(options, `block:${b.key}:heading`) +
    ">" +
    e(b.heading || copy.detailsHeading) +
    "</h2>" +
    html +
    "</section>"
  );
}

function fact(s: Snapshot, type: string) {
  const val = s.facts.find(
    (f) =>
      f.subjectType === "organization" && f.status !== "candidate" &&
      (f.type === type ||
        f.type === "company." + type ||
        (type === "foundedYear" && f.type === "company.founded")),
  )?.value;
  return val != null ? String(val) : undefined;
}

function humanizeFactKey(rawKey: string): string {
  const leaf = rawKey.split(".").pop() || rawKey;
  const spaced = leaf
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();
  if (!spaced) return rawKey;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// S49-1: Extract a clean, complete phrase from a confirmed fact for the trust bar
// without ever appending mid-sentence "..." ellipsis truncation.
function compactTrustValue(raw: unknown): string {
  let text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  // Prefer the leading complete clause before a semicolon or sentence break
  const semi = text.split(/\s*[;；]\s*/)[0]?.trim();
  if (semi && semi.length >= 10) text = semi;
  const firstSentence = text.split(/(?<=[.。!?])\s+/)[0]?.replace(/[.。]$/, "").trim();
  if (firstSentence && firstSentence.length >= 10) text = firstSentence;
  // If still long (> 50 chars), trim trailing prepositional qualifiers at a natural phrase boundary
  if (text.length > 50) {
    const trimmed = text
      .replace(/\s+(?:across|with|including|covering|supported by|backed by|using|via)\b.*$/i, "")
      .replace(/[,，]\s*$/, "")
      .trim();
    if (trimmed.length >= 12) text = trimmed;
  }
  if (text.length > 56) {
    const leadClause = text.split(/\s*[,，]\s*/)[0]?.trim();
    if (leadClause && leadClause.length >= 12) text = leadClause;
  }
  return text;
}

function compactFactValue(raw: unknown, maxLen = 84): string {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text || text.length <= maxLen) return text;
  const sentence = text.match(/^[^.;!?]{18,82}[.;]?/)?.[0];
  if (sentence && sentence.length <= maxLen) return sentence.replace(/[.;]$/, "").trim();
  return text.slice(0, maxLen - 1).replace(/\s+\S*$/, "").trim() + "…";
}

// S49-1: Zero-hallucination flagship verified proof strip rendered directly under homepage hero
// strictly from confirmed organization facts (never fabricates digits or standards).
function flagshipTrustBar(s: Snapshot) {
  const orgFacts = (s.facts ?? []).filter(
    (f) =>
      f.subjectType === "organization" &&
      f.status !== "candidate" &&
      f.status !== "rejected" &&
      f.value != null &&
      String(f.value).trim().length > 0 &&
      !/(?:email|phone|whatsapp|wechat|address|street|zip|postal|website|url|domain|note|private|internal)/i.test(
        f.type,
      ),
  );
  if (orgFacts.length < 2) return "";
  const isZh = (s.site.language ?? "en").startsWith("zh");
  const buckets: Array<{
    re: RegExp;
    labelEn: string;
    labelZh: string;
  }> = [
    { re: /(?:certif|standard|compliance|iso\b)/i, labelEn: "Certifications", labelZh: "认证标准" },
    { re: /(?:capacity|output|production|machin|facility|factory)/i, labelEn: "Annual Capacity", labelZh: "年产能" },
    { re: /(?:lead.?time|delivery|sample|dispatch|turnaround)/i, labelEn: "Standard Lead Time", labelZh: "常规交期" },
    { re: /(?:moq|minimum)/i, labelEn: "MOQ & Samples", labelZh: "起订与打样" },
    { re: /(?:quality|test|inspect|traceab|warranty)/i, labelEn: "Quality Control", labelZh: "质检体系" },
    { re: /(?:founded|established|experience|year)/i, labelEn: "Established", labelZh: "建厂资历" },
  ];
  const picked: Array<{ label: string; value: string }> = [];
  const usedIds = new Set<string>();
  for (const b of buckets) {
    if (picked.length >= 4) break;
    const hit = orgFacts.find((f) => {
      const fid = String(f.id ?? f._id ?? f.type);
      return !usedIds.has(fid) && b.re.test(f.type);
    });
    if (hit) {
      usedIds.add(String(hit.id ?? hit._id ?? hit.type));
      const val = compactTrustValue(
        hit.unit ? `${String(hit.value).trim()} ${String(hit.unit).trim()}` : hit.value,
      );
      if (val) picked.push({ label: isZh ? b.labelZh : b.labelEn, value: val });
    }
  }
  if (picked.length < 2) return "";
  return (
    '<section class="b2b-section flagship-trust-bar" aria-label="' +
    e(isZh ? "已核实工厂实力与标准" : "Verified manufacturing credentials") +
    '"><dl class="flagship-trust-grid">' +
    picked
      .map(
        (item) =>
          '<div class="flagship-trust-item"><dt>' +
          e(item.label) +
          "</dt><dd>" +
          e(item.value) +
          "</dd></div>",
      )
      .join("") +
    "</dl></section>"
  );
}

// S49-1: Zero-hallucination flagship series comparison matrix built strictly from confirmed product facts.
function flagshipComparisonMatrix(
  s: Snapshot,
  p: SnapshotPage,
  copy: ReturnType<typeof getStorefrontCopy>,
) {
  if ((s.products?.length ?? 0) < 2) return "";
  if (p.blocks.some((b) => b.type === "comparison" && b.table?.rows?.length)) {
    return "";
  }
  const prodPages = new Map<string, SnapshotPage>();
  for (const pg of s.pages) {
    if (pg.type === "product" && pg.productId) {
      prodPages.set(String(pg.productId), pg);
    }
  }
  const rows: Array<{
    productId: string;
    name: string;
    category: string;
    href: string | null;
    specs: Map<string, string>;
  }> = [];
  const colCounts = new Map<string, number>();

  for (const prod of s.products ?? []) {
    const pFacts = (s.facts ?? []).filter(
      (f) =>
        f.subjectType === "product" &&
        String(f.subjectId ?? "") === String(prod.id) &&
        f.status !== "candidate" &&
        f.status !== "rejected" &&
        f.value != null &&
        String(f.value).trim().length > 0 &&
        !/(?:note|private|internal|sku|name|title|summary|description)/i.test(f.type),
    );
    if (!pFacts.length) continue;
    const specs = new Map<string, string>();
    for (const f of pFacts) {
      const colKey = humanizeFactKey(f.type);
      if (specs.has(colKey)) continue;
      const val = compactFactValue(
        f.unit ? `${String(f.value).trim()} ${String(f.unit).trim()}` : f.value,
        72,
      );
      if (!val) continue;
      specs.set(colKey, val);
      colCounts.set(colKey, (colCounts.get(colKey) ?? 0) + 1);
    }
    if (!specs.size) continue;
    const pg = prodPages.get(String(prod.id));
    rows.push({
      productId: String(prod.id),
      name: prod.name,
      category: prod.category ?? "",
      href: pg?.path ?? null,
      specs,
    });
  }
  if (rows.length < 2) return "";

  const cols = [...colCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([k]) => k);
  if (!cols.length) return "";

  const isZh = (s.site.language ?? "en").startsWith("zh");
  const kicker = isZh ? "系列参数对照" : "Series specification matrix";
  const heading = isZh ? "全系核心参数一览" : "Compare models side by side";
  const lead = isZh
    ? "基于已核实的工程与产品参数整理，点击型号查看完整技术资料或直接加入询盘。"
    : "Verified parameters across the product range. Open any model for full specifications or add directly to your inquiry.";
  const modelCol = isZh ? "产品型号" : "Model";
  const actionCol = isZh ? "操作" : "Action";

  return (
    '<section class="b2b-section flagship-compare-matrix" id="series-comparison">' +
    '<div class="flagship-compare-head"><div><p class="section-kicker">' +
    e(kicker) +
    "</p><h2>" +
    e(heading) +
    '</h2></div><p class="section-lead">' +
    e(lead) +
    "</p></div>" +
    '<div class="table-scroll"><table class="flagship-compare-table"><caption>' +
    e(heading) +
    '</caption><thead><tr><th scope="col">' +
    e(modelCol) +
    "</th>" +
    cols.map((c) => '<th scope="col">' + e(c) + "</th>").join("") +
    '<th scope="col">' +
    e(actionCol) +
    "</th></tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          '<tr><th scope="row"><div class="flagship-compare-model">' +
          (r.href
            ? '<a href="' + e(r.href) + '">' + e(r.name) + "</a>"
            : "<span>" + e(r.name) + "</span>") +
          (r.category ? "<small>" + e(r.category) + "</small>" : "") +
          "</div></th>" +
          cols
            .map((c) => "<td>" + e(r.specs.get(c) ?? "—") + "</td>")
            .join("") +
          '<td><div class="flagship-compare-actions">' +
          (r.href
            ? '<a class="text-link" href="' +
              e(r.href) +
              '">' +
              e(copy.viewDetails) +
              "</a>"
            : "") +
          '<button type="button" class="quote-add" data-quote-add="' +
          e(r.productId) +
          '">' +
          e(copy.addToInquiry) +
          "</button></div></td></tr>",
      )
      .join("") +
    "</tbody></table></div></section>"
  );
}

export function renderStaticPage(
  s: Snapshot,
  p: SnapshotPage,
  options?: StaticRenderOptions & { structuredData?: (file: string, data: string) => void },
) {
  if (s.site.renderMode === "bespoke" && p.bespokeSource) {
    return compileBespokePage(s, p, options).html;
  }
  const copy = getStorefrontCopy(s.site.language);
  const canonical = new URL(
    p.path.endsWith("/") ? p.path : p.path + "/",
    s.settings.canonicalBaseUrl,
  ).href;
  const org: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: fact(s, "name") || s.site.name,
    url: s.settings.canonicalBaseUrl,
  };
  const email = fact(s, "email") || s.site.brandChannels?.email;
  if (email) org.email = email;
  const phone = fact(s, "phone") || s.site.brandChannels?.phone;
  if (phone) {
    org.contactPoint = [
      {
        "@type": "ContactPoint",
        contactType: "sales",
        telephone: phone,
        ...(email ? { email } : {}),
      },
    ];
  }
  const sameAs = [
    s.site.brandChannels?.linkedin,
    s.site.brandChannels?.youtube,
  ].filter(Boolean);
  if (sameAs.length) org.sameAs = sameAs;
  const founded = fact(s, "foundedYear");
  if (founded && /^\d{4}$/.test(founded)) org.foundingDate = founded;
  const address = fact(s, "address");
  if (address) org.address = address;
  const schema: Array<Record<string, unknown>> = [
    org,
    ...(p.path === "/"
      ? [
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: s.site.name,
            url: s.settings.canonicalBaseUrl,
            inLanguage: copy.lang,
          },
        ]
      : []),
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: s.site.name,
          item: s.settings.canonicalBaseUrl,
        },
        ...(p.path !== "/"
          ? [
              {
                "@type": "ListItem",
                position: 2,
                name: p.title,
                item: canonical,
              },
            ]
          : []),
      ],
    },
  ];
  const faqs = p.blocks
    .filter((b) => b.type === "faq")
    .flatMap((b) => b.faq ?? []);
  if (faqs.length)
    schema.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: f.answer + (f.detail ? " " + f.detail : ""),
        },
      })),
    });
  if (p.type === "product") {
    const matchedProd = p.productId
      ? (s.products ?? []).find((pr) => String(pr.id) === String(p.productId))
      : undefined;
    // JSON-LD is public too. A placeholder can preserve a table's layout but
    // must never be represented to search engines as a product attribute.
    const productTitles = pageTitles(s, p);
    const specProps = p.blocks
      .filter((b) => (b.type === "specs" || b.type === "spec-matrix") && b.table)
      .flatMap((b) =>
        publicTable(b.table, productTitles).rows
          .filter(([name, value]) => name?.trim() && !specNote(value))
          .slice(0, 10)
          .map(([name, value]) => ({ "@type": "PropertyValue", name, value })),
      );
    schema.push({
      "@context": "https://schema.org",
      "@type": "Product",
      name: matchedProd?.name || p.title,
      ...(matchedProd?.sku ? { sku: matchedProd.sku } : {}),
      ...(matchedProd?.category ? { category: matchedProd.category } : {}),
      brand: { "@type": "Brand", name: s.site.name },
      description: p.metaDescription,
      url: canonical,
      ...(specProps.length ? { additionalProperty: specProps } : {}),
      image: p.blocks
        .filter((b) => b.type === "image" && b.assetId && s.assets[b.assetId])
        .map(
          (b) =>
            new URL(s.assets[b.assetId!].path, s.settings.canonicalBaseUrl).href,
        ),
    });
  }
  const firstImage = p.blocks.find(
      (b) => b.type === "image" && b.assetId && s.assets[b.assetId],
    ),
    home = s.pages.find((v) => v.path === "/"),
    presentation = p.presentation ?? {},
    fallbackVisual =
      !firstImage && pageComposition(s, p)?.pack ? heroFallback(s, p) : null,
    logoAsset: Snapshot["assets"][string] | undefined = s.site.logoId
      ? s.assets[s.site.logoId]
      : undefined,
    style =
      s.site.designDirection?.visualStyle ??
      presentation.visualStyle ??
      home?.presentation?.visualStyle ??
      (s.site.templateId === "packaging-bags"
        ? "organic"
        : s.site.templateId === "machinery"
          ? "industrial"
          : "minimal"),
    layout =
      presentation.heroLayout ??
      (firstImage || fallbackVisual ? "split" : "stacked");
  const composition = pageComposition(s, p);
  const theme = themeFor(s.site);
  const coffee = isCoffeeStorefront(s.site);
  const privateDemo = !!s.site.demoOnly;
  const enhanced = storefrontMode(s, p);
  const detail = enhanced && p.type === "product";
  const category = enhanced && p.type === "category";
  const editorial =
    enhanced &&
    ["factory", "customization", "about", "certifications"].includes(p.type);
  if (enhanced) options = { ...options, storefront: true };
  const interactive =
    enhanced && !privateDemo && !options?.canvas && !options?.preview;
  const cleanTitle = (v: SnapshotPage) => String(v.title).split(/[|—–]/)[0].trim();
  const label = (v: SnapshotPage) =>
    v.presentation?.navigationLabel ??
    copy.navDefaults[v.type] ??
    cleanTitle(v);
  const categories = s.pages.filter((v) => v.type === "category");
  const products = s.pages.filter((v) => v.type === "product");
  const buyingPages = [
    "customization",
    "resources",
    "solution",
    "factory",
    "about",
    "faq",
  ]
    .map((type) => s.pages.find((v) => v.type === type))
    .filter((v): v is SnapshotPage => !!v);
  const contact = s.pages.find((v) => v.type === "contact");
  const link = (path: string, text: string, visual = "") =>
    '<a href="' +
    e(path) +
    '"' +
    (p.path === path ? ' aria-current="page"' : "") +
    ">" +
    visual +
    "<span>" +
    e(text) +
    "</span></a>";
  const catalogueRoot = coffee ? categories.find((entry) => entry.path === "/products") : undefined;
  const catalogueLink = privateDemo
    ? (catalogueRoot ? link(catalogueRoot.path, copy.viewFullCatalogue) : "")
    : link("/catalogue.html", copy.viewFullCatalogue);
  const ranges = categories.length > 1 ? categories : products;
  const rangeLinks = ranges
    .slice(0, 6)
    .map((v) => {
      const artwork = v.blocks.find(
        (block) => block.type === "image" && block.assetId && s.assets[block.assetId],
      );
      return link(
        v.path,
        label(v),
        artwork && artwork.assetId
          ? '<span aria-hidden="true">' +
              image(s, artwork.assetId, artwork.alt || label(v)) +
              "</span>"
          : "",
      );
    })
    .join("");
  const rangeMenu =
    '<details class="range-menu"' +
    (composition?.pack ? ' name="site-nav"' : "") +
    "><summary>" +
    e(copy.products) +
    '</summary><div class="range-panel"><div class="range-index">' +
    catalogueLink +
    (categories.length === 1
      ? link(categories[0].path, label(categories[0]))
      : "") +
    '</div><div class="range-tiles">' +
    rangeLinks +
    "</div></div></details>";
  const buyingLinks = buyingPages.map((v) => link(v.path, label(v)));
  for (const [type, title] of [
    ["process", copy.howToOrder],
    ["faq", copy.buyerFaqs],
  ]) {
    const block = home?.blocks.find(
      (v) =>
        v.type === type && (type === "faq" ? v.faq?.length : v.items?.length),
    );
    if (block && !buyingPages.some((v) => v.type === type)) {
      buyingLinks.push(link("/#block-" + block.key, title));
    }
  }
  const legacyLinks = ["category", "about", "faq", "contact"]
    .map((type) => s.pages.find((v) => v.type === type))
    .filter((v): v is SnapshotPage => !!v)
    .map((v) => link(v.path, label(v)))
    .join("");
  const destinations =
    buyingLinks.slice(0, contact ? 3 : 4).join("") +
    (contact ? link(contact.path, label(contact)) : "");
  const group = (title: string, rows: SnapshotPage[], extra = "") => {
    if (!rows.length) return "";
    if (rows.length === 1 && !extra) return link(rows[0].path, label(rows[0]));
    return (
      '<details class="range-menu"' +
      (composition?.pack ? ' name="site-nav"' : "") +
      "><summary>" +
      e(title) +
      '</summary><div class="buyer-menu">' +
      extra +
      rows.map((v) => link(v.path, label(v))).join("") +
      "</div></details>"
    );
  };
  const composedNav = composition
    ? [
        group(
          composition.navigation === "capabilities"
            ? copy.capabilities
            : copy.products,
          categories.length ? categories : products,
          catalogueLink,
        ),
        group(
          copy.solutions,
          s.pages.filter((v) => ["solution", "customization"].includes(v.type)),
        ),
        group(
          copy.company,
          s.pages.filter((v) =>
            ["about", "factory", "certifications"].includes(v.type),
          ),
        ),
        group(
          copy.resources,
          s.pages.filter((v) => ["resources", "faq"].includes(v.type)),
        ),
        contact ? link(contact.path, label(contact)) : "",
      ].join("")
    : "";
  const strategyNav = s.site.plan?.strategy?.navigation
    ?.map((g) => {
      const rows = g.nodeKeys
        .map((key) => {
          const node = s.site.plan?.nodes?.find((n) => n.key === key);
          return node ? s.pages.find((v) => v.path === node.path) : undefined;
        })
        .filter((v): v is SnapshotPage => !!v);
      return rows.length === 1
        ? link(rows[0].path, g.label)
        : group(g.label, rows);
    })
    .join("");
  const nav =
    strategyNav ||
    (composition
      ? composedNav
      : s.site.buyerProfile
        ? rangeMenu + destinations
        : legacyLinks);
  const footerNav = composition
    ? s.pages
        .filter((v) => v.type !== "product" && v.type !== "home")
        .map((v) => link(v.path, label(v)))
        .join("") + catalogueLink
    : s.site.buyerProfile
      ? catalogueLink + destinations
      : legacyLinks;

  const catalog = catalogueRoot ?? s.pages.find((v) => v.type === "category");
  const collectionHref =
    p.path === "/" && p.blocks.some((b) => b.type === "category-grid")
      ? "#block-" + p.blocks.find((b) => b.type === "category-grid")!.key
      : p.path === "/" && products.length
        ? "#collection"
        : (catalog?.path ?? "/");
  const about = s.pages.find((v) => v.type === "about");
  const grid =
    (category || ["/", catalog?.path].includes(p.path)) &&
    products.length &&
    !p.blocks.some(
      (b) =>
        b.type === "product-grid" ||
        (!category && (composition || s.site.plan?.strategy) && b.type === "category-grid"),
    ) &&
    !(
      p.path === "/" &&
      composition?.navigation === "capabilities" &&
      products.length <= 1 &&
      p.blocks.some(
        (b) =>
          b.type === "features" && (b.items ?? []).some((item) => !!item.href),
      )
    )
      ? s.site.buyerProfile || category
        ? productCards(s, p, undefined, options)
        : '<section class="collection section" id="collection"><div class="section-heading"><div><p class="section-kicker">' +
          e(copy.collectionKicker) +
          "</p><h2>" +
          e(copy.collectionHeading) +
          "</h2></div>" +
          (catalog && p.path !== catalog.path
            ? '<a class="text-link" href="' +
              e(catalog.path) +
              '">' +
              e(copy.viewCollection) +
              "</a>"
            : "") +
          '</div><div class="product-grid">' +
          products
            .map((v) => {
              const product = s.products?.find(
                (product) => product.id === v.productId,
              );
              const assetId = product?.assetIds
                .filter((id) => s.assets[id])
                .at(-1);
              const b = v.blocks.find(
                (b) => b.type === "image" && b.assetId && s.assets[b.assetId],
              );
              const visual = assetId
                ? image(s, assetId, cleanTitle(v) + " collection image")
                : b && b.assetId
                  ? image(s, b.assetId, b.alt ?? "")
                  : "";
              return (
                '<article class="product-card">' +
                (visual
                  ? '<a class="product-visual" href="' +
                    e(v.path) +
                    '" tabindex="-1" aria-hidden="true">' +
                    visual +
                    "</a>"
                  : "") +
                '<div class="product-copy"><h3><a href="' +
                e(v.path) +
                '">' +
                e(v.presentation?.navigationLabel ?? cleanTitle(v)) +
                "</a></h3>" +
                (cardSummary(v) ? "<p>" + e(cardSummary(v)) + "</p>" : "") +
                '<a class="text-link" href="' +
                e(v.path) +
                '">' +
                e(copy.exploreProduct) +
                '<span aria-hidden="true"> ↗</span></a></div></article>'
              );
            })
            .join("") +
          "</div></section>"
      : "";
  // S35 acceptance fix: a spec table with no public value rows (only buying
  // notes, placeholders or a repeated model row) joins the "information on
  // request" summary instead of rendering an empty table.
  const titles = pageTitles(s, p);
  const emptySpecs = (b: SnapshotBlock) =>
    b.type === "specs" &&
    !!b.table &&
    !publicTable(b.table, titles).rows.length;
  const pending = (b: SnapshotBlock) =>
    emptySpecs(b) ||
    (/^(Contact our team for confirmed details\.|Details available on request\.|Information to be confirmed\.|Not yet confirmed\.?)$/i.test(
      b.body?.trim() ?? "",
    ) &&
      !b.faq?.length &&
      !b.items?.length &&
      !["product-grid", "category-grid", "downloads", "cta"].includes(b.type) &&
      (!b.table || !b.table.rows?.length));
  const pendingBlocks = p.blocks.filter(pending);
  const detailRequest = pendingBlocks.length
    ? '<section class="section information-request"><details><summary>' +
      e(copy.infoOnRequest) +
      "</summary><p>" +
      e(copy.infoOnRequestNote) +
      "</p><ul>" +
      pendingBlocks
        .map(
          (b) =>
            '<li id="block-' +
            e(b.key) +
            '">' +
            e(b.heading || copy.detailsHeading) +
            "</li>",
        )
        .join("") +
      "</ul></details></section>"
    : "";
  const inquiryHtml = renderInquiry(s, p, { compact: coffee });
  // S36 review fix: rendering-pack pages merge short purchasing sections, drop
  // spec tables repeating the first one and tighten low-word sections.
  const pack = !!composition?.pack;
  const redundant = pack ? redundantSpecKeys(s, p) : new Set<string>();
  const termCandidates =
    pack && p.type === "product"
      ? p.blocks.filter(
          (b) => b !== firstImage && !pending(b) && termBlock(b),
        )
      : [];
  const terms = termCandidates.length >= 2 ? termCandidates : [];
  const rendered: Array<{ block: SnapshotBlock; html: string }> = p.blocks
    .filter((b) => b !== firstImage && !pending(b) && !terms.includes(b))
    .map((b) => {
      if (redundant.has(b.key)) return { block: b, html: "" };
      const html = section(s, b, p, pack, options);
      return {
        block: b,
        html:
          pack && html && compactBlock(b)
            ? html.replace(/^<section class="/, '<section class="section-compact ')
            : html,
      };
    });
  if (terms.length) {
    const termsHtml =
      '<section class="section section-terms" id="purchasing-terms"><h2>' +
      e(copy.purchasingTerms) +
      '</h2><dl class="terms-list">' +
      terms
        .map(
          (b) =>
            '<div id="block-' +
            e(b.key) +
            '"><dt' +
            canvasField(options, `block:${b.key}:heading`) +
            ">" +
            e(b.heading || copy.detailsHeading) +
            "</dt><dd" +
            canvasField(options, `block:${b.key}:body`) +
            ">" +
            e(b.body).replace(/\n/g, "<br>") +
            "</dd></div>",
        )
        .join("") +
      "</dl></section>";
    const at = rendered.findIndex((r) => r.block.type === "cta" && r.html);
    const entry = { block: { key: "purchasing-terms", type: "terms" }, html: termsHtml };
    if (at < 0) rendered.push(entry);
    else rendered.splice(at, 0, entry);
  }
  // S35 acceptance fix: a closing cta band that leads to the inquiry section
  // directly below it repeats that section; the inquiry section keeps the action.
  const closing = [...rendered].reverse().find((r) => r.html);
  const inquiryAnchor = (href: string) => {
    const [path, fragment] = href.split("#");
    return (
      fragment === "inquiry" &&
      (!path || path.replace(/\/$/, "") === p.path.replace(/\/$/, ""))
    );
  };
  if (
    closing &&
    closing.block.type === "cta" &&
    !detailRequest &&
    inquiryHtml.includes('id="inquiry"') &&
    inquiryAnchor(String(ctaTarget(closing.block)))
  )
    closing.html = "";
  // S36 review fix (rendering pack): a cta anywhere on the page that leads to
  // this page's inquiry section under the same heading repeats that section.
  if (pack && inquiryHtml.includes('id="inquiry"')) {
    const inquiryTitle = plainHeading(inquiryHeadingText(s, p));
    for (const r of rendered)
      if (
        r.html &&
        r.block.type === "cta" &&
        inquiryAnchor(String(ctaTarget(r.block))) &&
        !!inquiryTitle &&
        plainHeading(r.block.heading) === inquiryTitle
      )
        r.html = "";
  }
  const termsSummary = detail ? confirmedTerms(s, p) : "";
  const sheet = detail ? productPdf(s, p) : "";
  const blocksHtml = detail
    ? productSections(
        s,
        rendered,
        rendered.some((r) => r.block.type === "downloads" && r.html)
          ? ""
          : sheet,
        termsSummary,
      )
    : editorial
      ? editorialSections(s, p, rendered)
      : rendered.map((r) => r.html).join("");
  // S35 B2: the selected (uploaded or generated) logo, else a deterministic
  // SVG wordmark of the exact site name instead of the former initial letter.
  const markStyle =
    composition?.typography === "technical" &&
    (composition.palette === "obsidian" || composition.palette === "graphite")
      ? "precision"
      : composition?.typography === "technical" ||
          composition?.typography === "geometric"
        ? "engineering"
        : composition?.typography === "editorial" ||
            composition?.typography === "luxury"
          ? "atelier"
          : "default";
  const brandMark = siteBrandMark(s);
  const wideLockup =
    !!logoAsset &&
    logoAsset.width > 0 &&
    logoAsset.height > 0 &&
    logoAsset.width / logoAsset.height >= 1.6;
  const brand =
    '<a class="brand' +
    (wideLockup ? " brand-lockup" : "") +
    '" href="/">' +
    (logoAsset && s.site.logoId
      ? image(s, s.site.logoId, s.site.name + " logo", false, false) +
        "<span" +
        (wideLockup ? ' class="sr-only"' : "") +
        ">" +
        e(s.site.name) +
        "</span>"
      : compileBrandWordmarkSvg(s.site.name, brandMark, { style: markStyle })) +
    "</a>";
  const heading = presentation.headline ?? cleanTitle(p);
  // S35 acceptance fix: never show a lead sentence whose figures were cut out.
  const lead =
    presentation.summary != null
      ? cardSummary(p)
      : intactSentences(p.metaDescription ?? "");
  const flagship = composition?.pack === "flagship";
  // S39c Flagship V3: PDP above-the-fold confirmed quick-specs & studio gallery thumbs.
  const pdpSpecBlock =
    detail
      ? p.blocks.find(
          (b) =>
            (b.type === "specs" || b.type === "spec-matrix") &&
            b.table && publicModelRows(b, titles).length > 0,
        )
      : undefined;
  const pdpQuickRows = pdpSpecBlock
    ? publicModelRows(pdpSpecBlock, titles).slice(0, 4)
    : [];
  const pdpQuickSpecs = pdpQuickRows.length
    ? '<dl class="pdp-hero-specs">' +
      pdpQuickRows
        .map(
          (row) =>
            "<div><dt>" +
            e(row[0] ?? "") +
            "</dt><dd>" +
            e(row[1] ?? "") +
            "</dd></div>",
        )
        .join("") +
      "</dl>"
    : "";
  const heroPrimaryAsset = firstImage?.assetId
    ? { assetId: firstImage.assetId, alt: firstImage.alt ?? heading }
    : fallbackVisual;
  const gallery = detail
    ? productGallery(s, p, heroPrimaryAsset, heading, options, conceptNote)
    : "";
  // S51 Step 2: Modular Hero Genome extras — strictly derived from existing
  // verified page blocks & assets (never invents metrics or images).
  const genomeKpis =
    layout === "asymmetric-data" || layout === "spec-rail"
      ? (() => {
          const items: Array<{ label: string; value: string }> = [];
          const specBlk = p.blocks.find(
            (b) =>
              (b.type === "specs" || b.type === "spec-matrix") &&
              b.table &&
              publicTable(b.table, titles).rows.length > 0,
          );
          if (specBlk?.table) {
            for (const row of publicTable(specBlk.table, titles).rows.slice(0, 4)) {
              if (row[0] && row[1]) items.push({ label: row[0], value: row[1] });
            }
          }
          if (items.length < 3) {
            const metricBlk = p.blocks.find(
              (b) =>
                (b.type === "metrics" ||
                  b.type === "compliance-strip" ||
                  b.type === "trust-dossier") &&
                (b.items ?? []).length > 0,
            );
            for (const it of (metricBlk?.items ?? []).slice(0, 4 - items.length)) {
              if (it.title) {
                items.push({
                  label: it.title,
                  value: (it.body || "").slice(0, 72),
                });
              }
            }
          }
          return items.slice(0, layout === "spec-rail" ? 4 : 3);
        })()
      : [];
  const genomeKpiHtml = genomeKpis.length
    ? '<dl class="hero-genome-data">' +
      genomeKpis
        .map(
          (row) =>
            '<div class="hero-genome-datum"><dt>' +
            e(row.label) +
            "</dt><dd>" +
            e(row.value) +
            "</dd></div>",
        )
        .join("") +
      "</dl>"
    : "";
  const collageSecondaryAsset =
    layout === "dual-collage"
      ? (() => {
          const primaryId = firstImage?.assetId ?? fallbackVisual?.assetId ?? null;
          for (const b of p.blocks) {
            if (b.assetId && b.assetId !== primaryId && s.assets[b.assetId] && s.assets[b.assetId].mime !== "application/pdf") {
              return { assetId: b.assetId, alt: b.alt || b.heading || heading };
            }
            for (const it of b.items ?? []) {
              if (it.assetId && it.assetId !== primaryId && s.assets[it.assetId] && s.assets[it.assetId].mime !== "application/pdf") {
                return { assetId: it.assetId, alt: it.alt || it.title || heading };
              }
            }
          }
          return null;
        })()
      : null;

  const showHeroVisual = !(flagship && p.type === "category");
  const hero =
    '<section class="hero ' +
    (composition ? "composition-hero-" : "hero-") +
    e(layout) +
    // S36 review fix: long inner-page titles on rendering-pack pages use a
    // smaller first-screen heading so they stay within four lines.
    (composition?.pack && p.type !== "home" && String(heading).length > 40
      ? " hero-long"
      : "") +
    (flagship && p.type === "category" ? " flagship-catalog-header" : "") +
    (detail ? " sf-product" : category ? " sf-range" : editorial ? " sf-story" : "") +
    (showHeroVisual && firstImage
      ? " has-visual" + sectionClasses(firstImage.design)
      : showHeroVisual && fallbackVisual
        ? " has-visual"
        : "") +
    '">' + gallery + (detail ? '<div class="hero-copy sf-decision">' : '<div class="hero-copy">') +
    (composition
      ? '<p class="hero-eyebrow">' +
        e(p.type === "home" ? s.site.name : label(p)) +
        "</p>"
      : "") +
    "<h1" +
    canvasField(options, "headline") +
    ">" +
    e(heading) +
    '</h1><p class="hero-lead"' +
    canvasField(options, "summary") +
    ">" +
    e(lead) +
    "</p>" +
    pdpQuickSpecs + termsSummary +
    '<div class="hero-actions"><a class="cta" href="' +
    e(
      detail || presentation.primaryActionTarget === "inquiry"
        ? "#inquiry"
        : presentation.primaryActionTarget === "catalogue"
          ? (privateDemo ? catalogueRoot?.path ?? "#collection" : "/catalogue.html")
          : category && products.length ? "#collection"
          : p.type === "home" || p.type === "category"
            ? collectionHref
            : "#inquiry",
    ) +
    '"' +
    canvasField(options, "primaryActionLabel") +
    ">" +
    e(
      detail && presentation.primaryActionTarget === "catalogue" ? copy.requestQuote :
      presentation.primaryActionLabel ??
        (p.type === "home" || p.type === "category"
          ? copy.exploreCollection
          : copy.requestDetails),
    ) +
    "</a>" +
    (detail ? sheet : s.site.buyerProfile &&
            p.type === "home" &&
            catalog &&
            presentation.primaryActionTarget === "inquiry"
          ? '<a class="secondary-link" href="' +
            e(catalog.path) +
            '">' +
            e(
              flagship
                ? (s.site.language ?? "en").startsWith("zh")
                  ? "浏览产品系列 ↗"
                  : "Browse product range ↗"
                : copy.exploreCollectionArrow,
            ) +
            "</a>"
          : p.type === "home" && about
            ? '<a class="secondary-link" href="' +
              e(about.path) +
              '">' +
              e(copy.ourStory) +
              "</a>"
            : "") +
    "</div>" +
    (detail ? brandDock(s,p,true) : layout === "asymmetric-data" ? genomeKpiHtml : "") +
    "</div>" +
    (detail ? "" : showHeroVisual && firstImage && firstImage.assetId
      ? '<figure class="hero-visual"' +
        canvasBlockId(options, firstImage.key) +
        ">" +
        (flagship ? '<div class="hero-stage">' : "") +
        image(s, firstImage.assetId, firstImage.alt ?? "", true, true, canvasField(options, `block:${firstImage.key}:image`)) +
        (flagship ? "</div>" : "") +
        (collageSecondaryAsset
          ? '<div class="hero-collage-secondary">' +
            image(s, collageSecondaryAsset.assetId, collageSecondaryAsset.alt, true) +
            "</div>"
          : "") +
        "</figure>"
      : showHeroVisual && fallbackVisual
        ? '<figure class="hero-visual">' +
          (flagship ? '<div class="hero-stage">' : "") +
          image(s, fallbackVisual.assetId, fallbackVisual.alt, true) +
          (flagship ? "</div>" : "") +
          (collageSecondaryAsset
            ? '<div class="hero-collage-secondary">' +
              image(s, collageSecondaryAsset.assetId, collageSecondaryAsset.alt, true) +
              "</div>"
            : "") +
            "</figure>"
        : "") +
    (!detail && layout === "spec-rail" && genomeKpiHtml
      ? '<aside class="hero-spec-rail" aria-label="' +
        e(copy.specifications) +
        '">' +
        genomeKpiHtml +
        "</aside>"
      : "") +
    "</section>";
  const seo = s.settings?.seoAnalytics ?? {};
  const customOg =
    seo.ogImageAssetId && s.assets[seo.ogImageAssetId]
      ? new URL(s.assets[seo.ogImageAssetId].path, s.settings.canonicalBaseUrl)
          .href
      : null;
  const ogImage =
    customOg ??
    (firstImage && firstImage.assetId
      ? new URL(s.assets[firstImage.assetId].path, s.settings.canonicalBaseUrl)
          .href
      : fallbackVisual
        ? new URL(
            s.assets[fallbackVisual.assetId].path,
            s.settings.canonicalBaseUrl,
          ).href
        : logoAsset
          ? new URL(logoAsset.path, s.settings.canonicalBaseUrl).href
          : null);
  const hasGallery = p.blocks.some(
    (b) =>
      b.type === "gallery" &&
      (b.items ?? []).some((i) => i.assetId && s.assets[i.assetId]),
  );
  const lightbox = hasGallery
    ? '<dialog class="gs-lightbox" data-lightbox aria-label="' +
      e(copy.inspectImage) +
      '"><div class="lightbox-frame"><button type="button" class="lightbox-close" data-lightbox-close aria-label="' +
      e(copy.closeLightbox) +
      '">×</button><button type="button" class="lightbox-nav lightbox-prev" data-lightbox-prev aria-label="' +
      e(copy.prevImage) +
      '">‹</button><figure class="lightbox-stage" data-lightbox-stage></figure><button type="button" class="lightbox-nav lightbox-next" data-lightbox-next aria-label="' +
      e(copy.nextImage) +
      '">›</button></div></dialog>'
    : "";
  const ch = s.site.brandChannels ?? {};
  const socialLinks = [
    ch.linkedin
      ? '<a href="' +
        e(ch.linkedin) +
        '" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>'
      : "",
    ch.youtube
      ? '<a href="' +
        e(ch.youtube) +
        '" target="_blank" rel="noopener noreferrer">YouTube ↗</a>'
      : "",
  ]
    .filter(Boolean)
    .join("");
  const footerContact = [
    fact(s, "address"),
    fact(s, "email") || ch.email,
    fact(s, "phone") || ch.phone,
  ]
    .filter(Boolean)
    .join(" · ");
  const creative = pageCreative(s, p);
  const layoutSpec = pageLayout(s, p);
  const structuredData = () => {
    if (privateDemo) return "";
    const data = json(schema);
    if (!layoutSpec) return '<script type="application/ld+json">' + data + '</script>';
    const file = "schema-" + createHash("sha256").update(data).digest("hex").slice(0,24) + ".jsonld";
    options?.structuredData?.(file, data);
    return '<link rel="alternate" type="application/ld+json" href="/assets/' + file + '">';
  };
  const compositionClasses =
    (composition
      ? " composed-site type-" +
        composition.typography +
        " palette-" +
        composition.palette +
        " products-" +
        composition.productLayout +
        (composition.surface ? " surface-" + composition.surface : "") +
        (composition.headerStyle ? " header-" + composition.headerStyle : "") +
        (composition.radius ? " radius-" + composition.radius : "") +
        (composition.pack ? " pack-" + composition.pack : "")
      : "") + (creative ? " creative-site" : "") + (layoutSpec?.classes ?? "");
  // The condensed Latin face cannot render the non-Latin headings covered by
  // pack-precision's fallback rules. Let CSS request it for mixed text only.
  const deferCondensed = composition?.pack === "precision" &&
    /^(?:ar|zh|ja)(?:-|$)/i.test(copy.lang);
  const fontPreload = composition
    ? composition.pack === "precision"
      ? '<link rel="preload" href="/assets/fonts/barlow-condensed-700.woff2" as="font" type="font/woff2" crossorigin>'
      : composition.pack === "atelier"
        ? '<link rel="preload" href="/assets/fonts/plus-jakarta-sans-700.woff2" as="font" type="font/woff2" crossorigin>'
        : composition.pack === "monolith"
          ? '<link rel="preload" href="/assets/fonts/space-grotesk-700.woff2" as="font" type="font/woff2" crossorigin>'
          : composition.pack === "flagship"
            ? '<link rel="preload" href="/assets/fonts/inter-500.woff2" as="font" type="font/woff2" crossorigin>'
          : composition.typography === "luxury" ||
              composition.typography === "editorial"
            ? '<link rel="preload" href="/assets/fonts/cormorant-garamond-400.woff2" as="font" type="font/woff2" crossorigin>'
            : composition.typography === "technical" ||
                composition.typography === "geometric"
              ? '<link rel="preload" href="/assets/fonts/space-grotesk-700.woff2" as="font" type="font/woff2" crossorigin>'
              : '<link rel="preload" href="/assets/fonts/plus-jakarta-sans-700.woff2" as="font" type="font/woff2" crossorigin>'
    : '<link rel="preload" href="/assets/fonts/varela-round.ttf" as="font" type="font/ttf" crossorigin>';
  const alternateLinksHtml = (() => {
    const alts = s.settings.alternateSites ?? [];
    if (alts.length <= 1 || privateDemo) return "";
    const pageSuffix = p.path.endsWith("/") ? p.path : p.path + "/";
    const links = alts.map((alt) => {
      const href = new URL(pageSuffix, alt.canonicalBaseUrl).href;
      return (
        '<link rel="alternate" hreflang="' +
        e(alt.language) +
        '" href="' +
        e(href) +
        '">'
      );
    });
    const def = alts.find((a) => a.language === "en") ?? alts[0];
    if (def) {
      links.push(
        '<link rel="alternate" hreflang="x-default" href="' +
          e(new URL(pageSuffix, def.canonicalBaseUrl).href) +
          '">',
      );
    }
    return links.join("");
  })();
  const localeSwitcherHtml = (() => {
    const alts = s.settings.alternateSites ?? [];
    if (alts.length <= 1) return "";
    const pageSuffix = p.path.endsWith("/") ? p.path : p.path + "/";
    return (
      '<nav class="locale-switcher" aria-label="Languages">' +
      alts
        .map((alt) => {
          const href = new URL(pageSuffix, alt.canonicalBaseUrl).href;
          const active = alt.language === (s.site.language || "en");
          return (
            '<a href="' +
            e(href) +
            '" hreflang="' +
            e(alt.language) +
            '"' +
            (active ? ' aria-current="page"' : "") +
            ">" +
            e(alt.language.toUpperCase()) +
            "</a>"
          );
        })
        .join(" · ") +
      "</nav>"
    );
  })();
  const productDatasheetHtml = (() => {
    if (p.type !== "product" || !p.productId) return "";
    const prod = (s.products ?? []).find(
      (pr) => String(pr.id) === String(p.productId),
    );
    const pdfAssetId = (prod?.assetIds ?? []).find((aid) => {
      const a = s.assets[aid];
      return a && (a.mime === "application/pdf" || /\.pdf$/i.test(a.path));
    });
    if (!pdfAssetId) return "";
    const pdfAsset = s.assets[pdfAssetId];
    return (
      '<section class="datasheet-lead-band"><div class="datasheet-lead-inner"><div><strong>' +
      e(prod?.name || p.title) +
      ' — PDF Technical Datasheet</strong><p>Download verified specifications, compliance notes, and ordering details for internal engineering review.</p></div><a class="datasheet-download-btn" href="' +
      e(pdfAsset.path) +
      '" download>Download PDF Datasheet ↓</a></div></section>'
    );
  })();
  return (
    '<!DOCTYPE html><html lang="' +
    e(copy.lang) +
    '" dir="' +
    e(copy.dir) +
    '"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    (interactive ? storefrontPolicy(s) : "") +
    (privateDemo ? '<meta name="robots" content="noindex,nofollow">' : '') + '<title>' +
    e(p.title) +
    '</title><meta name="description" content="' +
    e(p.metaDescription) +
    '"><link rel="canonical" href="' +
    e(canonical) +
    '">' +
    alternateLinksHtml +
    '<meta property="og:type" content="website"><meta property="og:title" content="' +
    e(p.title) +
    '"><meta property="og:description" content="' +
    e(p.metaDescription) +
    '"><meta property="og:url" content="' +
    e(canonical) +
    '"><meta name="twitter:card" content="summary_large_image">' +
    (ogImage
      ? '<meta property="og:image" content="' +
        e(ogImage) +
        '"><meta name="twitter:image" content="' +
        e(ogImage) +
        '">'
      : "") +
    (seo.googleSiteVerification
      ? '<meta name="google-site-verification" content="' +
        e(seo.googleSiteVerification) +
        '">'
      : "") +
    (seo.bingSiteVerification
      ? '<meta name="msvalidate.01" content="' +
        e(seo.bingSiteVerification) +
        '">'
      : "") +
    (logoAsset
      ? '<link rel="icon" href="' + e(logoAsset.path) + '">'
      : '<link rel="icon" href="/favicon.svg" type="image/svg+xml">') +
    (deferCondensed || (layoutSpec && s.site.language === "ar") ? "" : fontPreload) +
    '<link rel="stylesheet" href="/assets/site.css">' +
    (enhanced
      ? '<link rel="stylesheet" href="/assets/editorial-v2.css">' +
        (interactive
          ? '<script src="/assets/inquiry.js" defer></script><script defer src="/assets/storefront-interact.js"></script>'
          : "")
      : '<script src="/assets/inquiry.js" defer></script>' +
        (layoutSpec ? "" : '<style>' + storefrontBrand(s) + '</style>')) +
    (enhanced && !interactive && !layoutSpec ? "" : structuredData()) +
    '</head><body' +
    (seo.ga4MeasurementId
      ? ' data-ga4-id="' + e(seo.ga4MeasurementId) + '"'
      : "") +
    (seo.gtmContainerId ? ' data-gtm-id="' + e(seo.gtmContainerId) + '"' : "") +
    (seo.metaPixelId ? ' data-meta-pixel-id="' + e(seo.metaPixelId) + '"' : "") +
    ' data-i18n-add="' +
    e(copy.addToInquiry) +
    '" data-i18n-added="' +
    e(copy.addedToInquiry) +
    '" data-i18n-selected="' +
    e(copy.selectedProducts) +
    '" data-i18n-remove="' +
    e(copy.remove) +
    '" data-i18n-products="' +
    e(copy.productsCount) +
    '" class="theme-' +
    e(s.site.templateId) +
    (s.site.buyerProfile
      ? " b2b-site page-" +
        e(p.type) +
        " density-" +
        e(
          s.site.designDirection?.density ??
            presentation.density ??
            "comfortable",
        )
      : "") +
    compositionClasses +
    (enhanced
      ? " sf-site" +
        (composition?.headerBehavior === "transparent-overlay" ||
        (!composition?.headerBehavior && composition?.headerStyle === "floating-glass")
          ? " sf-overlay"
          : "") +
        (composition?.surfaceStyle === "hairline" ? " sf-hairline" : "")
      : "") +
    (theme ? " storefront-themed storefront-" + theme : "") +
    (coffee ? " coffee-storefront" : "") +
    " style-" +
    e(style) +
    '"><a class="skip" href="#main">' +
    e(copy.skipToContent) +
    '</a><header class="site-header">' +
    (composition?.headerStyle === "utility-bar"
      ? '<div class="header-utility-strip"><span>' +
        e(s.site.name) +
        (fact(s, "certifications")
          ? " · " + e((fact(s, "certifications") ?? "").slice(0, 64))
          : "") +
        '</span><a href="#inquiry">' +
        e(copy.requestQuote) +
        " ↗</a></div>"
      : "") +
    '<div class="header-inner">' +
    brand +
    '<nav class="desktop-nav" aria-label="' +
    e(copy.mainNav) +
    '">' +
    nav +
    '</nav><a class="header-action" href="' +
    e(s.site.buyerProfile ? "#inquiry" : collectionHref) +
    '">' +
    e(s.site.buyerProfile ? copy.requestQuote : copy.viewCollection) +
    '</a><details class="mobile-navigation"><summary>' +
    e(copy.menu) +
    '<span aria-hidden="true"> ☰</span></summary><nav aria-label="' +
    e(copy.mobileNav) +
    '">' +
    nav +
    '</nav></details></div></header><main id="main">' +
    (s.site.buyerProfile && p.path !== "/"
      ? '<nav class="breadcrumbs" aria-label="' +
        e(copy.breadcrumb) +
        '"><a href="/">' +
        e(copy.home) +
        '</a><span aria-hidden="true"> / </span><span>' +
        e(p.type === "product" ? cleanTitle(p) : label(p)) +
        "</span></nav>"
      : "") +
    hero +
    (flagship && p.type === "home" ? flagshipTrustBar(s) : "") +
    (!detail && s.site.buyerProfile && p.type === "product" ? productGuide(s, p) : "") +
    grid +
    blocksHtml +
    (flagship && p.type === "home" ? flagshipComparisonMatrix(s, p, copy) : "") +
    (detail ? "" : productDatasheetHtml) +
    detailRequest +
    inquiryHtml +
    quoteBar(s, p) +
    (detail ? "" : brandDock(s, p)) +
    lightbox +
    "</main>" +
    (flagship
      ? (() => {
          const flagshipContact =
            footerContact || fact(s, "location") || "";
          const flagshipCert = fact(s, "certification") || fact(s, "certifications") || "";
          const seenFooterLabels = new Set<string>();
          const footerProductLinks = [...categories, ...products]
            .filter((v) => {
              const key = label(v).trim().toLowerCase();
              if (!key || seenFooterLabels.has(key)) return false;
              seenFooterLabels.add(key);
              return true;
            })
            .slice(0, 6)
            .map((v) => link(v.path, label(v)))
            .join("");
          const publicHost =
            s.settings.canonicalBaseUrl &&
            !/\.invalid(?:\/|$)/i.test(s.settings.canonicalBaseUrl)
              ? s.settings.canonicalBaseUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "")
              : "";
          const year = new Date(s.createdAt || Date.now()).getUTCFullYear() || new Date().getUTCFullYear();
          return (
            '<footer class="flagship-footer"><div class="footer-grid"><div class="footer-brand"><span class="footer-logo">' +
            (logoAsset && s.site.logoId
              ? image(s, s.site.logoId, s.site.name + " logo", false, false)
              : compileBrandWordmarkSvg(s.site.name, brandMark, { decorative: true, style: markStyle })) +
            "</span>" +
            (home?.presentation?.summary
              ? '<p class="footer-statement">' + e(cardSummary(home)) + "</p>"
              : "") +
            (flagshipContact
              ? '<p class="footer-contact">' + e(flagshipContact) + "</p>"
              : "") +
            (flagshipCert
              ? '<p class="footer-cert">' + e(flagshipCert) + "</p>"
              : "") +
            (socialLinks ? '<div class="footer-social">' + socialLinks + "</div>" : "") +
            '</div><div class="footer-col"><h3>' +
            e(copy.products) +
            '</h3><nav aria-label="' +
            e(copy.products) +
            '">' +
            footerProductLinks +
            catalogueLink +
            '</nav></div><div class="footer-col"><h3>' +
            e(copy.company) +
            '</h3><nav aria-label="' +
            e(copy.footerNav) +
            '">' +
            (s.pages
              .filter((v) => !["home", "product", "category"].includes(v.type))
              .map((v) => link(v.path, label(v)))
              .join("") || '<a href="/">' + e(copy.home) + "</a>") +
            '<a href="#inquiry">' +
            e(copy.requestQuote) +
            '</a></nav></div><div class="footer-col"><h3>' +
            e(copy.privacyPolicy) +
            '</h3><nav aria-label="' +
            e(copy.privacyPolicy) +
            '"><a href="' +
            e(privacyPath(s)) +
            '">' +
            e(copy.privacyPolicy) +
            '</a><button type="button" data-cookie-settings>' +
            e(copy.privacyChoices) +
            '</button><a class="back-top" href="#main">' +
            e(copy.backToTop) +
            '</a></nav></div></div><div class="footer-bottom"><span>© ' +
            String(year) +
            " " +
            e(s.site.name) +
            "</span><span>" +
            e(publicHost || flagshipContact || copy.requestQuote) +
            "</span>" +
            localeSwitcherHtml +
            "</div></footer>"
          );
        })()
      : '<footer><div class="footer-brand"><span class="footer-logo">' +
        (logoAsset && s.site.logoId
          ? image(s, s.site.logoId, s.site.name + " logo", false, false)
          : compileBrandWordmarkSvg(s.site.name, brandMark, { decorative: true, style: markStyle })) +
        "</span><strong" +
        (wideLockup ? ' class="sr-only"' : "") +
        ">" +
        e(s.site.name) +
        "</strong><p>" +
        e(footerContact) +
        "</p>" +
        (socialLinks ? '<div class="footer-social">' + socialLinks + "</div>" : "") +
        localeSwitcherHtml +
        '</div><nav aria-label="' +
        e(copy.footerNav) +
        '">' +
        footerNav +
        '<a href="' +
        e(privacyPath(s)) +
        '">' +
        e(copy.privacyPolicy) +
        '</a><button type="button" data-cookie-settings>' +
        e(copy.privacyChoices) +
        '</button></nav><a class="back-top" href="#main">' +
        e(copy.backToTop) +
        "</a></footer>") +
    renderConsent(s) +
    "</body></html>"
  );
}
