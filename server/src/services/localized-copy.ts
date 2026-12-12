// Canonical forms are for evidence matching only. Never write them to a draft.
const terminology: Record<
  string,
  [RegExp, RegExp, RegExp, RegExp, RegExp, RegExp, RegExp]
> = {
  de: [
    /Mindestbestell(?:menge|ung)|Mindestabnahme/giu,
    /Lieferzeit|Lieferfrist/giu,
    /Muster/giu,
    /Produktionskapazität|Jahresproduktion/giu,
    /gegründet|Gründungsjahr/giu,
    /Tage?n?/giu,
    /Stück(?:e)?|Einheiten?/giu,
  ],
  fr: [
    /quantité minimale? (?:de commande|à commander)|commande minimale?/giu,
    /délais? de livraison/giu,
    /échantillons?/giu,
    /capacité de production/giu,
    /fondée? en|année de fondation/giu,
    /jours?/giu,
    /pièces?|unités?/giu,
  ],
  es: [
    /pedido mínimo|cantidad mínima de pedido/giu,
    /(?:plazo|tiempo) de entrega/giu,
    /muestras?/giu,
    /capacidad de producción/giu,
    /fundad[oa] en/giu,
    /días?/giu,
    /piezas?|unidades|unidad/giu,
  ],
  pt: [
    /pedido mínimo|quantidade mínima (?:de pedido|do pedido)/giu,
    /prazo de entrega|tempo de entrega/giu,
    /amostras?/giu,
    /capacidade de produção/giu,
    /fundad[oa] em/giu,
    /dias?/giu,
    /peças?|unidades?/giu,
  ],
  zh: [
    /最低订购量|最小起订量|起订量|最小订购量/gu,
    /交货时间|交付周期|交货期|交期/gu,
    /样品/gu,
    /年产量|产能/gu,
    /成立于?|创立于?/gu,
    /天|日/gu,
    /件|台|个|套/gu,
  ],
  ja: [
    /最小(?:発注|注文|ロット)(?:数量|数)?|最低注文数/gu,
    /納期|リードタイム/gu,
    /サンプル|見本/gu,
    /生産能力|年間生産量/gu,
    /設立|創業/gu,
    /日間?/gu,
    /個|台|点|件/gu,
  ],
  ko: [
    /최소\s*(?:주문|발주)(?:\s*수량)?/gu,
    /납기|배송\s*기간|리드\s*타임/gu,
    /샘플|견본/gu,
    /생산\s*능력/gu,
    /설립/gu,
    /일/gu,
    /개|대|세트/gu,
  ],
  ar: [
    /الحد الأدنى (?:للطلب|لكمية الطلب)|أقل كمية للطلب/gu,
    /(?:مدة|وقت|مهلة) (?:التسليم|التوريد)/gu,
    /عينات|عينة/gu,
    /الطاقة الإنتاجية|القدرة الإنتاجية/gu,
    /تأسست|سنة التأسيس/gu,
    /أيام|يومًا|يوما|يوم/gu,
    /قطع(?:ة)?|وحدات|وحدة/gu,
  ],
};

// Source copy may be in a different language than the target edition.
const unitRules = Object.values(terminology).flatMap((rules) =>
  (
    [
      [rules[5], "days"],
      [rules[6], "units"],
    ] as const
  ).map(([pattern, unit]) => ({
    pattern: new RegExp(
      "(\\d\\s*-?\\s*)(" + pattern.source + ")(?![a-z])",
      "giu",
    ),
    unit,
  })),
);

export function normalizeQuantities(text: string) {
  let normalized = text
    .normalize("NFKC")
    .replace(/[٠-٩۰-۹]/gu, (c) => String(c.charCodeAt(0) % 16));
  for (const { pattern, unit } of unitRules)
    normalized = normalized.replace(pattern, "$1 " + unit + " ");
  return normalized;
}

export function evidenceText(value: string, language?: string) {
  const rules = terminology[language ?? ""];
  if (!rules) return value;
  const [moq, lead, sample, capacity, year] = rules;
  return normalizeQuantities(value)
    .replace(/٫/gu, ".")
    .replace(/٪/gu, "%")
    .replace(/[。！？؟]/gu, ". ")
    .replace(/[，、،；؛]/gu, ", ")
    .replace(
      /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu,
      " ",
    )
    .replace(moq, " moq ")
    .replace(lead, " delivery ")
    .replace(sample, " samples ")
    .replace(capacity, " capacity ")
    .replace(year, " founded ");
}

const indirect: Record<string, RegExp> = {
  de: /^(?:es kommt (?:darauf|ganz darauf) an|das hängt (?:davon )?ab|in diesem (?:artikel|leitfaden))/iu,
  fr: /^(?:[çc]a dépend|cela dépend|dans (?:ce guide|cet article))/iu,
  es: /^(?:depende\b|en (?:este artículo|esta guía))/iu,
  pt: /^(?:depende\b|neste (?:artigo|guia))/iu,
  zh: /^(?:这要看|视情况而定|取决于|在?本文|本指南)/u,
  ja: /^(?:場合によります|状況によります|この記事では|本記事では)/u,
  ko: /^(?:상황에 따라 다릅니다|경우에 따라|이 글에서는|이 가이드에서는)/u,
  ar: /^(?:يعتمد ذلك|في هذا (?:المقال|الدليل))/u,
};

// Count actual word/character content, not punctuation padding.
export function localizedFaqIssue(answer: string, language: string) {
  const text = answer.normalize("NFKC").trim();
  const compact = ["zh", "ja", "ko"].includes(language);
  const count = compact
    ? (text.match(/[\p{L}\p{N}]/gu) ?? []).length
    : text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  const invalid = compact
    ? count < 40 || text.replace(/\s+/gu, "").length > 240
    : count < 20 || text.split(/\s+/u).length > 100;
  return invalid || indirect[language]?.test(text) ? String(count) : null;
}
