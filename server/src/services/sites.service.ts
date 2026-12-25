import fs from "node:fs/promises";
import path from "node:path";
import {
  renderStaticPage,
  storefrontMode,
  storefrontBrand,
  pageComposition,
  pageLayout,
  pageCreative,
  type Snapshot,
} from "./static-template.service";
import {
  compileBespokePage,
  extractBespokeReferences,
} from "./bespoke-compiler.service";
import { compileCreativeDesign } from "./creative-compiler.service";
import { needsEditorialLayout } from "./section-design.service";
import type { StaticRenderOptions } from "./canvas-render";
import { assertSiteEditable } from "./publication-lock.service";
import mongoose from "mongoose";
import {
  Site,
  SitePage,
  SitePageRevision,
  SiteBlock,
  Product,
  FactSheet,
  Asset,
  AgentRun,
  AuditLog,
} from "../models";
import { runIdentity, tenantContext } from "../models/tenant-context";
import { Organization } from "../models";
import { plans } from "../constants/plans";
import { ensure, AppError } from "../errors";
import * as v from "../validators/sites.validator";
import { pinAssets, productDto, factDto, sha } from "./catalog.service";
import {
  CONTENT_VALIDATION_VERSION,
  validatePage,
  validationIdentifiers,
  coffeeProductBindings,
  renderPage,
  isDemoFact,
  type Issue,
} from "./page-validation.service";
export async function ownSite(id: string, session?: mongoose.ClientSession) {
  const s = await Site.findById(id).session(session ?? null);
  ensure(s, 404, "NOT_FOUND");
  return s;
}
export function siteDto(s: any) {
  return {
    id: String(s._id),
    revision: s.revision,
    ...(s.renderMode === "bespoke" ? { renderMode: "bespoke" as const } : {}),
    ...(Array.isArray(s.styleReferenceAssetIds) && s.styleReferenceAssetIds.length
      ? { styleReferenceAssetIds: s.styleReferenceAssetIds.map(String) }
      : {}),
    ...(s.bespokeDesignSystem
      ? { bespokeDesignSystem: s.bespokeDesignSystem }
      : {}),
    ...(s.buyerProfile ? { buyerProfile: s.buyerProfile } : {}),
    ...(s.brandChannels ? { brandChannels: s.brandChannels } : {}),
    ...(s.designDirection ? { designDirection: s.designDirection } : {}),
    ...(s.businessBrief ? { businessBrief: s.businessBrief } : {}),
    // S35: optional flags are omitted when off so existing DTOs/snapshots keep their shape.
    ...(s.demoMode ? { demoMode: true } : {}),
    ...(s.demoOnly ? { demoOnly: true } : {}),
    ...(s.storefrontTheme ? { storefrontTheme: s.storefrontTheme } : {}),
    ...(s.skillId ? { skillId: s.skillId } : {}),
    ...(s.storefrontRecipe ? { storefrontRecipe: s.storefrontRecipe } : {}),
    ...(s.autoImages ? { autoImages: true } : {}),
    ...(s.autoImages && s.autoRestyle ? { autoRestyle: true } : {}),
    ...(s.isLocaleClone ? { isLocaleClone: true } : {}),
    ...(s.localeGroupId ? { localeGroupId: String(s.localeGroupId) } : {}),
    name: s.name,
    templateId: s.templateId,
    targetMarkets: s.targetMarkets,
    language: s.language,
    brandColor: s.brandColor,
    logoId: s.logoId ? String(s.logoId) : null,
    productIds: s.productIds.map(String),
    status: s.status,
    planRevision: s.planRevision,
    plan: s.plan ?? null,
    planConfirmed:
      !!s.plan && s.confirmedPlanHash === sha(JSON.stringify(s.plan)),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}
export async function saveSite(
  input: unknown,
  actor: string,
  id?: string,
  revision?: number,
) {
  const data = v.siteInput.parse(input);
  let result: any;
  const orgId = tenantContext()!.organizationId;
  await mongoose.connection.transaction(async (session) => {
    const org = await runIdentity(() =>
      Organization.findOneAndUpdate(
        { _id: orgId },
        { $inc: { siteLock: 1 } },
        { session, new: true },
      ),
    );
    ensure(org, 404, "NOT_FOUND");
    if (data.logoId) await pinAssets([data.logoId], session);
    if (data.styleReferenceAssetIds?.length) {
      await pinAssets(data.styleReferenceAssetIds, session);
      ensure(
        (await Asset.countDocuments({
          _id: { $in: data.styleReferenceAssetIds },
          status: "ready",
          mime: /^image\//,
        }).session(session)) === data.styleReferenceAssetIds.length,
        400,
        "FILE_INVALID",
      );
    }
    ensure(
      (await Product.countDocuments({
        _id: { $in: data.productIds },
        status: { $ne: "archived" },
        crmSourceStatus: { $nin: ["archived", "withdrawn"] },
      }).session(session)) === data.productIds.length,
      404,
      "NOT_FOUND",
    );
    if (id) {
      const before = await ownSite(id, session);
      await assertSiteEditable(id, session);
      ensure(!before.storefrontRecipe || data.language === "en", 400, "STOREFRONT_RECIPE_LANGUAGE");
      if (before.status === "archived" && data.status !== "archived") {
        const cap = plans[(org.plan ?? "trial") as keyof typeof plans].sites;
        ensure(
          (await Site.countDocuments({ status: { $ne: "archived" } }).session(
            session,
          )) < cap,
          409,
          "SITE_LIMIT",
        );
      }
      ensure(
        !(await AgentRun.exists({ siteId: id, active: true }).session(session)),
        409,
        "STEP_BUSY",
      );
      const structuralChanged =
        before.name !== data.name ||
        before.templateId !== data.templateId ||
        before.language !== data.language ||
        (before.businessBrief ?? "") !== (data.businessBrief ?? "") ||
        JSON.stringify(before.targetMarkets ?? []) !==
          JSON.stringify(data.targetMarkets ?? []) ||
        JSON.stringify((before.productIds ?? []).map(String)) !==
          JSON.stringify(data.productIds) ||
        JSON.stringify(before.buyerProfile ?? null) !==
          JSON.stringify(data.buyerProfile ?? null);
      const unsetFields: Record<string, 1> = {};
      if (structuralChanged) {
        unsetFields.confirmedPlanHash = 1;
        unsetFields.designDirection = 1;
      }
      if (!data.brandChannels) unsetFields.brandChannels = 1;
      result = await Site.findOneAndUpdate(
        { _id: id, revision },
        {
          $set: data,
          $inc: { revision: 1 },
          ...(Object.keys(unsetFields).length ? { $unset: unsetFields } : {}),
        },
        { session, new: true },
      );
      ensure(result, 409, "REVISION_CONFLICT");
    } else {
      const cap = plans[(org.plan ?? "trial") as keyof typeof plans].sites;
      ensure(
        (await Site.countDocuments({ status: { $ne: "archived" } }).session(
          session,
        )) < cap,
        409,
        "SITE_LIMIT",
      );
      [result] = await Site.create([data], { session });
    }
    await AuditLog.create(
      [
        {
          action: id ? "site.edited" : "site.created",
          actorId: actor,
          targetId: String(result._id),
        },
      ],
      { session },
    );
  });
  return siteDto(result);
}
export function validatePlan(input: unknown, site: any) {
  const data = v.plan.parse(input);
  for (const node of data.nodes)
    node.path = node.path === "/" ? "/" : node.path.replace(/\/+$/, "");
  const keys = new Set(data.nodes.map((n) => n.key)),
    paths = new Set(data.nodes.map((n) => n.path));
  ensure(
    keys.size === data.nodes.length && paths.size === data.nodes.length,
    400,
    "PLAN_INVALID",
  );
  ensure(
    data.nodes.filter(
      (n) => n.type === "home" && n.path === "/" && !n.parentKey,
    ).length === 1,
    400,
    "PLAN_INVALID",
  );
  for (const n of data.nodes) {
    ensure(
      /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/?)*$/.test(n.path) &&
        !/^\/(?:api|public|admin)(?:\/|$)/.test(n.path),
      400,
      "PLAN_INVALID",
    );
    ensure(
      n.type !== "product" ||
        (n.productId && site.productIds.map(String).includes(n.productId)),
      400,
      "PLAN_INVALID",
    );
    ensure(n.type === "product" || !n.productId, 400, "PLAN_INVALID");
    let p = n.parentKey;
    const seen = new Set([n.key]);
    let depth = 0;
    while (p) {
      ensure(keys.has(p) && !seen.has(p) && ++depth <= 4, 400, "PLAN_INVALID");
      seen.add(p);
      p = data.nodes.find((x) => x.key === p)!.parentKey;
    }
  }
  if (data.strategy) {
    const assigned = data.strategy.navigation.flatMap((g) => g.nodeKeys);
    ensure(
      new Set(assigned).size === assigned.length &&
        assigned.every(
          (k) =>
            keys.has(k) && data.nodes.find((n) => n.key === k)?.type !== "home",
        ),
      400,
      "PLAN_INVALID",
    );
  }
  return data;
}
export async function savePlan(id: string, input: unknown, actor: string) {
  const d = v.planPatch.parse(input);
  let result: any;
  await mongoose.connection.transaction(async (session) => {
    const s = await ownSite(id, session);
    await assertSiteEditable(id, session);
    ensure(s.planRevision === d.revision, 409, "REVISION_CONFLICT");
    ensure(
      !(await AgentRun.exists({ siteId: id, active: true }).session(session)),
      409,
      "STEP_BUSY",
    );
    const plan = validatePlan(
      {
        nodes: d.nodes,
        keywords: d.keywords,
        clusters: d.clusters,
        ...((d.strategy ?? s.plan?.strategy)
          ? { strategy: d.strategy ?? s.plan.strategy }
          : {}),
      },
      s,
    );
    result = await Site.findOneAndUpdate(
      { _id: id, planRevision: d.revision },
      {
        $set: { plan },
        $inc: { planRevision: 1 },
        $unset: { confirmedPlanHash: 1, planReviewedAt: 1, planReviewedBy: 1 },
      },
      { session, new: true },
    );
    ensure(result, 409, "REVISION_CONFLICT");
    await AuditLog.create(
      [{ action: "site.plan.edited", actorId: actor, targetId: id }],
      { session },
    );
  });
  return siteDto(result);
}
export async function confirmPlan(id: string, revision: number, actor: string) {
  let result: any;
  await mongoose.connection.transaction(async (session) => {
    const s = await ownSite(id, session);
    await assertSiteEditable(id, session);
    ensure(s.plan && s.planRevision === revision, 409, "REVISION_CONFLICT");
    validatePlan(s.plan, s);
    ensure(
      !(await AgentRun.exists({ siteId: id, active: true }).session(session)),
      409,
      "STEP_BUSY",
    );
    const existingPages = await SitePage.find({ siteId: id }).session(session);
    for (const page of existingPages) {
      const node = s.plan.nodes.find((n: any) => n.key === page.nodeKey);
      if (!node || node.path !== page.path) {
        await SitePage.updateOne(
          { _id: page._id },
          {
            $set: {
              retiredPath: page.retiredPath ?? page.path,
              path: "/__drafts/" + page._id,
              reviewStatus: "draft",
            },
            $unset: { approvedHash: 1, reviewedBy: 1, reviewedAt: 1 },
            $inc: { revision: 1 },
          },
          { session },
        );
      }
    }
    result = await Site.findOneAndUpdate(
      { _id: id, planRevision: revision },
      {
        $set: {
          confirmedPlanHash: sha(JSON.stringify(s.plan)),
          planReviewedBy: actor,
          planReviewedAt: new Date(),
        },
      },
      { session, new: true },
    );
    await AuditLog.create(
      [{ action: "site.plan.confirmed", actorId: actor, targetId: id }],
      { session },
    );
  });
  return siteDto(result);
}
export async function sourceRows(site: any, session?: mongoose.ClientSession) {
  const products = await Product.find({
    _id: { $in: site.productIds },
    status: { $ne: "archived" },
    crmSourceStatus: { $nin: ["archived", "withdrawn"] },
  }).session(session ?? null);
  const facts = await FactSheet.find({
    status: "confirmed",
    $or: [
      { subjectType: "organization" },
      { subjectType: "product", subjectId: { $in: site.productIds } },
    ],
  })
    .limit(201)
    .session(session ?? null);
  ensure(facts.length <= 200, 409, "AGENT_INPUT_TOO_LARGE");
  return { products, facts };
}
// S37 §1.1: all candidate facts (AI-suggested or manual) are usable in demo-mode snapshots.
export async function demoFactRows(
  site: any,
  session?: mongoose.ClientSession,
) {
  const facts = await FactSheet.find({
    status: "candidate",
    $or: [
      { subjectType: "organization" },
      { subjectType: "product", subjectId: { $in: site.productIds } },
    ],
  })
    .limit(101)
    .session(session ?? null);
  ensure(facts.length <= 100, 409, "AGENT_INPUT_TOO_LARGE");
  return facts;
}
export async function setStorefront(id: string, input: unknown, actor: string) {
  const d = v.storefrontInput.parse(input);
  const site = await mongoose.connection.transaction(async (session) => {
    const before = await ownSite(id, session);
    ensure(before.revision === d.revision, 409, "REVISION_CONFLICT");
    ensure(before.status !== "archived", 409, "SITE_ARCHIVED");
    const recipe = d.recipe === undefined ? before.storefrontRecipe ?? null : d.recipe;
    ensure(!recipe || before.language === "en", 400, "STOREFRONT_RECIPE_LANGUAGE");
    if (before.storefrontTheme === d.theme && (before.storefrontRecipe ?? null) === recipe) return before;
    await assertSiteEditable(id, session);
    ensure(!(await AgentRun.exists({ siteId: id, active: true }).session(session)), 409, "STEP_BUSY");
    const saved = await Site.findOneAndUpdate(
      { _id: id, revision: d.revision },
      {
        $set: { storefrontTheme: d.theme, ...(recipe ? { storefrontRecipe: recipe } : {}) },
        $inc: { revision: 1 },
        ...(!recipe ? { $unset: { storefrontRecipe: 1 } } : {}),
      },
      { session, new: true },
    );
    ensure(saved, 409, "REVISION_CONFLICT");
    // Increment page revisions as well: in-flight edits and screenshot review cannot silently
    // refer to the previous look. Saved copy, site map, selected design and history stay intact.
    await SitePage.updateMany(
      { siteId: id },
      {
        $set: { reviewStatus: "draft" },
        $unset: { approvedHash: 1, reviewedBy: 1, reviewedAt: 1, reviewReason: 1 },
        $inc: { revision: 1 },
      },
      { session },
    );
    await AuditLog.create([{ action: "site.storefront.edited", actorId: actor, targetId: id }], { session });
    return saved;
  });
  return siteDto(site);
}

