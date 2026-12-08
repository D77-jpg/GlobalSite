import { z } from "zod";
import * as v from "../validators/sites.validator";
import { intactSentences } from "./copy-integrity";
import {
  coffeeProductBindings,
  supportsText,
  validatePage,
  validationIdentifiers,
} from "./page-validation.service";
import type {
  AgentInputSnapshot,
  AgentSnapshotFact,
  AgentSnapshotSite,
} from "./agents/types";
import {
  COFFEE_SPEC_LABELS,
  coffeeFactDisplayValue,
  coffeeSpecValue,
} from "./coffee-home-facts";
import {
  COFFEE_HOME_RECIPE,
  coffeeHomeSchema,
  coffeeProcessKeys,
  type CoffeeHomeOutput,
  type CoffeeTheme,
} from "./coffee-home-schema";

export const coffeeBlocks = {
  hero: "s38-coffee-hero",
  metrics: "s38-coffee-trust-metrics",
  certifications: "s38-coffee-trust-certifications",
  products: "s38-canvas-product-grid",
  applications: "s38-coffee-applications",
  qc: "s38-coffee-factory-qc",
  guide: "s38-coffee-buying-guide",
  process: "s38-coffee-oem-process",
  faq: "s38-coffee-faq",
} as const;

export function usesCoffeeHome(
  site: Pick<AgentSnapshotSite, "language" | "storefrontRecipe">,
  node: { type: string; path: string } | undefined,
): boolean {
  return (
    site.language === "en" &&
    site.storefrontRecipe === COFFEE_HOME_RECIPE &&
    node?.type === "home" &&
    node.path === "/"
  );
}

export function coffeeProducts(
  snapshot: Pick<AgentInputSnapshot, "site" | "products">,
) {
  return coffeeProductBindings(
    snapshot.site.plan?.nodes,
    snapshot.products,
  ).filter(
    ({ id, path }) => path !== "/" && snapshot.site.productIds.includes(id),
  );
}

// The recipe does not send private company name/contact records, source text,
// filenames, storage paths, or references to competing material to the model.
const privateType =
  /(?:^|\.)(?:email|privacyemail|name|address|phone|contact|customers?|casestudy|url|website)(?:\.|$)/i;
const certType = /^company\.certifications?(?:\.[a-z0-9_-]+)?$/i;
const oemType = /^(?:company|product)\.(?:oem|odm)(?:\.[a-z0-9_-]+)?$/i;
const qcType = /^company\.qc\.(assembly|testing|inspection|packaging)$/i;
export function coffeePublicFact(
  f: AgentSnapshotFact,
  site: Pick<AgentSnapshotSite, "demoMode" | "productIds">,
) {
  const demo = site.demoMode === true;
  return (
    (f.status === "confirmed" || (demo && f.status === "candidate")) &&
    (demo || (!f.demoOnly && f.source?.kind !== "demo-fixture")) &&
    !privateType.test(f.type) &&
    safeCopy(f.value) &&
    safeCopy(f.unit ?? "") &&
    (f.subjectType === "organization"
      ? f.subjectId === null && /^company\./i.test(f.type)
      : f.subjectType === "product" &&
        !!f.subjectId &&
        site.productIds.includes(f.subjectId) &&
        /^product\./i.test(f.type))
  );
}

