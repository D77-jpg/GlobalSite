import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import {
  AuditLog,
  FactSheet,
  Product,
  PublishingSettings,
  Site,
  SiteBlock,
  SitePage,
} from "../models";
import { ensure } from "../errors";
import { objectId } from "../validators/catalog.validator";
import { siteLanguage } from "../validators/sites.validator";
import { ownSite, siteDto, writePage } from "./sites.service";
import type { Snapshot } from "./static-template.service";

export const geoLandingInput = z
  .object({
    topics: z
      .array(
        z
          .object({
            title: z.string().trim().min(3).max(100),
            keyword: z.string().trim().min(2).max(80),
            targetMarket: z.string().trim().max(60).optional(),
            productId: objectId.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(6),
  })
  .strict();

export const cloneLocaleInput = z
  .object({
    targetLanguage: siteLanguage,
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

function slugify(raw: string, fallback: string): string {
  const s = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44);
  return s || fallback;
}

/**
 * Pure GEO `llms.txt` builder grounded strictly in confirmed company facts,
 * active catalog products, published/approved pages, and sibling locale URLs.
 */
export function buildLlmsTxt(snapshot: Snapshot): string {
  if (snapshot.site.demoOnly) return "Private review only.\n";
  const base = snapshot.settings.canonicalBaseUrl || "https://example.invalid";
  const lines: string[] = [];
  lines.push(`# ${snapshot.site.name}`);
  lines.push("");

  const home = snapshot.pages.find((p) => p.path === "/");
  const summary =
    home?.presentation?.summary ||
    home?.metaDescription ||
    snapshot.site.businessBrief ||
    "";
  if (summary) {
    lines.push(`> ${String(summary).replace(/[\r\n]+/g, " ").trim()}`);
    lines.push("");
  }

  // Verified Company Facts
  const orgFacts = (snapshot.facts ?? []).filter(
    (f) =>
      f.subjectType === "organization" &&
      !["company.privacyEmail"].includes(String(f.type)) &&
      String(f.value ?? "").trim().length > 0,
  );
  if (orgFacts.length > 0) {
    lines.push("## Verified Company Facts");
    for (const f of orgFacts.slice(0, 20)) {
      const label = String(f.type).replace(/^company\./, "");
      lines.push(
        `- **${label}**: ${String(f.value).replace(/[\r\n]+/g, " ").trim()}`,
      );
    }
    lines.push("");
  }

  // Product Catalog
  const products = snapshot.products ?? [];
  if (products.length > 0) {
    lines.push("## Product Catalog");
    for (const prod of products.slice(0, 40)) {
      const prodPage = snapshot.pages.find(
        (p) => String(p.productId ?? "") === String(prod.id),
      );
      const href = prodPage
        ? new URL(
            prodPage.path.endsWith("/") ? prodPage.path : prodPage.path + "/",
            base,
          ).href
        : base;
      const skuBit = prod.sku ? ` (SKU: ${prod.sku})` : "";
      const catBit = prod.category ? ` [${prod.category}]` : "";
      lines.push(
        `- [${String(prod.name).replace(/[\r\n[\]]/g, " ")}${skuBit}](${href})${catBit}: ${String(prod.summary ?? prod.description ?? "")
          .replace(/[\r\n]+/g, " ")
          .slice(0, 180)}`,
      );
    }
    lines.push("");
  }

  // Site Pages
  lines.push("## Pages");
  for (const p of snapshot.pages) {
    const href = new URL(p.path.endsWith("/") ? p.path : p.path + "/", base)
      .href;
    lines.push(
      `- [${String(p.title).replace(/[\r\n[\]]/g, " ")}](${href}): ${String(p.metaDescription ?? "")
        .replace(/[\r\n]+/g, " ")
        .trim()}`,
    );
  }

  // Multilingual Editions
  const alternates = snapshot.settings.alternateSites ?? [];
  if (alternates.length > 0) {
    lines.push("");
    lines.push("## Multilingual Editions");
    for (const alt of alternates) {
      lines.push(
        `- ${alt.language.toUpperCase()}: ${alt.canonicalBaseUrl}`,
      );
    }
  }

  lines.push("");
  return lines.join("\n");
}

export async function resolveAlternateSites(
  site: any,
  session?: mongoose.ClientSession,
): Promise<Array<{ language: string; canonicalBaseUrl: string; name: string }>> {
  if (!site?.localeGroupId) return [];
  const siblings: any[] = await Site.find({
    localeGroupId: site.localeGroupId,
    status: { $ne: "archived" },
  })
    .session(session ?? null)
    .lean();
  if (siblings.length <= 1) return [];
  const pubRows: any[] = await PublishingSettings.find({
    siteId: { $in: siblings.map((s) => s._id) },
  })
    .session(session ?? null)
    .lean();
  const pubBySite = new Map(pubRows.map((p) => [String(p.siteId), p]));
  const result: Array<{
    language: string;
    canonicalBaseUrl: string;
    name: string;
  }> = [];
  for (const sib of siblings) {
    const pub = pubBySite.get(String(sib._id));
    if (pub?.canonicalBaseUrl) {
      result.push({
        language: String(sib.language || "en"),
        canonicalBaseUrl: String(pub.canonicalBaseUrl),
        name: String(sib.name || ""),
      });
    }
  }
  return result;
}

export async function llmsPreview(siteId: string) {
  const site: any = await ownSite(siteId);
  const pub: any = await PublishingSettings.findOne({ siteId }).lean();
  const pages: any[] = await SitePage.find({ siteId })
    .sort({ _id: 1 })
    .lean();
  const products: any[] = site.productIds?.length
    ? await Product.find({ _id: { $in: site.productIds } }).lean()
    : [];
  const facts: any[] = await FactSheet.find({ status: "confirmed" })
    .sort({ _id: -1 })
    .limit(60)
    .lean();
  const alternateSites = await resolveAlternateSites(site);

  const snapshotLike: Snapshot = {
    site: {
      name: site.name,
      language: site.language || "en",
      businessBrief: site.businessBrief,
      demoOnly: site.demoOnly,
    },
    settings: {
      canonicalBaseUrl:
        pub?.canonicalBaseUrl || "https://your-domain.example",
      alternateSites,
    },
    facts: facts.map((f) => ({
      id: String(f._id),
      revision: f.revision,
      type: f.type,
      value: f.value,
      subjectType: f.subjectType,
      subjectId: f.subjectId ? String(f.subjectId) : null,
    })),
    products: products.map((p) => ({
      id: String(p._id),
      name: p.name,
      sku: p.sku,
      category: p.category ?? null,
      summary: p.description ?? "",
      assetIds: (p.assetIds ?? []).map(String),
    })),
    pages: pages.map((p) => ({
      nodeKey: p.nodeKey,
      path: p.path,
      type: p.type,
      productId: p.productId ? String(p.productId) : null,
      title: p.title,
      metaDescription: p.metaDescription ?? "",
      presentation: p.presentation ?? undefined,
      refs: p.refs ?? [],
      blocks: [],
    })),
    assets: {},
    createdAt: new Date().toISOString(),
  };

  const llmsTxt = buildLlmsTxt(snapshotLike);
  return {
    llmsTxt,
    pageCount: pages.length,
    productCount: products.length,
    factCount: facts.length,
  };
}

export async function expandGeoLandingPages(
  siteId: string,
  rawInput: unknown,
  actor: string,
) {
  const input = geoLandingInput.parse(rawInput);
  const addedNodes: string[] = [];
  const createdPages: Array<{
    id: string;
    nodeKey: string;
    path: string;
    title: string;
  }> = [];
  let planRevision = 1;

  await mongoose.connection.transaction(async (session) => {
    const site: any = await ownSite(siteId, session);
    ensure(!site.demoOnly, 409, "DEMO_ONLY");

    const plan = site.plan ?? { nodes: [], keywords: [], clusters: [] };
    const existingNodes: any[] = Array.isArray(plan.nodes) ? [...plan.nodes] : [];
    const existingKeys = new Set(existingNodes.map((n) => String(n.key)));
    const existingPaths = new Set(existingNodes.map((n) => String(n.path)));
    ensure(
      existingNodes.length + input.topics.length <= 50,
      409,
      "PLAN_NODE_LIMIT_EXCEEDED",
    );

    const confirmedFacts: any[] = await FactSheet.find({ status: "confirmed" })
      .sort({ _id: -1 })
      .limit(20)
      .session(session)
      .lean();
    const factRefs = confirmedFacts.slice(0, 4).map((f) => ({
      factId: String(f._id),
      revision: Number(f.revision ?? 1),
    }));
    const factSummary = confirmedFacts
      .slice(0, 4)
      .map((f) => String(f.value))
      .join(" · ");

    const newNodes: any[] = [];
    for (let i = 0; i < input.topics.length; i++) {
      const topic = input.topics[i];
      const baseSlug = slugify(topic.keyword || topic.title, `geo-topic-${i + 1}`);
      let key = `geo-${baseSlug}`.slice(0, 56);
      let suffix = 1;
      while (existingKeys.has(key)) {
        key = `geo-${baseSlug.slice(0, 46)}-${++suffix}`;
      }
      let pagePath = `/solutions/${baseSlug}`;
      suffix = 1;
      while (existingPaths.has(pagePath)) {
        pagePath = `/solutions/${baseSlug}-${++suffix}`;
      }
      existingKeys.add(key);
      existingPaths.add(pagePath);

      const node = {
        key,
        type: "solution",
        path: pagePath,
        title: topic.title,
        parentKey: null,
        productId: topic.productId ?? null,
        keywords: [topic.keyword],
        intent: "source",
      };
      existingNodes.push(node);
      newNodes.push({ node, topic });
      addedNodes.push(key);
    }

    const updatedSite = await Site.findOneAndUpdate(
      { _id: site._id, planRevision: site.planRevision },
      {
        $set: {
          plan: {
            ...plan,
            nodes: existingNodes,
            keywords: Array.isArray(plan.keywords) ? plan.keywords : [],
            clusters: Array.isArray(plan.clusters) ? plan.clusters : [],
          },
        },
        $inc: { planRevision: 1, revision: 1 },
      },
      { session, new: true },
    );
    ensure(updatedSite, 409, "REVISION_CONFLICT");
    planRevision = Number(updatedSite.planRevision);

    for (const { node, topic } of newNodes) {
      const marketLine = topic.targetMarket
        ? ` Tailored for procurement teams in ${topic.targetMarket}.`
        : "";
      const pageData = {
        title: topic.title.slice(0, 100),
        metaDescription:
          `${topic.title} — ${topic.keyword}. Direct B2B specification, documentation, and OEM quotation from ${site.name}.`.slice(
            0,
            200,
          ),
        refs: factRefs,
        blocks: [
          {
            key: "geo-overview",
            type: "text",
            heading: topic.title.slice(0, 160),
            body: `${site.name} supplies ${topic.keyword} engineered for industrial and commercial B2B buyers.${marketLine}${factSummary ? " Verified operational background: " + factSummary + "." : ""}`,
            table: null,
            faq: [],
            assetId: null,
            alt: "",
            refs: factRefs,
          },
          {
            key: "geo-scenarios",
            type: "application-scenarios",
            heading: `Deployment Scenarios for ${topic.keyword}`.slice(0, 160),
            body: `Evaluate engineering fit, compliance paperwork, and sourcing workflow for ${topic.keyword} projects.`,
            table: null,
            faq: [],
            assetId: null,
            alt: "",
            items: [
              {
                title: "Specification & Technical Fit",
                body: `Match ${topic.keyword} drawings, interfaces, and materials to your site requirements.`,
                assetId: null,
                alt: "",
                href: "#inquiry",
                refs: [],
              },
              {
                title: "OEM / Private-Label Sourcing",
                body: "Request sample evaluation, inspection reports, and export packing plans.",
                assetId: null,
                alt: "",
                href: "#inquiry",
                refs: [],
              },
            ],
            refs: [],
          },
          {
            key: "geo-faq",
            type: "faq",
            heading: `Buyer FAQ: ${topic.keyword}`.slice(0, 160),
            body: `Key technical and procurement answers regarding ${topic.keyword}.`,
            table: null,
            faq: [
              {
                question: `How can buyers request specifications or samples for ${topic.keyword}?`,
                answer: `Submit your operating parameters or target quantities via the quotation form below to receive technical drawings and lead-time confirmation from ${site.name}.`,
                detail: "",
              },
            ],
            assetId: null,
            alt: "",
            refs: [],
          },
        ],
      };
      const created = await writePage(
        updatedSite,
        node,
        pageData,
        actor,
        session,
        0,
        undefined,
        "geo.landing_created",
      );
      createdPages.push({
        id: String(created._id),
        nodeKey: node.key,
        path: node.path,
        title: created.title,
      });
    }

    await AuditLog.create(
      [
        {
          action: "site.geo_landing_pages.expanded",
          actorId: actor,
          targetId: siteId,
        },
      ],
      { session },
    );
  });

  return {
    addedNodes,
    createdPages,
    planRevision,
  };
}

export async function cloneSiteLocale(
  siteId: string,
  rawInput: unknown,
  actor: string,
) {
  const input = cloneLocaleInput.parse(rawInput);
  let clonedSite: any;
  let clonedPages = 0;
  let localeGroupId = "";

  await mongoose.connection.transaction(async (session) => {
    const source: any = await ownSite(siteId, session);
    ensure(!source.demoOnly, 409, "DEMO_ONLY");
    ensure(
      source.language !== input.targetLanguage,
      409,
      "LOCALE_ALREADY_EXISTS",
    );

    localeGroupId = source.localeGroupId || randomUUID();
    if (source.localeGroupId) {
      const dup = await Site.exists({
        localeGroupId,
        language: input.targetLanguage,
        status: { $ne: "archived" },
      }).session(session);
      ensure(!dup, 409, "LOCALE_ALREADY_EXISTS");
    } else {
      await Site.updateOne(
        { _id: source._id },
        { $set: { localeGroupId } },
        { session },
      );
    }

    const cloneName =
      input.name?.trim() ||
      `${source.name} (${input.targetLanguage.toUpperCase()})`.slice(0, 120);

    [clonedSite] = await Site.create(
      [
        {
          name: cloneName,
          language: input.targetLanguage,
          localeGroupId,
          isLocaleClone: true,
          templateId: source.templateId,
          skillId: source.skillId,
          storefrontTheme: source.storefrontTheme,
          brandColor: source.brandColor,
          logoId: source.logoId ?? null,
          logoDesign: source.logoDesign,
          productIds: Array.isArray(source.productIds) ? source.productIds : [],
          targetMarkets: Array.isArray(source.targetMarkets)
            ? source.targetMarkets
            : ["Global"],
          businessBrief: source.businessBrief,
          buyerProfile: source.buyerProfile,
          brandChannels: source.brandChannels,
          designDirection: source.designDirection,
          autoImages: Boolean(source.autoImages),
          plan: source.plan,
          confirmedPlanHash: source.confirmedPlanHash,
          planRevision: 1,
          status: "draft",
        },
      ],
      { session },
    );

    const srcPages: any[] = await SitePage.find({ siteId: source._id })
      .sort({ _id: 1 })
      .session(session)
      .lean();
    for (const sp of srcPages) {
      const [newPage] = await SitePage.create(
        [
          {
            siteId: clonedSite._id,
            nodeKey: sp.nodeKey,
            path: sp.path,
            type: sp.type,
            productId: sp.productId ?? undefined,
            title: sp.title,
            metaDescription: sp.metaDescription ?? "",
            presentation: sp.presentation ?? null,
            refs: Array.isArray(sp.refs) ? sp.refs : [],
            revision: 1,
            reviewStatus: "draft",
          },
        ],
        { session },
      );
      const srcBlocks: any[] = await SiteBlock.find({ pageId: sp._id })
        .sort({ order: 1 })
        .session(session)
        .lean();
      for (const sb of srcBlocks) {
        await SiteBlock.create(
          [
            {
              siteId: clonedSite._id,
              pageId: newPage._id,
              key: sb.key,
              type: sb.type,
              order: sb.order,
              heading: sb.heading,
              body: sb.body,
              table: sb.table ?? null,
              faq: Array.isArray(sb.faq) ? sb.faq : [],
              assetId: sb.assetId ?? null,
              alt: sb.alt ?? "",
              layout: sb.layout,
              tone: sb.tone,
              design: sb.design,
              items: sb.items,
              refs: Array.isArray(sb.refs) ? sb.refs : [],
              revision: 1,
            },
          ],
          { session },
        );
      }
      clonedPages++;
    }

    await AuditLog.create(
      [
        {
          action: "site.locale_cloned",
          actorId: actor,
          targetId: String(clonedSite._id),
        },
      ],
      { session },
    );
  });

  return {
    site: siteDto(clonedSite),
    clonedPages,
    localeGroupId,
  };
}