export async function setSiteOptions(
  id: string,
  input: unknown,
  actor: string,
) {
  const d = v.siteOptionsInput.parse(input);
  let result: any;
  await mongoose.connection.transaction(async (session) => {
    const site = await ownSite(id, session);
    await assertSiteEditable(id, session);
    ensure(site.revision === d.revision, 409, "REVISION_CONFLICT");
    ensure(!site.demoOnly || d.demoMode !== false, 409, "DEMO_ONLY");
    ensure(
      !(await AgentRun.exists({ siteId: id, active: true }).session(session)),
      409,
      "STEP_BUSY",
    );
    result = await Site.findOneAndUpdate(
      { _id: id, revision: d.revision },
      {
        $set: {
          ...(d.demoMode !== undefined ? { demoMode: d.demoMode } : {}),
          ...(d.autoImages !== undefined ? { autoImages: d.autoImages } : {}),
          ...(d.autoImages === false || d.autoRestyle !== undefined
            ? { autoRestyle: d.autoRestyle === true }
            : {}),
        },
        $inc: { lockVersion: 1 },
      },
      { session, new: true },
    );
    ensure(result, 409, "REVISION_CONFLICT");
    await AuditLog.create(
      [{ action: "site.options.edited", actorId: actor, targetId: id }],
      { session },
    );
  });
  return siteDto(result);
}
export async function sources(id: string) {
  const site = await ownSite(id),
    data = await sourceRows(site);
  return {
    products: data.products.map(productDto),
    facts: data.facts.map(factDto),
  };
}
export function blockDto(b: any) {
  return {
    ...(b.items ? { items: b.items } : {}),
    ...(b.design ? { design: b.design } : {}),
    ...(b.layout ? { layout: b.layout } : {}),
    ...(b.tone ? { tone: b.tone } : {}),
    key: b.key,
    type: b.type,
    heading: b.heading ?? "",
    body: b.body ?? "",
    table: b.table ?? null,
    faq: b.faq ?? [],
    assetId: b.assetId ? String(b.assetId) : null,
    alt: b.alt ?? "",
    refs: b.refs ?? [],
  };
}
export async function pageData(
  page: any,
  session?: mongoose.ClientSession,
): Promise<v.PageInput> {
  const blocks = await SiteBlock.find({ pageId: page._id })
    .sort({ order: 1 })
    .session(session ?? null);
  return {
    title: page.title,
    metaDescription: page.metaDescription ?? "",
    ...(page.presentation ? { presentation: page.presentation } : {}),
    ...(page.bespokeSource ? { bespokeSource: page.bespokeSource } : {}),
    refs: page.refs ?? [],
    blocks: blocks.map(blockDto),
  };
}
export async function pageView(
  page: any,
  site?: any,
  session?: mongoose.ClientSession,
  validateForApproval = false,
) {
  site ??= await ownSite(String(page.siteId), session);
  const data = await pageData(page, session),
    bespokeRefs = data.bespokeSource
      ? extractBespokeReferences(data.bespokeSource.html)
      : null,
    hash = sha(
      JSON.stringify({
        data,
        path: page.path,
        siteRevision: site.revision,
        planHash: site.confirmedPlanHash ?? null,
        ...(site.renderMode === "bespoke"
          ? { bespokeDesignSystem: site.bespokeDesignSystem ?? null }
          : {}),
      }),
    ),
    refIds = [
      ...new Set(
        [
          ...data.refs.map((r) => r.factId),
          ...data.blocks.flatMap((b) => [
            ...b.refs.map((r) => r.factId),
            ...(b.items ?? []).flatMap((i) => i.refs.map((r) => r.factId)),
          ]),
          ...(bespokeRefs?.factRefs.map((r) => r.factId) ?? []),
          ...(bespokeRefs?.factSlotIds ?? []),
        ],
      ),
    ],
    facts = await FactSheet.find({ _id: { $in: refIds } }).session(
      session ?? null,
    ),
    // S36 review fix: model codes in product names / plan titles are identifiers.
    siteProducts = await Product.find({ _id: { $in: site.productIds } })
      .select("name")
      .session(session ?? null);
  const node = site.plan?.nodes.find((n: any) => n.key === page.nodeKey),
    issues = validatePage(data, facts, {
      productId: page.productId ? String(page.productId) : null,
      productIds: site.productIds.map(String),
      type: page.type,
      brandName: site.name,
      language: site.language,
      navigationLabels:
        page.type === "home"
          ? site.plan?.strategy?.navigation.map((g: any) => g.label)
          : [],
      requiredProductSections: site.plan?.strategy?.productSections,
      requireComposition: !!site.designDirection?.composition,
      paths: site.plan?.nodes.map((n: any) => n.path),
      allowDemoFacts: !!site.demoMode,
      legacyCopyRules:
        !validateForApproval &&
        page.approvedHash === hash &&
        !page.contentValidationVersion,
      identifiers: validationIdentifiers(site.name, siteProducts, site.plan?.nodes),
      coffeeProducts: coffeeProductBindings(site.plan?.nodes, siteProducts),
    });
  if (site.demoOnly) issues.push({ code: "DEMO_ONLY", field: "site", blockKey: null, token: "" });
  // S35/S37: demo data may be previewed but never approved or published.
  if (
    facts.some((f: any) => f.demoOnly || f.source?.kind === "demo-fixture") ||
    facts.some((f: any) =>
      site.demoMode
        ? isDemoFact(f)
        : isDemoFact(f) && f.source?.kind === "ai-suggested",
    )
  )
    issues.push({
      code: "DEMO_FACTS_UNCONFIRMED",
      field: "page",
      blockKey: null,
      token: "",
    });
  if (
    !node ||
    node.path !== page.path ||
    node.type !== page.type ||
    String(node.productId ?? "") !== String(page.productId ?? "")
  )
    issues.push({
      code: "PAGE_PLAN_CHANGED",
      field: "page",
      blockKey: null,
      token: "",
    });
  if (
    await Product.exists({
      _id: { $in: site.productIds },
      crmSourceStatus: { $in: ["archived", "withdrawn"] },
    })
  )
    issues.push({
      code: "CRM_SOURCE_WITHDRAWN",
      field: "site",
      blockKey: null,
      token: "",
    });
  if (!siteDto(site).planConfirmed)
    issues.push({
      code: "PLAN_NOT_CONFIRMED",
      field: "page",
      blockKey: null,
      token: "",
    });
  if (site.status === "archived")
    issues.push({
      code: "SITE_ARCHIVED",
      field: "page",
      blockKey: null,
      token: "",
    });
  const assets = [
    ...new Set([
      ...data.blocks
        .flatMap((b) => [b.assetId, ...(b.items ?? []).map((i) => i.assetId)])
        .filter((id): id is string => !!id),
      ...(bespokeRefs?.assetIds ?? []),
    ]),
  ];
  if (
    (await Asset.countDocuments({
      _id: { $in: assets },
      status: "ready",
      mime: {
        $in: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
      },
    }).session(session ?? null)) !== assets.length
  )
    issues.push({
      code: "IMAGE_UNAVAILABLE",
      field: "page",
      blockKey: null,
      token: "",
    });
  const status = issues.length
    ? "blocked"
    : page.approvedHash === hash
      ? "approved"
      : page.reviewStatus === "rejected"
        ? "rejected"
        : "draft";
  return {
    id: String(page._id),
    siteId: String(page.siteId),
    nodeKey: page.nodeKey,
    path: node?.path ?? page.retiredPath ?? page.path,
    type: page.type,
    productId: page.productId ? String(page.productId) : null,
    revision: page.revision,
    ...data,
    issues,
    status,
    hash,
    inPlan: !!node,
    reviewedAt: page.reviewedAt ?? null,
    reviewedBy: page.reviewedBy ? String(page.reviewedBy) : null,
  };
}
export async function ownedPage(id: string, session?: mongoose.ClientSession) {
  const p = await SitePage.findById(id).session(session ?? null);
  ensure(p, 404, "NOT_FOUND");
  return p;
}
export function placeholder(node: any): v.PageInput {
  const keys = node.type === "product" ? v.productSections : ["overview"];
  return {
    title: node.title,
    metaDescription:
      "Explore our products and contact our team for information.",
    refs: [],
    blocks: keys.map((key) => ({
      key,
      type: key === "specs" ? "specs" : "text",
      heading:
        key === "specs"
          ? "Specification range"
          : key[0].toUpperCase() + key.slice(1),
      body: "Contact our team for confirmed details.",
      table:
        key === "specs"
          ? { columns: ["Specification", "Value"], rows: [] }
          : null,
      faq: [],
      assetId: null,
      alt: "",
      refs: [],
    })),
  };
}
function snapshotBlockShape(b: any) {
  return {
    key: String(b.key),
    type: String(b.type),
    heading: String(b.heading ?? ""),
    body: String(b.body ?? ""),
    table: b.table ?? null,
    faq: Array.isArray(b.faq)
      ? b.faq.map((q: any) => ({
          question: String(q.question ?? ""),
          answer: String(q.answer ?? ""),
          detail: String(q.detail ?? ""),
        }))
      : [],
    assetId: b.assetId ? String(b.assetId) : null,
    alt: String(b.alt ?? ""),
    ...(b.layout ? { layout: b.layout } : {}),
    ...(b.tone ? { tone: b.tone } : {}),
    ...(b.design ? { design: b.design } : {}),
    ...(Array.isArray(b.items) && b.items.length
      ? {
          items: b.items.map((it: any) => ({
            title: String(it.title ?? ""),
            body: String(it.body ?? ""),
            assetId: it.assetId ? String(it.assetId) : null,
            alt: String(it.alt ?? ""),
            href: it.href ?? null,
            refs: Array.isArray(it.refs) ? it.refs : [],
          })),
        }
      : {}),
    refs: Array.isArray(b.refs) ? b.refs : [],
  };
}