const safeCopy = (s: string) => {
  const t = s.normalize("NFKC");
  return !/(?:<\s*\/?\s*[a-z!]|&(?:lt|#0*60|#x0*3c);|\b(?:[a-z][a-z\d+.-]*:\/\/|(?:mailto|javascript|data|tel|file):|www\.)|\[[^\]]*\]\s*\(|\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b|\b[a-z0-9-]+\.(?:com|net|org|io|co|cn|dev|biz|html|invalid)\b|\b[a-f0-9]{24}\b|(?:^|\s)\+\d[\d ().-]{6,}\d|\b(?:color|display|background|font-family|position|margin|padding)\s*:\s*[^;]+;|[\p{Cc}\u202a-\u202e\u2066-\u2069])/iu.test(
    t,
  );
};
const normalized = (s: string) =>
  s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const wordCount = (s: string) =>
  s.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const hardCert =
  /\b(?:ISO(?:[ -]?\d{3,5})?|CE|FDA|REACH|RoHS|FSC|BSCI|GRS|GOTS|UL|SGS|TUV|IATF|certified)\b/g;
const supplierClaim =
  /\b(?:we|our (?:factory|team|production|engineers?|technicians?))\s+(?:can\s+)?(?:offer|provide|guarantee|manufacture|assemble|test|inspect|ship|deliver|export|certify|produce|pack|customi[sz]e)\b|\b(?:ships?|dispatch(?:es)?|delivers?)\s+(?:in|within|worldwide)\b|\b(?:oem|odm|private label(?:ling)?|panel branding|samples?)\b.{0,20}\b(?:is|are)\s+(?:included|available|offered|provided|guaranteed)\b/i;
const descriptiveOem =
  /\b(?:OEM|ODM|private[- ]label(?:ling)?|panel branding|custom branding|branded orders?)\b/i;
const neutralInstruction =
  /^(?:ask|check|identify|compare|confirm|discuss|specify|review|request|share|decide|agree|outline|bring|list|plan|record|allow|verify|consider|select|choose|determine|match|include|provide|use|if|for|before|when|where)\b/i;
const sceneHistory =
  /\b(?:trusted by|as used by|already installed|installed at|customers? (?:include|achieved)|partners? include|our clients?|case stud(?:y|ies)|proven in)\b/i;

const metricTypes = {
  founded: /^company\.founded$/i,
  "export-markets": /^company\.(?:exportCountries|exportMarkets)$/i,
  "sample-lead-time": /^company\.(?:sampleLeadTime|samples)$/i,
  warranty: /^company\.warranty$/i,
};
const metricTitles = {
  founded: "Founding year",
  "export-markets": "Export markets",
  "sample-lead-time": "Sample timing",
  warranty: "Warranty",
};
const qcTitles = {
  assembly: "Assembly",
  testing: "Testing",
  inspection: "Inspection",
  packaging: "Packaging",
};
const faqTypes = {
  moq: /^product\.(?:moq|minimumOrder(?:Quantity)?)$/i,
  "lead-time": /^(?:company|product)\.(?:leadTime|shipping|delivery)$/i,
  voltage:
    /^product\.(?:voltage|power|specifications?(?:\.(?:voltage|power))?)$/i,
  compliance: /^(?:company|product)\.(?:compliance|certifications?)(?:\.|$)/i,
  samples: /^(?:company|product)\.(?:samples|sampleLeadTime)$/i,
  oem: oemType,
  warranty: /^(?:company|product)\.warranty$/i,
  shipping: /^(?:company|product)\.(?:packaging|shipping|delivery|leadTime)$/i,
};
const stepTypes: Record<(typeof coffeeProcessKeys)[number], RegExp> = {
  brief:
    /^(?:product\.(?:application|specifications?)|company\.(?:oem|odm))(?:\.|$)/i,
  specification:
    /^(?:product\.(?:material|specifications?|oem|odm)|company\.(?:oem|odm))(?:\.|$)/i,
  sample: /^(?:company|product)\.(?:samples|sampleLeadTime|oem|odm)(?:\.|$)/i,
  inspection: /^(?:company\.qc\.|product\.specifications?)/i,
  delivery:
    /^(?:company|product)\.(?:packaging|shipping|delivery|leadTime)(?:\.|$)/i,
};

type Ref = v.PageInput["refs"][number];
type Block = v.PageInput["blocks"][number];
type Item = NonNullable<Block["items"]>[number];
type Media = CoffeeHomeOutput["sections"]["hero"]["image"];
type Path = (string | number)[];
type Presentation = NonNullable<v.PageInput["presentation"]>;
type Options = {
  direction?: "primary" | "alternate";
  /** Keep the selected site's composition when regenerating or refining copy. */
  selectedDirection?: AgentSnapshotSite["designDirection"];
};

const uniqueRefs = (...groups: Ref[][]): Ref[] => [
  ...new Map(groups.flat().map((r) => [r.factId, r])).values(),
];
function invalid(path: Path, code: string): never {
  // Do not include model or source values in the durable validation feedback.
  throw new z.ZodError([
    {
      code: "custom",
      path,
      message: "Coffee homepage contract",
      params: { qualityCode: "CONTENT_COFFEE_" + code },
    },
  ]);
}
function distinct<T>(values: T[], path: Path) {
  if (new Set(values).size !== values.length) invalid(path, "DUPLICATE");
}

const visualStyles: Record<CoffeeTheme, Presentation["visualStyle"]> = {
  "precision-industrial": "industrial",
  "editorial-brand": "organic",
  "wholesale-catalog": "minimal",
  "flagship-editorial": "minimal",
};
const compositions: Record<
  CoffeeTheme,
  Omit<NonNullable<Presentation["composition"]>, "productLayout">
> = {
  "precision-industrial": {
    version: "v1",
    typography: "technical",
    palette: "graphite",
    navigation: "catalogue",
    radius: "sharp",
  },
  "editorial-brand": {
    version: "v1",
    typography: "editorial",
    palette: "ivory",
    navigation: "solutions",
    radius: "rounded",
  },
  "wholesale-catalog": {
    version: "v1",
    typography: "sans",
    palette: "cobalt",
    navigation: "catalogue",
    radius: "subtle",
  },
  "flagship-editorial": {
    version: "v1",
    typography: "sans",
    palette: "obsidian",
    navigation: "catalogue",
    surface: "light",
    headerStyle: "minimal",
    radius: "sharp",
    pack: "flagship",
  },
};

/** Strict slot/subject checks first, then shared content/composition validation. */
export function assembleCoffeeHome(
  input: unknown,
  snapshot: AgentInputSnapshot,
  options: Options = {},
): v.PageInput {
  const dto = coffeeHomeSchema.parse(input);
  const { site } = snapshot;
  if (
    !usesCoffeeHome(
      site,
      site.plan?.nodes.find((n) => n.type === "home" && n.path === "/"),
    )
  )
    invalid(["schemaVersion"], "RECIPE_REQUIRED");
  if (site.storefrontTheme && dto.themeId !== site.storefrontTheme)
    invalid(["themeId"], "THEME_MISMATCH");
  const {
    hero,
    trustBar,
    productMatrix,
    applications,
    factoryQc,
    oemProcess,
    faqRfq,
  } = dto.sections;
  const products = new Map(coffeeProducts(snapshot).map((p) => [p.id, p]));
  const facts = new Map(
    snapshot.facts
      .filter((f) => coffeePublicFact(f, site))
      .map((f) => [f.id, f]),
  );
  const assets = new Map((snapshot.coffeeAssets ?? []).map((a) => [a.id, a]));
  const context = {
    type: "home",
    productIds: site.productIds,
    language: "en",
    paths: site.plan?.nodes.map((n) => n.path) ?? [],
    identifiers: validationIdentifiers(
      site.name,
      snapshot.products,
      site.plan?.nodes,
    ),
    allowDemoFacts: site.demoMode === true,
    coffeeProducts: [...products.values()],
  };
  const at = (
    slot: keyof CoffeeHomeOutput["sections"],
    ...parts: Path
  ): Path => ["sections", slot, ...parts];
  function sources(
    refs: Ref[],
    path: Path,
    productIds: readonly string[] = [],
    org = true,
  ) {
    distinct(
      refs.map((r) => r.factId),
      path,
    );
    return refs.map((r, i) => {
      const f = facts.get(r.factId);
      if (!f || f.revision !== r.revision)
        invalid([...path, i], "FACT_NOT_AVAILABLE");
      if (
        (f.subjectType === "product" && !productIds.includes(f.subjectId!)) ||
        (f.subjectType === "organization" && !org)
      )
        invalid([...path, i], "FACT_SUBJECT");
      return f;
    });
  }
  function copy(
    text: string,
    refs: Ref[],
    path: Path,
    options: { allowCertificate?: boolean; checkClaim?: boolean } = {},
  ) {
    if (!safeCopy(text) || !/[a-z]/i.test(text))
      invalid(path, "PLAIN_ENGLISH_TEXT");
    if (
      !options.allowCertificate &&
      (text.match(hardCert) || /\bcertified\b/i.test(text))
    )
      invalid(path, "CERTIFICATION_SLOT");
    const linked = refs.map((r) => facts.get(r.factId)!);
    if (
      options.checkClaim !== false &&
      supplierClaim.test(text) &&
      !linked.some((f) => supportsText(f.value, text, 0.8))
    )
      invalid(path, "CLAIM_REQUIRED");
    // Validate each field against its own refs *before* mapping to the shared
    // PageInput buckets. A ref from a different answer or row cannot rescue it.
    const errors = validatePage(
      { title: text, metaDescription: "", refs, blocks: [] },
      linked,
      context,
    );
    if (errors.length) invalid(path, errors[0].code);
  }
  function photo(
    image: Media,
    refs: Ref[],
    path: Path,
    use: "hero" | "card" | "application" | "qc",
    productIds: string[] = [],
    evidence: AgentSnapshotFact[] = [],
  ) {
    if (!image) return {};
    const asset = assets.get(image.assetId);
    if (!asset || !asset.mime.startsWith("image/"))
      invalid([...path, "assetId"], "ASSET_NOT_AVAILABLE");
    const owners = asset.productIds;
    if (
      (use === "card" &&
        (owners.length !== 1 || owners[0] !== productIds[0])) ||
      (use !== "card" && owners.some((id) => !productIds.includes(id))) ||
      (use === "qc" &&
        !asset.concept &&
        !evidence.some(
          (f) =>
            f.source?.kind === "asset" &&
            f.source.refId === asset.id &&
            f.source.sha256 === asset.sha256,
        ))
    )
      invalid([...path, "assetId"], "ASSET_SUBJECT");
    copy(image.alt, refs, [...path, "alt"]);
    return { assetId: image.assetId, alt: image.alt };
  }
  const block = (
    key: string,
    type: Block["type"],
    purpose: NonNullable<Block["design"]>["purpose"],
    frame: NonNullable<Block["design"]>["frame"],
    fields: Partial<Block>,
  ): Block => ({
    key,
    type,
    heading: "",
    body: "",
    table: null,
    faq: [],
    assetId: null,
    alt: "",
    refs: [],
    design: {
      purpose,
      frame,
      ratio: "natural",
      fit: "contain",
      focus: "center",
      density: "comfortable",
    },
    ...fields,
  });
  const item = (
    title: string,
    body: string,
    refs: Ref[],
    fields: Partial<Item> = {},
  ): Item => ({
    title,
    body,
    refs,
    assetId: null,
    alt: "",
    href: null,
    ...fields,
  });
  const blocks: Block[] = [];

  sources(dto.seo.refs, ["seo", "refs"]);
  copy(dto.seo.title, dto.seo.refs, ["seo", "title"]);
  copy(dto.seo.metaDescription, dto.seo.refs, ["seo", "metaDescription"]);
  sources(hero.refs, at("hero", "refs"));
  if (wordCount(hero.summary) < 15 || wordCount(hero.summary) > 30)
    invalid(at("hero", "summary"), "WORD_COUNT");
  for (const field of [
    "categoryLabel",
    "headline",
    "summary",
    "secondaryActionLabel",
  ] as const) {
    if (hero[field] !== null) copy(hero[field], hero.refs, at("hero", field));
  }
  copy(
    hero.primaryAction.label,
    hero.refs,
    at("hero", "primaryAction", "label"),
  );
  const heroMedia = photo(hero.image, hero.refs, at("hero", "image"), "hero", [
    ...products.keys(),
  ]);
  if (hero.image)
    blocks.push(
      block(coffeeBlocks.hero, "image", "context", "story", {
        heading: hero.categoryLabel,
        ...heroMedia,
        refs: hero.refs,
        design: {
          purpose: "context",
          frame: "story",
          ratio: "landscape",
          fit: hero.variant === "cinematic" ? "cover" : "contain",
          focus: hero.image.focus,
          density: "comfortable",
        },
      }),
    );

  const metrics: Item[] = [];
  const certifications: Item[] = [];
  distinct(
    trustBar.items.map(({ fact }) => fact.factId),
    at("trustBar", "items"),
  );
  distinct(
    trustBar.items.filter((i) => i.kind !== "certification").map((i) => i.kind),
    at("trustBar", "items"),
  );
  for (const [i, proof] of trustBar.items.entries()) {
    const path = at("trustBar", "items", i);
    const [f] = sources([proof.fact], [...path, "fact"]);
    const value = coffeeFactDisplayValue(f);
    if (!value || value.length > 300 || !safeCopy(value))
      invalid([...path, "fact"], "PROOF_KIND");
    if (proof.kind === "certification") {
      const a = assets.get(proof.documentAssetId);
      if (
        site.demoOnly ||
        f.status !== "confirmed" ||
        !certType.test(f.type) ||
        !a ||
        a.mime !== "application/pdf" ||
        a.concept ||
        f.source?.kind !== "asset" ||
        f.source.refId !== a.id ||
        f.source.sha256 !== a.sha256 ||
        !normalized(f.source.quote ?? "").includes(normalized(f.value))
      )
        invalid([...path, "documentAssetId"], "CERTIFICATE_SOURCE");
      // The PDF remains fact provenance; SiteBlock image fields never expose a
      // private PDF. Fact locking and source deletion protection remain active.
      certifications.push(item("Certification", value, [proof.fact]));
    } else {
      if (
        !metricTypes[proof.kind].test(f.type) ||
        (proof.kind === "founded" &&
          (!/^(?:18|19|20)\d{2}$/.test(value) ||
            +value > new Date().getUTCFullYear())) ||
        (proof.kind === "export-markets" &&
          !/^[1-9]\d{0,3}\s+(?:markets|countries|regions)$/i.test(value)) ||
        (proof.kind === "sample-lead-time" &&
          !/^\d+(?:\s*[-–—]\s*\d+)?\s*(?:business\s+)?(?:days?|weeks?|hours?)\b/i.test(
            value,
          ))
      )
        invalid([...path, "fact"], "PROOF_KIND");
      metrics.push(item(metricTitles[proof.kind], value, [proof.fact]));
    }
  }
  if (metrics.length)
    blocks.push(
      block(coffeeBlocks.metrics, "metrics", "evidence", "band", {
        heading: "Supplier facts",
        items: metrics,
        layout: "band",
      }),
    );
  if (certifications.length)
    blocks.push(
      block(coffeeBlocks.certifications, "certifications", "evidence", "band", {
        heading: "Documented certifications",
        items: certifications,
        layout: "band",
      }),
    );

  sources(productMatrix.refs, at("productMatrix", "refs"));
  copy(
    productMatrix.heading,
    productMatrix.refs,
    at("productMatrix", "heading"),
  );
  distinct(
    productMatrix.cards.map((c) => c.productId),
    at("productMatrix", "cards"),
  );
  distinct(
    productMatrix.cards.map((c) => normalized(c.pitch)),
    at("productMatrix", "cards"),
  );
  const cardIds = productMatrix.cards.map((c) => c.productId);
  const rows: string[][] = [];
  const specRefs: Ref[] = [];
  const cards = productMatrix.cards.map((card, i) => {
    const path = at("productMatrix", "cards", i);
    const product = products.get(card.productId);
    if (!product) invalid([...path, "productId"], "PRODUCT_NOT_PLANNED");
    sources(card.refs, [...path, "refs"], [product.id]);
    if (wordCount(card.pitch) < 15 || wordCount(card.pitch) > 30)
      invalid([...path, "pitch"], "WORD_COUNT");
    if (
      (card.pitch.match(/[!?]|\.(?=\s+[A-Z])|\n/g) ?? []).length > 1 ||
      intactSentences(card.pitch) !== card.pitch
    )
      invalid([...path, "pitch"], "PITCH_SENTENCE");
    distinct(
      card.specs.map((s) => s.key),
      [...path, "specs"],
    );
    distinct(
      card.specs.map((s) => s.fact.factId),
      [...path, "specs"],
    );
    for (const [j, spec] of card.specs.entries()) {
      const [f] = sources(
        [spec.fact],
        [...path, "specs", j, "fact"],
        [product.id],
        false,
      );
      const value = coffeeSpecValue(spec.key, f);
      if (!value || !safeCopy(value))
        invalid([...path, "specs", j, "fact"], "SPEC_KIND_OR_UNIT");
      rows.push([product.name, COFFEE_SPEC_LABELS[spec.key], value]);
      specRefs.push(spec.fact);
    }
    const refs = uniqueRefs(
      card.refs,
      card.specs.map((s) => s.fact),
    );
    copy(card.pitch, refs, [...path, "pitch"]);
    return item(product.name, card.pitch, refs, {
      href: product.path,
      ...photo(card.image, refs, [...path, "image"], "card", [product.id]),
    });
  });
  const matrixRows = productMatrix.variant === "spec-rows";
  blocks.push(
    block(
      coffeeBlocks.products,
      "product-grid",
      "discovery",
      matrixRows ? "index" : "gallery",
      {
        heading: productMatrix.heading,
        refs: uniqueRefs(productMatrix.refs, specRefs),
        items: cards,
        layout: matrixRows ? "compact" : "cards",
        table: rows.length
          ? { columns: ["Model", "Specification", "Value"], rows }
          : null,
      },
    ),
  );

  sources(applications.refs, at("applications", "refs"));
  copy(applications.heading, applications.refs, at("applications", "heading"));
  distinct(
    applications.items.map((s) => s.scene),
    at("applications", "items"),
  );
  distinct(
    applications.items.map((s) => normalized(s.heading)),
    at("applications", "items"),
  );
  distinct(
    applications.items.map((s) => normalized(s.buyerGuidance)),
    at("applications", "items"),
  );
  const scenes = applications.items.map((scene, i) => {
    const path = at("applications", "items", i);
    distinct(scene.productIds, [...path, "productIds"]);
    if (scene.productIds.some((id) => !cardIds.includes(id)))
      invalid([...path, "productIds"], "PRODUCT_NOT_IN_MATRIX");
    sources(scene.refs, [...path, "refs"], scene.productIds);
    if (
      sceneHistory.test(scene.heading + " " + scene.buyerGuidance) ||
      supplierClaim.test(scene.buyerGuidance)
    )
      invalid([...path, "buyerGuidance"], "APPLICATION_GUIDANCE");
    copy(scene.heading, scene.refs, [...path, "heading"]);
    copy(scene.buyerGuidance, scene.refs, [...path, "buyerGuidance"]);
    const models = scene.productIds.map((id) => products.get(id)!);
    return item(
      scene.heading,
      scene.buyerGuidance +
        (models.length > 1
          ? " Compare: " + models.map((p) => p.name).join(", ") + "."
          : ""),
      scene.refs,
      {
        href: models[0].path,
        ...photo(
          scene.image,
          scene.refs,
          [...path, "image"],
          "application",
          scene.productIds,
        ),
      },
    );
  });
  blocks.push(
    block(
      coffeeBlocks.applications,
      "features",
      "selection",
      matrixRows ? "band" : "index",
      { heading: applications.heading, items: scenes, refs: applications.refs },
    ),
  );

  sources(factoryQc.refs, at("factoryQc", "refs"));
  copy(factoryQc.heading, factoryQc.refs, at("factoryQc", "heading"));
  distinct(
    factoryQc.items.map((q) => q.stage),
    at("factoryQc", "items"),
  );
  const qc = factoryQc.items.map((q, i) => {
    const path = at("factoryQc", "items", i);
    const evidence = sources(q.refs, [...path, "refs"]);
    if (
      evidence.some(
        (f) => qcType.exec(f.type)?.[1]?.toLowerCase() !== q.stage,
      ) ||
      !evidence.some((f) => normalized(q.body) === normalized(f.value))
    )
      invalid([...path, "body"], "QC_QUOTE_REQUIRED");
    copy(q.heading, q.refs, [...path, "heading"]);
    copy(q.body, q.refs, [...path, "body"], { checkClaim: false });
    // The public heading identifies the sourced phase. An image is merely an
    // illustration unless it is the already reviewed asset underlying a fact.
    return item(
      qcTitles[q.stage],
      q.body,
      q.refs,
      photo(q.image, q.refs, [...path, "image"], "qc", [], evidence),
    );
  });
  if (qc.length)
    blocks.push(
      block(coffeeBlocks.qc, "evidence", "evidence", "story", {
        heading: factoryQc.heading,
        items: qc,
        refs: factoryQc.refs,
      }),
    );
  if (!metrics.length && !certifications.length && !qc.length)
    blocks.push(
      block(coffeeBlocks.guide, "text", "selection", "band", {
        heading: "Check the installation before choosing equipment",
        body: "Sketch the counter and note where water, drainage and power enter the station. Check the path from grinder to machine to pickup, including room to clean behind the equipment and reach service panels. Keep the installation notes with your shortlist so your installer and purchasing team can compare the same requirements before you ask for a quote.",
      }),
    );

  const processRefs = sources(
    oemProcess.refs,
    at("oemProcess", "refs"),
    cardIds,
  );
  distinct(
    oemProcess.steps.map((s) => s.key),
    at("oemProcess", "steps"),
  );
  distinct(
    oemProcess.steps.map((s) => normalized(s.body)),
    at("oemProcess", "steps"),
  );
  if (
    !["brief", "specification", "delivery"].every((key) =>
      oemProcess.steps.some((s) => s.key === key),
    )
  )
    invalid(at("oemProcess", "steps"), "PROCESS_KEYS");
  const sourcing = oemProcess.mode === "sourcing-guidance";
  if (
    sourcing &&
    (descriptiveOem.test(oemProcess.heading) ||
      processRefs.some((f) => oemType.test(f.type)))
  )
    invalid(at("oemProcess", "mode"), "SOURCING_ONLY");
  if (
    !sourcing &&
    ![
      ...processRefs,
      ...oemProcess.steps.flatMap((step, i) =>
        sources(step.refs, at("oemProcess", "steps", i, "refs"), cardIds),
      ),
    ].some((f) => oemType.test(f.type))
  )
    invalid(at("oemProcess", "mode"), "OEM_SOURCE_REQUIRED");
  copy(oemProcess.heading, oemProcess.refs, at("oemProcess", "heading"));
  const steps = oemProcess.steps.map((step, i) => {
    const path = at("oemProcess", "steps", i);
    const linked = sources(step.refs, [...path, "refs"], cardIds);
    if (
      linked.some((f) => !stepTypes[step.key].test(f.type)) ||
      (sourcing &&
        (descriptiveOem.test(step.title + " " + step.body) ||
          supplierClaim.test(step.body) ||
          !neutralInstruction.test(step.body)))
    )
      invalid(path, "PROCESS_STEP_SCOPE");
    copy(step.title, step.refs, [...path, "title"]);
    copy(step.body, step.refs, [...path, "body"]);
    return { key: step.key, item: item(step.title, step.body, step.refs) };
  });
  blocks.push(
    block(coffeeBlocks.process, "process", "process", "steps", {
      heading: oemProcess.heading,
      refs: oemProcess.refs,
      items: coffeeProcessKeys.flatMap((key) =>
        steps.filter((s) => s.key === key).map((s) => s.item),
      ),
    }),
  );

  sources(faqRfq.refs, at("faqRfq", "refs"));
  copy(faqRfq.heading, faqRfq.refs, at("faqRfq", "heading"));
  distinct(
    faqRfq.questions.map((q) => q.topic),
    at("faqRfq", "questions"),
  );
  distinct(
    faqRfq.questions.map((q) => normalized(q.question.replace(/[?!.,]$/g, ""))),
    at("faqRfq", "questions"),
  );
  const faq = faqRfq.questions.map((q, i) => {
    const path = at("faqRfq", "questions", i);
    const linked = sources(q.refs, [...path, "refs"], cardIds);
    if (linked.some((f) => !faqTypes[q.topic].test(f.type)))
      invalid([...path, "refs"], "FAQ_FACT_TOPIC");
    copy(q.question, q.refs, [...path, "question"]);
    copy(q.answer, q.refs, [...path, "answer"]);
    return { question: q.question, answer: q.answer, detail: "" };
  });
  blocks.push(
    block(coffeeBlocks.faq, "faq", "conversion", "index", {
      heading: faqRfq.heading,
      faq,
      refs: uniqueRefs(faqRfq.refs, ...faqRfq.questions.map((q) => q.refs)),
    }),
  );
  sources(faqRfq.inquiry.refs, at("faqRfq", "inquiry", "refs"));
  copy(
    faqRfq.inquiry.heading,
    faqRfq.inquiry.refs,
    at("faqRfq", "inquiry", "heading"),
  );
  copy(
    faqRfq.inquiry.lead,
    faqRfq.inquiry.refs,
    at("faqRfq", "inquiry", "lead"),
  );

  const direction = options.selectedDirection;
  const composition = direction?.composition ?? {
    ...compositions[dto.themeId],
    // Even an explicitly selected theme allows two different section rhythms.
    navigation:
      options.direction === "alternate"
        ? ("capabilities" as const)
        : compositions[dto.themeId].navigation,
    productLayout: matrixRows ? ("rows" as const) : ("cards" as const),
  };
  const page = v.pageInput.parse({
    title: dto.seo.title,
    metaDescription: dto.seo.metaDescription,
    presentation: {
      navigationLabel: "Home",
      headline: hero.headline,
      summary: hero.summary,
      primaryActionLabel: hero.primaryAction.label,
      primaryActionTarget: "inquiry",
      inquiryHeading: faqRfq.inquiry.heading,
      inquiryLead: faqRfq.inquiry.lead,
      visualStyle: direction?.visualStyle ?? visualStyles[dto.themeId],
      heroLayout: hero.image
        ? hero.variant === "cinematic"
          ? "panorama"
          : "split"
        : "stacked",
      density: direction?.density ?? (matrixRows ? "compact" : "comfortable"),
      composition,
      designNotes: "S38 coffee homepage; content remains an unapproved draft.",
    },
    refs: uniqueRefs(dto.seo.refs, hero.refs, faqRfq.inquiry.refs),
    blocks,
  });
  const issues = validatePage(page, snapshot.facts, {
    ...context,
    brandName: site.name,
    requireComposition: true,
  });
  if (issues.length)
    throw new z.ZodError(
      issues.map((issue) => ({
        code: "custom",
        path: ["page", ...issue.field.split(".")],
        message: "Homepage quality requirement",
        params: {
          qualityCode: issue.code.startsWith("CONTENT_")
            ? issue.code
            : `CONTENT_${issue.code}`,
        },
      })),
    );
  return page;
}
