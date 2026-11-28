import type { ClientSession } from "mongoose";
import { Parser } from "htmlparser2";
import { z } from "zod";
import { AppError, ensure } from "../errors";
import { Asset, FactSheet, Product, SitePage } from "../models";
import { sha } from "./catalog.service";
import { hasBrokenFragment } from "./copy-integrity";
import {
  validatePage,
  validationIdentifiers,
  type Issue,
} from "./page-validation.service";
import { ownSite, pageData } from "./sites.service";
import {
  renderStaticPage,
  type Snapshot,
  type SnapshotPage,
} from "./static-template.service";
import {
  factRef,
  pageInput,
  type PageInput,
} from "../validators/sites.validator";

const heroFields = {
  headline: 100,
  summary: 240,
  primaryActionLabel: 32,
} as const;
const pitchGridKey = "s38-canvas-product-grid";
const targetPattern =
  /^(?:headline|summary|primaryActionLabel|block:[a-z][a-z0-9-]{0,59}:(?:heading|body)|product:[a-f0-9]{24}:pitch)$/;
const forbiddenCopy =
  /(?:[<>]|\b(?:https?|mailto|javascript|data):|\bwww\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}|\[[^\]\n]+\]\([^)]+\)|^\s*```|\b(?:api[ _-]?key|access[ _-]?token|password|secret|bearer)\s*[:=])/im;
export const suggestionInput = z
  .object({
    pageId: z.string().regex(/^[a-f0-9]{24}$/),
    expectedSiteRevision: z.number().int().min(1),
    expectedPageRevision: z.number().int().min(1),
    target: z.string().regex(targetPattern),
    intent: z.enum(["concise", "buyer-value", "qualification", "custom"]),
    instructions: z
      .string()
      .trim()
      .max(400)
      .refine((text) => !forbiddenCopy.test(text))
      .optional(),
    consent: z.literal(true),
  })
  .strict()
  .refine((d) => d.intent !== "custom" || !!d.instructions);
export type SuggestionInput = z.infer<typeof suggestionInput>;
export type SourcePointer = Pick<
  SuggestionInput,
  "pageId" | "expectedSiteRevision" | "expectedPageRevision" | "target"
>;
type FactRef = z.infer<typeof factRef>;
export const suggestionResult = z
  .object({
    text: z.string().trim().min(1).max(6000),
    refs: z.array(factRef).max(12),
  })
  .strict();
export type SuggestionResult = z.infer<typeof suggestionResult>;

type Field = {
  text: string;
  max: number;
  multiline: boolean;
  path: string;
  refs: FactRef[];
  apply: (text: string) => PageInput;
};

function pickField(
  data: PageInput,
  target: string,
  detail?: SnapshotPage,
): Field | null {
  const hero = target as keyof typeof heroFields;
  if (Object.hasOwn(heroFields, target) && data.presentation) {
    const presentation = data.presentation;
    return {
      text: presentation[hero],
      max: heroFields[hero],
      multiline: false,
      path: `presentation.${hero}`,
      refs: data.refs,
      apply: (text) => ({
        ...data,
        presentation: { ...presentation, [hero]: text },
      }),
    };
  }
  const [kind, keyOrId, prop] = target.split(":");
  if (kind === "block" && (prop === "heading" || prop === "body")) {
    const block = data.blocks.find((b) => b.key === keyOrId);
    if (!block) return null;
    return {
      text: block[prop],
      max: prop === "heading" ? 160 : 6000,
      multiline: prop === "body",
      path: `blocks.${block.key}.${prop}`,
      refs: block.refs,
      apply: (text) => ({
        ...data,
        blocks: data.blocks.map((b) =>
          b === block ? { ...block, [prop]: text } : b,
        ),
      }),
    };
  }
  if (kind === "product" && detail && keyOrId === detail.productId) {
    const grid = data.blocks.find(
      (b) => b.type === "product-grid" && b.key === pitchGridKey,
    );
    if (!grid?.items) return null;
    const items = grid.items;
    const index = items.findIndex((i) => i.href === detail.path);
    if (index < 0 || items.slice(index + 1).some((i) => i.href === detail.path))
      return null;
    const item = items[index];
    return {
      text: item.body,
      max: 1200,
      multiline: true,
      path: `blocks.${grid.key}.items.${index}`,
      refs: [...grid.refs, ...item.refs],
      apply: (text) => ({
        ...data,
        blocks: data.blocks.map((b) =>
          b === grid
            ? {
                ...grid,
                items: items.map((i) =>
                  i === item ? { ...item, body: text } : i,
                ),
              }
            : b,
        ),
      }),
    };
  }
  return null;
}

function renderedField(snapshot: Snapshot, target: string) {
  const matches: string[] = [];
  let inside = "";
  const parser = new Parser({
    onopentag: (tag, attrs) => {
      if (attrs["data-canvas-field"] === target) {
        matches.push("");
        inside = tag;
      } else if (inside && tag === "br") matches[matches.length - 1] += "\n";
    },
    ontext: (text) => {
      if (inside) matches[matches.length - 1] += text;
    },
    onclosetag: (tag) => {
      if (inside === tag) inside = "";
    },
  });
  parser.end(renderStaticPage(snapshot, snapshot.pages[0], { canvas: true }));
  return matches.length === 1 ? matches[0] : null;
}

export async function currentSuggestionSource(
  siteId: string,
  source: SourcePointer,
  session: ClientSession,
) {
  const site = await ownSite(siteId, session);
  const page = await SitePage.findOne({ _id: source.pageId, siteId }).session(
    session,
  );
  ensure(page, 404, "NOT_FOUND");
  const nodes: Array<{
    key: string;
    path: string;
    type: string;
    title: string;
    productId: string | null;
    parentKey?: string | null;
  }> = site.plan?.nodes ?? [];
  const inPlan = (p: {
    nodeKey: string;
    type: string;
    path: string;
    productId?: unknown;
  }) =>
    nodes.some(
      (n) =>
        n.key === p.nodeKey &&
        n.type === p.type &&
        n.path === p.path &&
        String(n.productId ?? "") === String(p.productId ?? ""),
    );
  ensure(
    site.status !== "archived" &&
      site.revision === source.expectedSiteRevision &&
      page.revision === source.expectedPageRevision &&
      inPlan(page),
    409,
    "SOURCE_CHANGED",
  );

  const data = await pageData(page, session);
  const allProducts = await Product.find({
    _id: { $in: site.productIds },
    status: { $ne: "archived" },
    crmSourceStatus: { $nin: ["archived", "withdrawn"] },
  })
    .select("name category assetIds")
    .session(session);
  const products = allProducts.map((p) => ({
    id: String(p._id),
    name: String(p.name),
    category: p.category == null ? null : String(p.category),
    assetIds: (p.assetIds ?? []).map(String) as string[],
  }));
  const ownProductId = page.productId ? String(page.productId) : null;
  ensure(
    !ownProductId || products.some((p) => p.id === ownProductId),
    409,
    "SOURCE_CHANGED",
  );
  const current: SnapshotPage = {
    ...data,
    id: source.pageId,
    type: page.type,
    path: page.path,
    productId: ownProductId,
  };
  const pages: SnapshotPage[] = [current];
  const others = await SitePage.find({ siteId, _id: { $ne: page._id } })
    .select("nodeKey title type path productId presentation")
    .session(session);
  for (const row of others) {
    if (!inPlan(row)) continue;
    pages.push({
      id: String(row._id),
      path: row.path,
      type: row.type,
      title: row.title,
      productId: row.productId ? String(row.productId) : null,
      presentation: row.presentation || undefined,
      blocks: [],
    });
  }
  const detail = /^product:/.test(source.target)
    ? pages.find(
        (p) =>
          p.type === "product" && p.productId === source.target.split(":")[1],
      )
    : undefined;
  const field = pickField(data, source.target, detail);
  ensure(
    field && field.text.trim().length > 0 && !forbiddenCopy.test(field.text),
    409,
    "CANVAS_TARGET_UNAVAILABLE",
  );
  const ids = Array.from(
    new Set(
      data.blocks
        .flatMap((b) => [b.assetId, ...(b.items ?? []).map((i) => i.assetId)])
        .filter((id): id is string => !!id),
    ),
  );
  const assets: Snapshot["assets"] = {};
  for (const a of await Asset.find({ _id: { $in: ids } }).session(session))
    assets[String(a._id)] = {
      path: `/api/v1/assets/${a._id}`,
      width: a.width ?? 640,
      height: a.height ?? 480,
      mime: a.mime,
    };
  const snapshot: Snapshot = {
    site: {
      name: String(site.name),
      language: site.language,
      templateId: site.templateId,
      buyerProfile: site.buyerProfile,
      demoOnly: site.demoOnly,
      storefrontTheme: site.storefrontTheme,
      storefrontRecipe: site.storefrontRecipe,
      designDirection: site.designDirection,
      plan: { ...site.plan, nodes },
    },
    pages,
    products,
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    assets,
    facts: [],
    createdAt: "",
  };
  ensure(
    renderedField(snapshot, source.target)?.trim(),
    409,
    "CANVAS_TARGET_UNAVAILABLE",
  );

  const byFact = new Map<string, FactRef>();
  for (const ref of field.refs) {
    const old = byFact.get(ref.factId);
    ensure(!old || old.revision === ref.revision, 409, "SOURCE_CHANGED");
    byFact.set(ref.factId, ref);
  }
  const refs = [...byFact.values()].sort((a, b) =>
    a.factId.localeCompare(b.factId),
  );
  const matchedProduct = detail?.productId ?? ownProductId;
  const availableFactRows = await FactSheet.find({
    _id: { $in: refs.map((r) => r.factId) },
  })
    .select(
      "type value unit subjectId subjectType status revision demoOnly source.kind",
    )
    .session(session);
  const facts = refs
    .map((ref) => {
      const row = availableFactRows.find((f) => String(f._id) === ref.factId);
      ensure(row && row.revision === ref.revision, 409, "SOURCE_CHANGED");
      if (
        row.status === "candidate" &&
        (row.demoOnly || row.source?.kind === "demo-fixture") &&
        site.demoOnly
      )
        return null; // Demo-only facts are not sent and may not be cited by a candidate.
      ensure(
        row.status === "confirmed" &&
          !row.demoOnly &&
          row.source?.kind !== "demo-fixture",
        409,
        "SOURCE_CHANGED",
      );
      const subjectId = row.subjectId ? String(row.subjectId) : null;
      if (
        row.subjectType !== "organization" &&
        (!subjectId || subjectId !== matchedProduct)
      )
        return null;
      // Do not include source quotes, account/contact data, or private fact types
      // in the model prompt. The small allow-list covers supported product claims.
      const type = String(row.type);
      if (
        !/^(?:product\.(?:spec(?:ification|s)?(?:\.[a-zA-Z0-9]+)?|materials?|sizes?|model|finish|application|certifications?|moq|leadTime|packaging|samples?|oem|capacity|warranty)|company\.(?:founded(?:Year)?|capacity|certifications?))$/i.test(
          type,
        )
      )
        return null;
      const value = String(row.value);
      const unit = row.unit ? String(row.unit) : null;
      if (forbiddenCopy.test(value) || (unit && forbiddenCopy.test(unit)))
        return null;
      return {
        ...ref,
        id: ref.factId,
        subjectId,
        subjectType: String(row.subjectType),
        type,
        value,
        unit,
        status: "confirmed",
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);
  const language = String(site.language ?? "en");
  const names = products
    .filter((p) => p.id === matchedProduct)
    .map((p) => p.name);
  // Limit model-code exemptions to the target's own identifiers; the current
  // organization name is also an identifier, but other SKU names are not.
  const identifiers = validationIdentifiers(site.name, names);
  const hash = sha(
    JSON.stringify({
      siteRevision: site.revision,
      planRevision: site.planRevision,
      planHash: site.confirmedPlanHash ?? null,
      pageRevision: page.revision,
      type: page.type,
      path: page.path,
      productId: ownProductId,
      detail: detail
        ? { id: detail.id, path: detail.path, productId: detail.productId }
        : null,
      source: data,
      language,
      facts,
      refs,
      identifiers,
    }),
  );
  return {
    snapshot,
    field,
    hash,
    facts: facts.slice(0, 12),
    language,
    identifiers,
    productId: matchedProduct,
    pageType: String(page.type),
  };
}

export type SuggestionSource = Awaited<
  ReturnType<typeof currentSuggestionSource>
>;

export async function requireUnchangedSource(
  siteId: string,
  source: SourcePointer & { hash: string },
  session: ClientSession,
) {
  try {
    const out = await currentSuggestionSource(siteId, source, session);
    ensure(out.hash === source.hash, 409, "SOURCE_CHANGED");
    return out;
  } catch (e) {
    if (
      e instanceof AppError &&
      ["NOT_FOUND", "CANVAS_TARGET_UNAVAILABLE"].includes(e.code)
    )
      throw new AppError(409, "SOURCE_CHANGED");
    throw e;
  }
}

export function validateSuggestion(
  raw: unknown,
  source: SuggestionSource,
  target: string,
): SuggestionResult | null {
  const parsed = suggestionResult.safeParse(raw);
  if (!parsed.success) return null;
  const { text, refs } = parsed.data;
  if (
    text.length > source.field.max ||
    text === source.field.text.trim() ||
    [...text].some(
      (c) => /\p{Cc}/u.test(c) && !["\n", "\r", "\t"].includes(c),
    ) ||
    (!source.field.multiline && /[\r\n]/.test(text)) ||
    forbiddenCopy.test(text) ||
    hasBrokenFragment(text, source.identifiers) ||
    new Set(refs.map((r) => r.factId)).size !== refs.length
  )
    return null;
  const facts = source.facts.filter((f) =>
    refs.some((r) => r.factId === f.id && r.revision === f.revision),
  );
  if (facts.length !== refs.length) return null;
  const patch = source.field.apply(text);
  if (!pageInput.safeParse(patch).success) return null;
  const [scope, key, property] = source.field.path.split(".");
  const productItem = property === "items";
  const issuePath = productItem ? `blocks.${key}.items.0` : source.field.path;
  const issueForLeaf = (issue: Issue) => issue.field === issuePath;
  const hero = scope === "presentation";
  // Validate the selected copy through the actual field rules. Isolate it so
  // unrelated invalid siblings never fill the global issue cap first.
  const scopedBlocks: PageInput["blocks"] = hero
    ? []
    : [
        {
          key,
          type: productItem ? "product-grid" : "text",
          heading: property === "heading" ? text : "",
          body: property === "body" ? text : "",
          alt: "",
          assetId: null,
          table: null,
          faq: [],
          refs: productItem ? [] : refs,
          ...(productItem
            ? {
                items: [
                  {
                    title: "",
                    body: text,
                    href: null,
                    assetId: null,
                    alt: "",
                    refs,
                  },
                ],
              }
            : {}),
        },
      ];
  // Keep current editorial checks enabled even for older pages which do not
  // normally opt into them. A synthetic inquiry heading never leaves memory.
  const validationPage: PageInput = {
    title: "Field check",
    metaDescription: "",
    refs: hero ? refs : [],
    blocks: scopedBlocks,
    presentation: {
      headline: "",
      summary: "",
      primaryActionLabel: "",
      navigationLabel: "",
      heroLayout: "stacked",
      visualStyle: "minimal",
      designNotes: "",
      ...(hero ? { [key]: text } : {}),
      inquiryHeading: "Inquiry",
    },
  };
  const issues = validatePage(validationPage, facts, {
    type: source.pageType,
    productId: source.productId,
    productIds: source.productId ? [source.productId] : [],
    language: source.language,
    allowDemoFacts: false,
    identifiers: source.identifiers,
  });
  if (issues.some(issueForLeaf)) return null;
  // The suggestion must leave the same editable target visible on reload.
  const previous = source.snapshot.pages[0];
  const replaced: Snapshot = {
    ...source.snapshot,
    pages: [{ ...previous, ...patch }, ...source.snapshot.pages.slice(1)],
  };
  if (renderedField(replaced, target) !== text) return null;
  return { text, refs };
}