export async function writePage(
  site: any,
  node: any,
  dataInput: unknown,
  actor: string,
  session: mongoose.ClientSession,
  expected: number,
  runId?: string,
  revisionSummary?: string,
) {
  await assertSiteEditable(String(site._id), session);
  const data = v.pageInput.parse(dataInput);
  const bespokeRefs = data.bespokeSource
    ? extractBespokeReferences(data.bespokeSource.html)
    : null;
  const refIds = [
    ...new Set([
      ...data.refs.map((r) => r.factId),
      ...data.blocks.flatMap((b) => [
        ...b.refs.map((r) => r.factId),
        ...(b.items ?? []).flatMap((i) => i.refs.map((r) => r.factId)),
      ]),
      ...(bespokeRefs?.factRefs.map((r) => r.factId) ?? []),
      ...(bespokeRefs?.factSlotIds ?? []),
    ]),
  ];
  ensure(
    (await FactSheet.countDocuments({ _id: { $in: refIds } }).session(
      session,
    )) === refIds.length,
    404,
    "NOT_FOUND",
  );
  await pinAssets(
    [
      ...data.blocks
        .flatMap((b) => [b.assetId, ...(b.items ?? []).map((i) => i.assetId)])
        .filter((id): id is string => !!id),
      ...(bespokeRefs?.assetIds ?? []),
    ],
    session,
  );
  if (bespokeRefs?.assetIds.length) {
    const pdfSet = new Set(bespokeRefs.pdfAssetIds);
    for (const aid of bespokeRefs.assetIds) {
      ensure(
        await Asset.exists({
          _id: aid,
          status: "ready",
          mime: pdfSet.has(aid) ? "application/pdf" : /^image\//,
        }).session(session),
        400,
        "FILE_INVALID",
      );
    }
  }
  for (const b of data.blocks) {
    if (b.assetId)
      ensure(
        await Asset.exists({
          _id: b.assetId,
          status: "ready",
          mime: /^image\//,
        }).session(session),
        400,
        "FILE_INVALID",
      );
    for (const item of b.items ?? [])
      if (item.assetId)
        ensure(
          await Asset.exists({
            _id: item.assetId,
            status: "ready",
            mime: b.type === "downloads" ? "application/pdf" : /^image\//,
          }).session(session),
          400,
          "FILE_INVALID",
        );
  }
  let page = await SitePage.findOne({
    siteId: site._id,
    nodeKey: node.key,
  }).session(session);
  ensure((page?.revision ?? 0) === expected, 409, "SOURCE_CHANGED");
  const prevBlocks = page
    ? await SiteBlock.find({ pageId: page._id })
        .sort({ order: 1 })
        .session(session)
    : [];
  if (page && expected >= 1) {
    // Archive pre-edit state if no snapshot exists yet for the previous revision.
    await SitePageRevision.updateOne(
      { pageId: page._id, revision: expected },
      {
        $setOnInsert: {
          siteId: site._id,
          pageId: page._id,
          revision: expected,
          title: page.title ?? "",
          metaDescription: page.metaDescription ?? "",
          presentation: page.presentation ?? null,
          refs: Array.isArray(page.refs) ? page.refs : [],
          blocks: prevBlocks.map(snapshotBlockShape),
          summary: "snapshot.pre_edit",
          actorId: actor,
        },
      },
      { upsert: true, session },
    );
  }
  if (page) {
    page = await SitePage.findOneAndUpdate(
      { _id: page._id, revision: expected },
      {
        $set: {
          title: data.title,
          metaDescription: data.metaDescription,
          presentation: data.presentation ?? null,
          ...(data.bespokeSource ? { bespokeSource: data.bespokeSource } : {}),
          refs: data.refs,
          path: node.path,
          type: node.type,
          productId: node.productId,
          reviewStatus: "draft",
          originRunId: runId,
        },
        $inc: { revision: 1 },
        $unset: {
          ...(!data.bespokeSource ? { bespokeSource: 1 } : {}),
          retiredPath: 1,
          approvedHash: 1,
          reviewedBy: 1,
          reviewedAt: 1,
          reviewReason: 1,
        },
      },
      { session, new: true },
    );
    ensure(page, 409, "REVISION_CONFLICT");
  } else
    [page] = await SitePage.create(
      [
        {
          siteId: site._id,
          nodeKey: node.key,
          path: node.path,
          type: node.type,
          productId: node.productId,
          title: data.title,
          metaDescription: data.metaDescription,
          presentation: data.presentation ?? null,
          ...(data.bespokeSource ? { bespokeSource: data.bespokeSource } : {}),
          refs: data.refs,
          originRunId: runId,
        },
      ],
      { session },
    );
  const old = prevBlocks;
  await SiteBlock.deleteMany({ pageId: page._id }).session(session);
  for (const [b, i] of data.blocks.map((b, i) => [b, i] as const))
    await SiteBlock.create(
      [
        {
          ...b,
          siteId: site._id,
          pageId: page._id,
          order: i,
          revision: (old.find((x) => x.key === b.key)?.revision ?? 0) + 1,
        },
      ],
      { session },
    );
  const summary =
    revisionSummary ??
    (runId
      ? "agent.generated"
      : expected === 0
        ? "page.created"
        : "page.edited");
  await SitePageRevision.updateOne(
    { pageId: page._id, revision: page.revision },
    {
      $set: {
        siteId: site._id,
        pageId: page._id,
        revision: page.revision,
        title: data.title,
        metaDescription: data.metaDescription,
        presentation: data.presentation ?? null,
        refs: data.refs,
        blocks: data.blocks.map(snapshotBlockShape),
        summary,
        actorId: actor,
      },
    },
    { upsert: true, session },
  );
  await AuditLog.create(
    [
      {
        action: "site.page.edited",
        actorId: actor,
        targetId: String(page._id),
      },
    ],
    { session },
  );
  return page;
}
export async function createPage(id: string, nodeKey: string, actor: string) {
  let page: any;
  await mongoose.connection.transaction(async (session) => {
    const site = await ownSite(id, session),
      node = site.plan?.nodes.find((n: any) => n.key === nodeKey);
    ensure(node, 400, "PLAN_INVALID");
    page = await writePage(site, node, placeholder(node), actor, session, 0);
  });
  return pageView(page);
}
export async function savePage(
  id: string,
  revision: number,
  data: unknown,
  actor: string,
  summary?: string,
) {
  let page: any;
  await mongoose.connection.transaction(async (session) => {
    const current = await ownedPage(id, session);
    ensure(current.revision === revision, 409, "REVISION_CONFLICT");
    const site = await ownSite(String(current.siteId), session),
      node = site.plan?.nodes.find((n: any) => n.key === current.nodeKey);
    ensure(node, 409, "PAGE_PLAN_CHANGED");
    page = await writePage(
      site,
      node,
      data,
      actor,
      session,
      revision,
      undefined,
      summary,
    );
  });
  return pageView(page);
}
export async function listPageRevisions(id: string) {
  const page = await ownedPage(id);
  const rows = await SitePageRevision.find({ pageId: page._id })
    .sort({ revision: -1 })
    .limit(30)
    .lean();
  return {
    items: rows.map((r: any) => ({
      revision: Number(r.revision),
      title: String(r.title ?? ""),
      blockCount: Array.isArray(r.blocks) ? r.blocks.length : 0,
      summary: String(r.summary ?? "page.edited"),
      createdAt:
        r.createdAt instanceof Date
          ? r.createdAt.toISOString()
          : new Date(r.createdAt ?? Date.now()).toISOString(),
      snapshot: {
        title: String(r.title ?? ""),
        metaDescription: String(r.metaDescription ?? ""),
        ...(r.presentation ? { presentation: r.presentation } : {}),
        refs: Array.isArray(r.refs) ? r.refs : [],
        blocks: Array.isArray(r.blocks) ? r.blocks : [],
      },
    })),
  };
}
export async function rollbackPageRevision(
  id: string,
  targetRevision: number,
  currentRevision: number,
  actor: string,
) {
  let page: any;
  await mongoose.connection.transaction(async (session) => {
    const current = await ownedPage(id, session);
    ensure(current.revision === currentRevision, 409, "REVISION_CONFLICT");
    const snap = await SitePageRevision.findOne({
      pageId: current._id,
      revision: targetRevision,
    })
      .session(session)
      .lean();
    ensure(snap, 404, "NOT_FOUND");
    const site = await ownSite(String(current.siteId), session),
      node = site.plan?.nodes.find((n: any) => n.key === current.nodeKey);
    ensure(node, 409, "PAGE_PLAN_CHANGED");
    const restored = {
      title: String((snap as any).title ?? current.title ?? ""),
      metaDescription: String(
        (snap as any).metaDescription ?? current.metaDescription ?? "",
      ),
      ...((snap as any).presentation
        ? { presentation: (snap as any).presentation }
        : {}),
      refs: Array.isArray((snap as any).refs) ? (snap as any).refs : [],
      blocks: Array.isArray((snap as any).blocks) ? (snap as any).blocks : [],
    };
    page = await writePage(
      site,
      node,
      restored,
      actor,
      session,
      currentRevision,
      undefined,
      `rollback:v${targetRevision}`,
    );
    await AuditLog.create(
      [
        {
          action: "site.page.rolled_back",
          actorId: actor,
          targetId: String(page._id),
        },
      ],
      { session },
    );
  });
  return pageView(page);
}
export async function reviewPage(
  id: string,
  revision: number,
  approve: boolean,
  actor: string,
  reason?: string,
) {
  let result: any;
  await mongoose.connection.transaction(async (session) => {
    const page = await ownedPage(id, session);
    ensure(page.revision === revision, 409, "REVISION_CONFLICT");
    const site = await ownSite(String(page.siteId), session);
    await assertSiteEditable(String(site._id), session);
    await Site.updateOne(
      { _id: site._id },
      { $inc: { lockVersion: 1 } },
      { session },
    );
    const data = await pageView(page, site, session, approve);
    if (approve) {
      ensure(!site.demoOnly, 409, "DEMO_ONLY");
      ensure(
        !data.issues.some((i: Issue) => i.code === "DEMO_FACTS_UNCONFIRMED"),
        409,
        "DEMO_FACTS_UNCONFIRMED",
      );
      ensure(!data.issues.length, 409, "PAGE_BLOCKED");
      for (const ref of [
        ...data.refs,
        ...data.blocks.flatMap((b) => [
          ...b.refs,
          ...(b.items ?? []).flatMap((i) => i.refs),
        ]),
      ])
        ensure(
          await FactSheet.findOneAndUpdate(
            { _id: ref.factId, status: "confirmed", revision: ref.revision },
            { $inc: { referenceVersion: 1 } },
            { session },
          ),
          409,
          "PAGE_BLOCKED",
        );
    }
    result = await SitePage.findOneAndUpdate(
      { _id: id, revision },
      {
        $set: {
          reviewStatus: approve ? "approved" : "rejected",
          ...(approve
            ? {
                approvedHash: data.hash,
                contentValidationVersion: CONTENT_VALIDATION_VERSION,
              }
            : {}),
          reviewedBy: actor,
          reviewedAt: new Date(),
          reviewReason: reason ?? null,
        },
        ...(!approve ? { $unset: { approvedHash: 1 } } : {}),
        $inc: { revision: 1 },
      },
      { session, new: true },
    );
    ensure(result, 409, "REVISION_CONFLICT");
    await AuditLog.create(
      [
        {
          action: approve ? "site.page.approved" : "site.page.rejected",
          actorId: actor,
          targetId: id,
        },
      ],
      { session },
    );
  });
  return pageView(result);
}
export async function previewDraft(
  id: string,
  input: unknown,
  options?: StaticRenderOptions,
) {
  const data = v.pageInput.parse(input);
  const page = await ownedPage(id);
  const site = await ownSite(String(page.siteId));
  const planned = site.plan?.nodes.find((n: any) => n.key === page.nodeKey);
  if (options?.canvas)
    ensure(
      planned &&
        planned.path === page.path &&
        planned.type === page.type &&
        String(planned.productId ?? "") === String(page.productId ?? ""),
      409,
      "PAGE_PLAN_CHANGED",
    );
  const node = planned ?? {
    key: page.nodeKey,
    path: page.path,
    type: page.type,
    productId: page.productId ? String(page.productId) : null,
  };
  return preview(id, { site, node, data }, options);
}
export async function batchApprovePages(
  siteId: string,
  items: Array<{ id: string; revision: number }>,
  actor: string,
  reason?: string,
) {
  await ownSite(siteId);
  const approved: string[] = [];
  const skipped: Array<{ id: string; code: string }> = [];
  for (const item of items) {
    try {
      const page = await SitePage.findOne({ _id: item.id, siteId });
      ensure(page, 404, "NOT_FOUND");
      await reviewPage(item.id, item.revision, true, actor, reason);
      approved.push(item.id);
    } catch (err) {
      skipped.push({
        id: item.id,
        code: err instanceof AppError ? err.code : "APPROVAL_FAILED",
      });
    }
  }
  return { approved, skipped };
}
export function previewCanvas(id: string) {
  return preview(id, undefined, { canvas: true });
}

