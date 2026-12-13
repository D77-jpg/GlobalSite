import type {
  Snapshot,
  SnapshotBlock,
  SnapshotPage,
} from "./static-template.service";
import { getStorefrontCopy } from "./storefront-i18n.service";
import {
  canvasBlockId,
  canvasField,
  type StaticRenderOptions,
} from "./canvas-render";

const e = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
type Captions = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
// Keep visible controls and their accessible names in the storefront language.
const captions: Record<string, Captions> = {
  en: [
    "Overview",
    "Specs",
    "Compliance & Docs",
    "Ordering",
    "Compare",
    "Up to 3 models",
    "Grid",
    "List",
    "Close",
    "Lead time",
    "Discuss samples and confidentiality",
  ],
  zh: [
    "概览",
    "技术规格",
    "认证与文件",
    "订购与定制",
    "对比",
    "最多 3 款",
    "网格",
    "列表",
    "关闭",
    "交期",
    "沟通打样与保密要求",
  ],
  de: [
    "Überblick",
    "Technische Daten",
    "Nachweise & Unterlagen",
    "Bestellung",
    "Vergleichen",
    "Bis zu 3 Modelle",
    "Raster",
    "Liste",
    "Schließen",
    "Lieferzeit",
    "Muster und Vertraulichkeit besprechen",
  ],
  fr: [
    "Aperçu",
    "Caractéristiques",
    "Conformité et documents",
    "Commande",
    "Comparer",
    "3 modèles maximum",
    "Grille",
    "Liste",
    "Fermer",
    "Délai",
    "Discuter des échantillons et de la confidentialité",
  ],
  es: [
    "Resumen",
    "Especificaciones",
    "Certificados y documentos",
    "Pedidos",
    "Comparar",
    "Hasta 3 modelos",
    "Cuadrícula",
    "Lista",
    "Cerrar",
    "Plazo",
    "Consultar muestras y confidencialidad",
  ],
  pt: [
    "Visão geral",
    "Especificações",
    "Conformidade e documentos",
    "Pedidos",
    "Comparar",
    "Até 3 modelos",
    "Grade",
    "Lista",
    "Fechar",
    "Prazo",
    "Consultar amostras e confidencialidade",
  ],
  ja: [
    "概要",
    "仕様",
    "認証と資料",
    "ご注文",
    "比較",
    "最大3機種",
    "グリッド",
    "リスト",
    "閉じる",
    "納期",
    "試作と機密保持について相談",
  ],
  ko: [
    "개요",
    "사양",
    "인증 및 문서",
    "주문",
    "비교",
    "최대 3개 모델",
    "그리드",
    "목록",
    "닫기",
    "납기",
    "샘플 및 기밀 유지 문의",
  ],
  ar: [
    "نظرة عامة",
    "المواصفات",
    "المطابقة والوثائق",
    "الطلب",
    "مقارنة",
    "حتى 3 طرازات",
    "شبكة",
    "قائمة",
    "إغلاق",
    "مدة التوريد",
    "مناقشة العينات والسرية",
  ],
};
const labels = (s: Snapshot) =>
  captions[getStorefrontCopy(s.site.language).lang] ?? captions.en;