export async function preview(
  id: string,
  draft?: { site: any; node: any; data: v.PageInput },
  options?: StaticRenderOptions & { creativeCssHref?: (hash: string) => string },
) {
  const page = draft ? { siteId: draft.site._id } : await ownedPage(id),
    site = draft?.site ?? (await ownSite(String(page.siteId))),
    draftRows = draft ? await sourceRows(site) : null,
    data = draft
      ? {
          ...draft.data,
          hash: sha(JSON.stringify(draft.data)),
          issues: validatePage(
            draft.data,
            [
              ...(draftRows?.facts ?? []),
              ...(site.demoMode ? await demoFactRows(site) : []),
            ].map(factDto),
            {
              productIds: site.productIds.map(String),
              type: draft.node.type,
              productId: draft.node.productId,
              brandName: site.name,
              language: site.language,
              requiredProductSections: site.plan?.strategy?.productSections,
              requireComposition: !!site.designDirection?.composition,
              paths: site.plan.nodes.map((n: any) => n.path),
              allowDemoFacts: !!site.demoMode,
              coffeeProducts: coffeeProductBindings(site.plan?.nodes, draftRows?.products ?? []),
              identifiers: validationIdentifiers(
                site.name,
                draftRows?.products ?? [],
                site.plan?.nodes,
              ),
            },
          ),
        }
      : await pageView(page, site);
  if (
    !site.buyerProfile &&
    !site.storefrontTheme &&
    !site.storefrontRecipe &&
    !data.presentation?.creative &&
    !site.designDirection?.creative &&
    !needsEditorialLayout(site.designDirection?.composition, data.blocks) &&
    !needsEditorialLayout(data.presentation?.composition, []) &&
    !draft &&
    !options?.canvas
  )
    return {
      html: await withPreviewNotes(renderPage(data, site), site),
      hash: data.hash,
      issues: data.issues,
    };
  const rows = await sourceRows(site);
  const pages = await SitePage.find({ siteId: site._id });
  const views: Snapshot["pages"] = [];
  for (const row of pages) {
    const node = site.plan?.nodes.find(
      (n: any) => n.key === row.nodeKey && n.path === row.path,
    );
    if (!node) continue;
    if (
      options?.canvas &&
      (row.type !== node.type ||
        String(row.productId ?? "") !== String(node.productId ?? ""))
    )
      continue;
    const rowId = String(row._id);
    // The canvas current page must be the exact content validated/hashed above.
    // Avoid combining a hash with a second read of the page's blocks.
    const content = options?.canvas && !draft && rowId === id
      ? data
      : await pageData(row);
    views.push({
      ...content,
      id: rowId,
      path: row.path,
      type: row.type,
      productId: row.productId ? String(row.productId) : null,
    });
  }
  if (draft) {
    const old = views.findIndex((p) => p.path === draft.node.path);
    if (old >= 0) views.splice(old, 1);
    views.push({
      ...draft.data,
      id,
      path: draft.node.path,
      type: draft.node.type,
      productId: draft.node.productId ?? null,
    });
    // Planned routes provide navigation and product discovery in the private concept.
    // They are render-only metadata and never create or approve pages.
    for (const node of site.plan.nodes) {
      if (!views.some((p) => p.path === node.path))
        views.push({
          id: "planned:" + node.key,
          path: node.path,
          type: node.type,
          productId: node.productId,
          title: node.title,
          metaDescription: "",
          refs: [],
          blocks: [],
        });
    }
  }
  const bespokePreviewAssetIds =
    site.renderMode === "bespoke"
      ? [
          ...extractBespokeReferences(site.bespokeDesignSystem?.headerHtml ?? "").assetIds,
          ...extractBespokeReferences(site.bespokeDesignSystem?.footerHtml ?? "").assetIds,
          ...views.flatMap((p: any) =>
            p.bespokeSource
              ? extractBespokeReferences(p.bespokeSource.html).assetIds
              : [],
          ),
        ]
      : [];
  const ids = [
    ...new Set(
      [
        site.logoId,
        ...rows.products.flatMap((p: any) => p.assetIds),
        ...bespokePreviewAssetIds,
        ...views.flatMap((p: any) =>
          p.blocks.flatMap((b: any) => [
            b.assetId,
            ...(b.items ?? []).map((i: any) => i.assetId),
          ]),
        ),
      ]
        .filter(Boolean)
        .map(String),
    ),
  ];
  const assets: Snapshot["assets"] = {};
  for (const a of await Asset.find({ _id: { $in: ids } }))
    assets[String(a._id)] = {
      path: "/api/v1/assets/" + a._id,
      width: a.width ?? 640,
      height: a.height ?? 480,
      mime: a.mime,
      ...(a.generatedConcept ? { concept: true } : {}),
    };
  const snapshot: Snapshot = {
    site: siteDto(site),
    pages: views,
    products: rows.products.map(productDto),
    facts: [
      ...rows.facts.filter((f: any) => f.status === "confirmed" && !f.demoOnly),
      ...(site.demoOnly ? await demoFactRows(site) : []),
    ].map(factDto),
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    assets,
    createdAt: new Date().toISOString(),
  };
  const current = views.find((p) => p.id === id);
  ensure(current, 409, "PAGE_PLAN_CHANGED");
  if (site.renderMode === "bespoke" && current.bespokeSource) {
    const compiled = compileBespokePage(snapshot, current, {
      ...options,
      preview: true,
      includeFontFaces: true,
    });
    const sheet = [compiled.brandCss, compiled.pageCss].filter(Boolean).join("\n");
    const creativeHash = sha(sheet).slice(0, 16);
    if (draft) rememberDraftSheet(String(site._id), id, creativeHash, sheet);
    const cssHref = options?.creativeCssHref
      ? options.creativeCssHref(creativeHash)
      : "/api/v1/pages/" + id + "/creative.css?v=" + creativeHash;
    const html = compiled.html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<link\b[^>]*>/gi, "")
      .replace(
        "</head>",
        '<meta name="robots" content="noindex,nofollow">' +
          '<link rel="stylesheet" href="' +
          cssHref +
          '"></head>',
      );
    return {
      html: await withPreviewNotes(html, site, true),
      hash: data.hash,
      issues: data.issues,
      creativeHash,
    };
  }
  const layout = pageLayout(snapshot, current);
  if (layout) {
    // The same authenticated sheet is used by the sandbox and the canvas.
    const sheet = await editorialPreviewSheet(snapshot, current, layout.css);
    const creativeHash = sha(sheet).slice(0, 16);
    if (draft) rememberDraftSheet(String(site._id), id, creativeHash, sheet);
    const cssHref = options?.creativeCssHref
      ? options.creativeCssHref(creativeHash)
      : "/api/v1/pages/" + id + "/creative.css?v=" + creativeHash;
    const html = renderStaticPage(snapshot, current, options)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<link\b[^>]*>/gi, "")
      .replace("</head>", '<meta name="robots" content="noindex,nofollow">' +
        '<link rel="stylesheet" href="' + cssHref + '"></head>');
    return {
      html: await withPreviewNotes(html, site, true),
      hash: data.hash, issues: data.issues, creativeHash,
    };
  }
  const css = (
    (await fs.readFile(
      path.resolve(__dirname, "../../builder/site.css"),
      "utf8",
    )) +
    "\n" +
    (await fs.readFile(
      path.resolve(__dirname, "../../builder/composition.css"),
      "utf8",
    ))
  ).replace(/@font-face\s*\{[^}]+\}/g, "");
  // S35/S37: optional scoped rendering pack, only for pages that select it.
  const activePack = pageComposition(snapshot, current)?.pack;
  const storefrontCss = site.storefrontTheme || site.storefrontRecipe
    ? "\n" + (await fs.readFile(path.resolve(__dirname, "../../builder/storefront-presets.css"), "utf8"))
    : "";
  const packCss =
    activePack &&
    ["precision", "atelier", "monolith", "flagship"].includes(activePack)
      ? "\n" +
        (
          await fs.readFile(
            path.resolve(__dirname, "../../builder/pack-" + activePack + ".css"),
            "utf8",
          )
        ).replace(/@font-face\s*\{[^}]+\}/g, "")
      : "";
  const mobileCss = packCss
    ? "\n" + (await fs.readFile(path.resolve(__dirname, "../../builder/pack-mobile.css"), "utf8"))
    : "";
  const activeCreative = pageCreative(snapshot, current);
  const creativeCompiled = activeCreative
    ? compileCreativeDesign(activeCreative, true)
    : null;
  const creativeCss = creativeCompiled ? "\n" + creativeCompiled.css : "";
  const innerCss = storefrontMode(snapshot, current)
    ? "\n" +
      (await fs.readFile(path.resolve(__dirname, "../../builder/editorial-v2.css"), "utf8")) +
      storefrontBrand(snapshot)
    : "";
  const html = renderStaticPage(snapshot, current, { ...options, preview: true })
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "")
    .replace(
      "</head>",
      '<meta name="robots" content="noindex,nofollow"><style>' +
        css +
        packCss + storefrontCss + creativeCss + mobileCss + innerCss +
        "</style></head>",
    );
  return {
    html: await withPreviewNotes(html, site),
    hash: data.hash,
    issues: data.issues,
    ...(creativeCompiled ? { creativeHash: creativeCompiled.hash } : {}),
  };
}

async function editorialPreviewSheet(
  snapshot: Snapshot,
  page: Snapshot["pages"][number],
  layoutCss: string,
) {
  const pack = pageComposition(snapshot, page)?.pack;
  const creative = pageCreative(snapshot, page);
  const read = async (file: string) =>
    (
      await fs.readFile(path.resolve(__dirname, "../../builder", file), "utf8")
    ).replace(/@font-face\s*\{[^}]+\}/g, "");
  const parts = await Promise.all([
    read("site.css"),
    read("composition.css"),
    ...(pack ? [read("pack-" + pack + ".css")] : []),
    ...(snapshot.site.storefrontTheme || snapshot.site.storefrontRecipe
      ? [read("storefront-presets.css")]
      : []),
    read("concept.css"),
    creative ? compileCreativeDesign(creative)?.css : "",
    ...(pack ? [read("pack-mobile.css")] : []),
    layoutCss,
    read("editorial-v2.css"),
  ]);
  return parts.join("\n");
}

// Unsaved previews must not persist a draft or fetch the saved page's palette.
// Bound this per-process cache and only read it AFTER the tenant-scoped lookups.
// An expired/missing key falls back to the persisted stylesheet.
const draftSheets = new Map<string, { css: string; until: number }>();
function rememberDraftSheet(
  site: string,
  page: string,
  hash: string,
  css: string,
) {
  const now = Date.now();
  for (const [key, entry] of draftSheets)
    if (entry.until <= now) draftSheets.delete(key);
  if (draftSheets.size >= 24)
    draftSheets.delete(draftSheets.keys().next().value!);
  draftSheets.set([site, page, hash].join(":"), { css, until: now + 300_000 });
}