type Panel = { title: string; body: string };
// Before enhancement all anchors are ordinary fragment links, all text is visible.
export function tabGroup(id: string, title: string, panels: Panel[]) {
  const rows = panels.filter((p) => p.body);
  if (!rows.length) return "";
  const targets = rows.map((_, i) => id + "-" + i);
  const nav =
    rows.length > 1
      ? '<div class="sf-tab-list" role="group" aria-label="' +
        e(title) +
        '">' +
        rows
          .map(
            (r, i) =>
              '<a href="#' +
              e(targets[i]) +
              '" id="' +
              e(targets[i]) +
              '-tab">' +
              e(r.title) +
              "</a>",
          )
          .join("") +
        "</div>"
      : "";
  return (
    '<div class="sf-tabs" data-sf-tabs>' +
    nav +
    rows
      .map(
        (r, i) =>
          '<div class="sf-panel" id="' +
          e(targets[i]) +
          '">' +
          r.body +
          "</div>",
      )
      .join("") +
    "</div>"
  );
}
export function productSections(
  s: Snapshot,
  entries: { block: SnapshotBlock; html: string }[],
  pdf: string,
  terms: string,
) {
  const copy = getStorefrontCopy(s.site.language);
  const groups = labels(s)
    .slice(0, 4)
    .map((title) => ({ title, body: "" }));
  for (const { block: b, html } of entries) {
    const i = [
      "specs",
      "spec-matrix",
      "comparison",
      "engineering-diagram",
    ].includes(b.type)
      ? 1
      : [
            "certifications",
            "compliance-strip",
            "downloads",
            "trust-dossier",
            "evidence",
          ].includes(b.type) || /certif|compliance|^docs$/.test(b.key)
        ? 2
        : ["terms", "customization", "cta"].includes(b.type) ||
            /^(?:moq|lead-?time|samples|packaging|delivery|oem|order)/.test(
              b.key,
            )
          ? 3
          : 0;
    groups[i].body += html;
  }
  if (pdf) groups[2].body += pdf;
  if (!groups[3].body)
    groups[3].body =
      terms ||
      '<a class="text-link" href="#inquiry">' +
        e(copy.inquireAboutProduct) +
        "</a>";
  return tabGroup("sf-product", copy.productInfoNav, groups);
}
export function confirmedTerms(s: Snapshot, p: SnapshotPage) {
  if (!p.productId) return "";
  const copy = getStorefrontCopy(s.site.language);
  const refs = [
    ...(p.refs ?? []),
    ...p.blocks.flatMap((b) => [
      ...(b.refs ?? []),
      ...(b.items ?? []).flatMap((i) => i.refs ?? []),
    ]),
  ];
  const rows = new Map<string, string>();
  for (const f of s.facts) {
    // Release snapshots omit status and contain only pinned confirmed facts.
    if (
      (f.status !== undefined && f.status !== "confirmed") ||
      f.subjectType !== "product" ||
      String(f.subjectId) !== String(p.productId) ||
      !refs.some(
        (r) => r.factId === String(f.id ?? f._id) && r.revision === f.revision,
      )
    )
      continue;
    const key = f.type
      .replace(/^product\./, "")
      .replace(/[-_]/g, "")
      .toLowerCase();
    const name =
      key === "moq"
        ? "MOQ"
        : key === "leadtime"
          ? labels(s)[9]
          : /^certifications?$/.test(key)
            ? (copy.navDefaults.certifications ?? labels(s)[2])
            : "";
    if (!name || !(typeof f.value === "string" || typeof f.value === "number"))
      continue;
    const value = [f.value, f.unit]
      .filter((x) => x != null && x !== "")
      .join(" ")
      .trim();
    if (value) rows.set(name, value);
  }
  return rows.size
    ? '<dl class="sf-terms">' +
        [...rows]
          .map(
            ([label, value]) =>
              "<div><dt>" + e(label) + "</dt><dd>" + e(value) + "</dd></div>",
          )
          .join("") +
        "</dl>"
    : "";
}
export function productPdf(s: Snapshot, p: SnapshotPage) {
  const product = s.products?.find((pr) => pr.id === p.productId);
  const ids = [
    ...p.blocks
      .filter((b) => b.type === "downloads")
      .flatMap((b) => (b.items ?? []).map((i) => i.assetId)),
    ...(product?.assetIds.slice(0, 2) ?? []),
  ];
  for (const id of ids) {
    const a = id ? s.assets[id] : undefined;
    if (a && (a.mime === "application/pdf" || /\.pdf$/i.test(a.path)))
      return (
        '<a class="sf-sheet" href="' +
        e(a.path) +
        '" download>' +
        e(
          getStorefrontCopy(s.site.language)
            .downloadDocument.replace(/[↗↓→]+$/u, "")
            .trim(),
        ) +
        " · PDF ↓</a>"
      );
  }
  return "";
}
export function productGallery(
  s: Snapshot,
  p: SnapshotPage,
  first: { assetId: string; alt: string } | null,
  heading: string,
  options: StaticRenderOptions | undefined,
  note: (s: Snapshot, id: string) => string,
) {
  const c = getStorefrontCopy(s.site.language);
  const photos = new Map<string, { id: string; alt: string; key?: string }>();
  function add(id?: string | null, alt?: string, key?: string) {
    const a = id ? s.assets[id] : null;
    if (
      !id ||
      !a ||
      a.mime === "application/pdf" ||
      /\.pdf$/i.test(a.path) ||
      photos.has(a.path)
    )
      return;
    photos.set(a.path, { id, alt: alt || heading, key });
  }
  const main = p.blocks.find(
    (b) => b.type === "image" && b.assetId === first?.assetId,
  );
  add(first?.assetId, first?.alt, main?.key);
  for (const b of p.blocks) {
    if (b.type === "image") add(b.assetId, b.alt, b.key);
    if (b.type === "gallery")
      for (const i of b.items ?? []) add(i.assetId, i.alt || i.title);
  }
  const product = s.products?.find((pr) => pr.id === p.productId);
  for (const id of product?.assetIds.slice(0, 2) ?? []) add(id, product?.name);
  if (!photos.size) return "";
  const list = [...photos.values()];
  const img = (id: string, alt: string, marker = "") => {
    const a = s.assets[id];
    return (
      '<img src="' +
      e(a.path) +
      '" alt="' +
      e(alt) +
      '" width="' +
      a.width +
      '" height="' +
      a.height +
      '" decoding="async"' +
      marker +
      ">"
    );
  };
  const frames = list
    .map(
      ({ id, alt, key }, i) =>
        '<figure class="hero-visual"' +
        (key && i === 0 ? canvasBlockId(options, key) : "") +
        ">" +
        img(id, alt, key ? canvasField(options, `block:${key}:image`) : "") +
        note(s, id) +
        "</figure>",
    )
    .join("");
  const thumbs =
    list.length > 1
      ? '<div class="pdp-thumbs" hidden>' +
        list
          .map(
            ({ id, alt }, i) =>
              '<button class="pdp-thumb" data-pdp-thumb type="button" aria-label="' +
              (i + 1) +
              " · " +
              e(alt) +
              '">' +
              img(id, alt) +
              "</button>",
          )
          .join("") +
        "</div>"
      : "";
  return (
    '<div class="sf-gallery" data-sf-gallery><div class="sf-stage">' +
    frames +
    '<button type="button" class="sf-zoom" hidden aria-label="' +
    e(c.inspectImage) +
    '">⤢</button></div>' +
    thumbs +
    '<dialog class="sf-lightbox" aria-label="' +
    e(c.inspectImage) +
    '"><button type="button" data-sf-close>' +
    e(labels(s)[8]) +
    " ×</button></dialog></div>"
  );
}