export async function draftPreviewCreativeCss(
  id: string,
  draft: { site: any; node: any; data: v.PageInput },
  hash?: string,
): Promise<string> {
  const site = draft.site;
  if (hash) {
    const cached = draftSheets.get([String(site._id), id, hash].join(":"));
    if (cached && cached.until > Date.now()) return cached.css + "\n";
  }
  const current: Snapshot["pages"][number] = {
    id,
    nodeKey: draft.node.key,
    type: draft.node.type,
    path: draft.node.path,
    productId: draft.node.productId,
    title: draft.data.title,
    metaDescription: draft.data.metaDescription,
    presentation: draft.data.presentation,
    blocks: draft.data.blocks ?? [],
    bespokeSource: draft.data.bespokeSource,
  } as any;
  const snapshot: Snapshot = {
    site: siteDto(site),
    pages: [current],
    products: [],
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    createdAt: "",
  };
  if (site.renderMode === "bespoke" && current.bespokeSource) {
    const compiled = compileBespokePage(snapshot, current, {
      preview: true,
      includeFontFaces: true,
    });
    const sheet = [compiled.brandCss, compiled.pageCss].filter(Boolean).join("\n");
    const creativeHash = sha(sheet).slice(0, 16);
    rememberDraftSheet(String(site._id), id, creativeHash, sheet);
    return sheet + "\n";
  }
  const layout = pageLayout(snapshot, current);
  if (layout) {
    const sheet = await editorialPreviewSheet(snapshot, current, layout.css);
    const creativeHash = sha(sheet).slice(0, 16);
    rememberDraftSheet(String(site._id), id, creativeHash, sheet);
    return sheet + "\n";
  }
  const candidate =
    (current as any).presentation?.creative ??
    (site as any).designDirection?.creative;
  if (!candidate) return "/* no bespoke creative stylesheet */\n";
  const compiled = compileCreativeDesign(candidate, true);
  return compiled ? compiled.css + "\n" : "/* invalid creative spec */\n";
}

export async function pageCreativeCss(
  id: string,
  hash?: string,
): Promise<string> {
  const page = await SitePage.findById(id).lean<any>();
  ensure(page, 404, "NOT_FOUND");
  const site = await ownSite(String(page.siteId));
  if (hash) {
    const draft = draftSheets.get([String(site._id), id, hash].join(":"));
    if (draft && draft.until > Date.now()) return draft.css;
  }
  const home = await SitePage.findOne({ siteId: site._id, path: "/" })
    .select("presentation")
    .lean<any>();
  const current = {
    ...page,
    blocks: await SiteBlock.find({ pageId: id })
      .select("type design")
      .lean()
      .exec(),
  };
  const snapshot: Snapshot = {
    site: siteDto(site),
    pages: [
      current,
      ...(home && page.path !== "/"
        ? [{ ...home, path: "/", type: "home", blocks: [] }]
        : []),
    ],
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: "https://preview.invalid" },
    createdAt: "",
  };
  if (site.renderMode === "bespoke" && page.bespokeSource) {
    const compiled = compileBespokePage(snapshot, current, {
      preview: true,
      includeFontFaces: true,
    });
    return [compiled.brandCss, compiled.pageCss].filter(Boolean).join("\n") + "\n";
  }
  const layout = pageLayout(snapshot, current);
  if (layout) return editorialPreviewSheet(snapshot, current, layout.css);
  const candidate =
    (page as any).presentation?.creative ??
    (site as any).designDirection?.creative ??
    (home as any)?.presentation?.creative;
  if (!candidate) return "/* no bespoke creative stylesheet */\n";
  const compiled = compileCreativeDesign(candidate, true);
  return compiled ? compiled.css + "\n" : "/* invalid creative spec */\n";
}