export function catalogControls(s: Snapshot) {
  const c = getStorefrontCopy(s.site.language);
  const [, , , , compare, limit, grid, list, close] = labels(s);
  return (
    '<div class="sf-tools" hidden><label><span class="sr-only">' +
    e(c.findProduct) +
    '</span><input type="search" placeholder="' +
    e(c.findProduct) +
    '"></label><div class="sf-view"><button type="button" data-view="grid" aria-pressed="true">' +
    e(grid) +
    '</button><button type="button" data-view="list" aria-pressed="false">' +
    e(list) +
    '</button></div><button type="button" data-sf-open disabled>' +
    e(compare) +
    ' <span aria-live="polite">0 / 3</span></button><div class="sf-facets"><button type="button" aria-pressed="true">' +
    e(c.allCategories) +
    '</button></div><span role="status" data-sf-count></span></div>' +
    '<dialog class="sf-compare" aria-label="' +
    e(compare) +
    '"><div><h2>' +
    e(compare) +
    '</h2><button data-sf-close type="button">' +
    e(close) +
    ' ×</button></div><div class="sf-scroll" tabindex="0"><table><caption>' +
    e(c.specifications) +
    "</caption></table></div></dialog>" +
    '<div class="sf-selection" hidden><span>' +
    e(limit) +
    '</span><button type="button" data-sf-clear>' +
    e(c.clearList) +
    '</button><button type="button" data-sf-open>' +
    e(compare) +
    " <span>0 / 3</span></button></div>"
  );
}

export function compareOption(
  s: Snapshot,
  title: string,
  category: string,
  pairs: string[][],
) {
  const [, , , , compare, limit] = labels(s);
  return (
    '<label class="sf-check" hidden><input type="checkbox" data-sf-model="' +
    e(title) +
    '" data-sf-category="' +
    e(category) +
    '" data-sf-rows="' +
    e(JSON.stringify(pairs)) +
    '" aria-label="' +
    e(compare + " " + title + " · " + limit) +
    '">' +
    e(compare) +
    "</label>"
  );
}

// Existing approved blocks remain the only source of claims and attachments.
// Each public field is escaped by its original renderer.
export function editorialSections(
  s: Snapshot,
  p: SnapshotPage,
  entries: { block: SnapshotBlock; html: string }[],
) {
  const manufacturing = p.type === "factory" || p.type === "customization";
  const visible = entries.filter((r) => r.html);
  const panels = visible.filter(
    ({ block: b, html }) =>
      !html.includes("data-sf-tabs") &&
      [
        "text",
        "features",
        "customization",
        "split",
        "case-study",
        "evidence",
      ].includes(b.type) &&
      b.heading,
  );
  const copy = getStorefrontCopy(s.site.language);
  const group =
    manufacturing && panels.length > 1
      ? '<section class="capability-tabs">' +
        tabGroup(
          "sf-capability",
          copy.capabilities,
          panels.map(({ block, html }) => ({
            title: block.heading!,
            body: html,
          })),
        ) +
        "</section>"
      : "";
  const content = visible
    .map((r) => {
      if (group && panels.includes(r)) return r === panels[0] ? group : "";
      if (!manufacturing) {
        if (
          [
            "certifications",
            "evidence",
            "trust-dossier",
            "compliance-strip",
            "metrics",
          ].includes(r.block.type)
        )
          return '<div class="trust-dossier">' + r.html + "</div>";
        if (
          [
            "text",
            "image",
            "split",
            "features",
            "editorial-feature",
            "gallery",
          ].includes(r.block.type)
        )
          return '<div class="editorial-feature">' + r.html + "</div>";
      }
      return r.html;
    })
    .join("");
  return (
    content +
    (manufacturing
      ? '<a class="sf-samples" href="#inquiry">' + e(labels(s)[10]) + " ↗</a>"
      : "")
  );
}