// S35: private preview only. Demo banner when demo mode is on; the scoped
// illustration/demo note CSS is inlined only when the page needs it.
export const DEMO_NOTE =
  "演示内容，未经企业确认 · Demo content, not confirmed by the company";
async function withPreviewNotes(html: string, site: any, external = false) {
  const demo = !!site.demoMode || !!site.demoOnly;
  if (!demo && !html.includes('class="concept-note"')) return html;
  const css = (
    await fs.readFile(
      path.resolve(__dirname, "../../builder/concept.css"),
      "utf8",
    )
  ).replace(/@font-face\s*\{[^}]+\}/g, "");
  let out = external ? html : html.replace("</head>", "<style>" + css + "</style></head>");
  if (demo)
    out = out.replace(
      "</body>",
      '<div class="gs-demo-banner" role="note">' + DEMO_NOTE + "</div></body>",
    );
  return out;
}
export async function readiness(id: string) {
  const site = await ownSite(id),
    issues: Issue[] = [],
    pages: any[] = [];
  if (
    await Product.exists({
      _id: { $in: site.productIds },
      crmSourceStatus: { $in: ["archived", "withdrawn"] },
    })
  )
    issues.push({
      code: "CRM_SOURCE_WITHDRAWN",
      field: "site",
      blockKey: null,
      token: "",
    });
  if (!siteDto(site).planConfirmed)
    issues.push({
      code: "PLAN_NOT_CONFIRMED",
      field: "site",
      blockKey: null,
      token: "",
    });
  if (site.status === "archived")
    issues.push({
      code: "SITE_ARCHIVED",
      field: "site",
      blockKey: null,
      token: "",
    });
  if (await AgentRun.exists({ siteId: id, active: true }))
    issues.push({
      code: "AGENT_ACTIVE",
      field: "site",
      blockKey: null,
      token: "",
    });
  const rows = await SitePage.find({ siteId: id });
  for (const node of site.plan?.nodes ?? []) {
    const row = rows.find((p) => p.nodeKey === node.key);
    if (!row) {
      issues.push({
        code: "PAGE_MISSING",
        field: "site",
        blockKey: null,
        token: node.path,
      });
      continue;
    }
    const p = await pageView(row, site),
      list = [...p.issues];
    if (p.status !== "approved")
      list.push({
        code: "PAGE_NOT_APPROVED",
        field: "page",
        blockKey: null,
        token: p.path,
      });
    pages.push({ id: p.id, ready: !list.length, issues: list });
  }
  if (!site.plan?.nodes.length)
    issues.push({
      code: "PAGE_MISSING",
      field: "site",
      blockKey: null,
      token: "/",
    });
  return {
    ready: !issues.length && pages.every((p) => p.ready),
    issues,
    pages,
  };
}
export async function requirePublishableSite(id: string) {
  const result = await readiness(id);
  ensure(result.ready, 409, "SITE_NOT_READY");
  return result;
}
