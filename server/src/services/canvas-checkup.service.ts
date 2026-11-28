import { isDeepStrictEqual } from "node:util";
import { DomUtils, parseDocument } from "htmlparser2";
import { z } from "zod";
import { AppError, ensure } from "../errors";
import { AgentRun, Asset, FactSheet, Product, Site, SitePage } from "../models";
import { revision } from "../validators/catalog.validator";
import { pageInput, type PageInput } from "../validators/sites.validator";
import { assertSnapshot } from "./agents/runtime";
import type { AgentRunDoc } from "./agents/types";
import { BASELINE_DIMENSIONS } from "./agents/quality-baseline";
import { reviewOutput } from "./agents/validation";
import { pendingDetail } from "./b2b-template.service";
import { intactSentences } from "./copy-integrity";
import { isDemoFact, type Issue } from "./page-validation.service";
import {
  ownedPage,
  ownSite,
  pageView,
  previewCanvas,
  previewDraft,
  siteDto,
} from "./sites.service";

export type CanvasCheck = {
  id: string;
  blockKey: string | null;
  code: string;
  severity: "info" | "warning" | "error";
  action?: "simplify-cta" | "complete-alt";
};
export type CanvasCheckup = {
  pageRevision: number;
  siteRevision: number;
  matchedReport: {
    reviewMode: "structural" | "text" | "visual";
    structuralScore: number | null;
    findings: Array<{
      blockKey: string | null;
      code: string;
      severity: CanvasCheck["severity"];
      recommendation: string;
    }>;
  } | null;
  checks: CanvasCheck[];
  readiness: number | null;
};

type Page = Awaited<ReturnType<typeof pageView>>;
type Checkable = Pick<Page, "path" | "blocks" | "presentation" | "issues">;
const draftInput = z
  .object({ pageRevision: revision, siteRevision: revision, data: pageInput })
  .strict();
type Element = ReturnType<typeof DomUtils.findAll>[number];
const word = /[\p{L}\p{N}]/u;
const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const textOf = (element: Element | undefined) =>
  element ? DomUtils.textContent(element).trim() : "";

function visible(element: Element) {
  let child = element;
  for (
    let parent = DomUtils.getParent(child);
    parent;
    parent = DomUtils.getParent(child)
  ) {
    if (!DomUtils.isTag(parent)) break;
    if ("hidden" in child.attribs || child.attribs["aria-hidden"] === "true")
      return false;
    if (
      parent.name === "details" &&
      !("open" in parent.attribs) &&
      child.name !== "summary"
    )
      return false;
    child = parent;
  }
  return (
    !("hidden" in child.attribs) && child.attribs["aria-hidden"] !== "true"
  );
}

function samePageAnchor(href: string, path: string, anchor: string) {
  const [target, fragment] = href.split("#");
  return (
    fragment === anchor &&
    (!target || target.replace(/\/$/, "") === path.replace(/\/$/, ""))
  );
}

function closingCta(page: Checkable, inquiry: Element | undefined) {
  const block = page.blocks.at(-1);
  if (
    !block ||
    block.type !== "cta" ||
    !inquiry ||
    block.assetId ||
    block.alt ||
    block.refs.length ||
    block.faq.length ||
    block.table
  )
    return null;
  // Never remove distinct text, evidence, imagery, an independent link, or a
  // section that another current block links to. The final CTA can already be
  // suppressed by the renderer, so the list still links to its persisted key.
  const formCopy = DomUtils.findAll(
    (e) => e.name === "h2" || e.name === "p",
    inquiry.children,
  ).filter(visible);
  // The inquiry heading is always rendered, including in the publication.
  // Preview-only help text cannot justify deleting a distinct CTA description.
  const inquiryCopy = new Set([
    "",
    normalize(textOf(formCopy.find((element) => element.name === "h2"))),
    ...(page.presentation?.inquiryLead
      ? [normalize(page.presentation.inquiryLead)]
      : []),
  ]);
  const duplicates = (value: string) => inquiryCopy.has(normalize(value));
  if (!duplicates(block.heading) || !duplicates(block.body)) return null;
  const items = block.items ?? [];
  if (
    items.length > 1 ||
    items.some(
      (i) =>
        i.assetId ||
        i.alt ||
        i.refs.length ||
        !duplicates(i.body) ||
        !duplicates(i.title) ||
        (i.href && !samePageAnchor(i.href, page.path, "inquiry")),
    )
  )
    return null;
  if (
    page.blocks.some((b) =>
      b.items?.some(
        (i) =>
          i.href && samePageAnchor(i.href, page.path, `block-${block.key}`),
      ),
    )
  )
    return null;
  return block;
}

function renderedChecks(page: Checkable, html: string, allowActions = true) {
  const root = parseDocument(html);
  const elements = DomUtils.findAll(() => true, root.children).filter(visible);
  const byId = new Map(
    elements.filter((e) => e.attribs.id).map((e) => [e.attribs.id, e]),
  );
  const visibleKeys = new Set(
    page.blocks.filter((b) => byId.has(`block-${b.key}`)).map((b) => b.key),
  );
  const field = (name: string) =>
    elements.find((e) => e.attribs["data-canvas-field"] === name);
  const headline = textOf(
    field("headline") ?? elements.find((e) => e.name === "h1"),
  );
  const summary = textOf(field("summary"));
  const primary = field("primaryActionLabel");
  const destination = primary?.attribs.href ?? "";
  const anchor = destination.split("#")[1];
  // Paths outside this page are not browser-tested here; only require a valid
  // local shape. For an in-page link the target must actually exist.
  const clearAction =
    word.test(textOf(primary)) &&
    ((/^\/(?!\/)[a-z0-9/_\-.]*\/?$/i.test(destination) &&
      destination !== page.path) ||
      (!!anchor &&
        byId.has(anchor) &&
        samePageAnchor(destination, page.path, anchor)));
  const hasHeadline = word.test(headline);
  const conciseHeadline =
    hasHeadline &&
    Array.from(headline).length <= 72 &&
    headline.split(/\s+/).length <= 12;
  const hasSummary = word.test(summary);
  const redundant = closingCta(page, byId.get("inquiry"));
  const all = new Map<string, CanvasCheck>();
  function add(
    code: string,
    blockKey: string | null,
    severity: CanvasCheck["severity"],
    action?: CanvasCheck["action"],
  ) {
    const id = `${code}:${blockKey ? `block:${blockKey}` : "page"}`;
    const prior = all.get(id);
    if (!prior || (allowActions && !prior.action && action))
      all.set(id, {
        id,
        code,
        blockKey,
        severity,
        ...(allowActions && action ? { action } : {}),
      });
  }
  if (!hasHeadline) add("HERO_HEADLINE_MISSING", null, "warning");
  else if (!conciseHeadline) add("HERO_HEADLINE_LONG", null, "warning");
  if (!hasSummary) add("HERO_SUMMARY_MISSING", null, "info");
  if (!clearAction) add("PRIMARY_ACTION_UNCLEAR", null, "warning");
  if (redundant)
    add(
      "CTA_REDUNDANT",
      allowActions || visibleKeys.has(redundant.key) ? redundant.key : null,
      "warning",
      "simplify-cta",
    );
  let missingRenderedAlt = false;
  for (const block of page.blocks) {
    const el = byId.get(`block-${block.key}`);
    if (!el || block.type !== "image" || !block.assetId) continue;
    const assetPath = `/api/v1/assets/${block.assetId}`;
    const image = DomUtils.findAll(
      (e) => e.name === "img" && e.attribs.src === assetPath,
      el.children,
    ).find(visible);
    if (!image || image.attribs.alt?.trim()) continue;
    missingRenderedAlt = true;
    const caption = block.body.trim();
    const trustedCaption =
      word.test(caption) &&
      Array.from(caption).length <= 125 &&
      !/[<>\p{Cc}]|https?:\/\/|www\./iu.test(caption) &&
      !/^\s*(?:buy|contact|request|read|download|visit|compare|order|click|book)\b/i.test(
        caption,
      ) &&
      !pendingDetail(caption) &&
      intactSentences(caption) === caption &&
      !page.issues.some(
        (issue) =>
          issue.blockKey === block.key && issue.code !== "IMAGE_ALT_REQUIRED",
      );
    add(
      "IMAGE_ALT_REQUIRED",
      block.key,
      "error",
      trustedCaption ? "complete-alt" : undefined,
    );
  }
  for (const issue of page.issues)
    add(
      issue.code,
      issue.blockKey && visibleKeys.has(issue.blockKey) ? issue.blockKey : null,
      "error",
    );
  const readiness = elements.some((e) => e.name === "main")
    ? (page.issues.length === 0 ? 40 : 0) +
      (conciseHeadline ? 20 : 0) +
      (hasSummary ? 15 : 0) +
      (clearAction && !redundant ? 15 : 0) +
      (!missingRenderedAlt ? 10 : 0)
    : null;
  return { checks: [...all.values()].slice(0, 48), readiness, visibleKeys };
}

const findReview = async (
  page: Page,
  site: { revision: number; planRevision: number },
  visibleKeys: ReadonlySet<string>,
): Promise<CanvasCheckup["matchedReport"]> => {
  const step = {
    key: page.nodeKey,
    expectedRevision: page.revision,
    status: "succeeded",
  };
  const runs = await AgentRun.find(
    {
      kind: "site.agent",
      step: "review",
      status: "succeeded",
      active: false,
      cancelRequested: { $ne: true },
      siteId: page.siteId,
      "inputSnapshot.site.id": page.siteId,
      "inputSnapshot.site.revision": site.revision,
      "inputSnapshot.site.planRevision": site.planRevision,
      "inputSnapshot.pages": {
        $elemMatch: {
          id: page.id,
          nodeKey: page.nodeKey,
          path: page.path,
          type: page.type,
          productId: page.productId,
        },
      },
      steps: { $elemMatch: step },
    },
    {
      siteId: 1,
      "inputSnapshot.site": 1,
      "inputSnapshot.facts": 1,
      "inputSnapshot.products": 1,
      steps: { $elemMatch: step },
    },
  )
    .sort({ _id: -1 })
    .limit(8)
    .lean();
  const current: PageInput = {
    title: page.title,
    metaDescription: page.metaDescription,
    ...(page.presentation ? { presentation: page.presentation } : {}),
    refs: page.refs,
    blocks: page.blocks,
  };
  for (const row of runs) {
    const run = row as unknown as AgentRunDoc;
    const unit = run.steps[0];
    const out = unit?.output as {
      reviewMode?: unknown;
      findings?: unknown[];
      baseline?: { structural?: Record<string, unknown> };
      requiresHumanVisualReview?: boolean;
    } | null;
    if (
      !Array.isArray(run.inputSnapshot?.facts) ||
      !Array.isArray(run.inputSnapshot?.products) ||
      !isDeepStrictEqual(unit?.draft, current) ||
      !unit?.capture?.metrics?.length ||
      !Array.isArray(out?.findings)
    )
      continue;
    const mode = out.reviewMode;
    if (mode !== "structural" && mode !== "text" && mode !== "visual") continue;
    if (mode === "visual" && out.requiresHumanVisualReview !== false) continue;
    try {
      await assertSnapshot(run);
    } catch (error) {
      if (
        error instanceof AppError &&
        ["SOURCE_CHANGED", "NOT_FOUND"].includes(error.code)
      )
        continue;
      throw error;
    }
    const structural = BASELINE_DIMENSIONS.map(
      (key) => out.baseline?.structural?.[key],
    );
    const structuralScore = structural.every(
      (v): v is number =>
        typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5,
    )
      ? Math.round(
          (structural.reduce((sum, n) => sum + n, 0) / structural.length) * 10,
        ) / 10
      : null;
    const findings = out.findings.slice(0, 12).flatMap((finding) => {
      const parsed = reviewOutput.shape.findings.element.safeParse(finding);
      if (
        !parsed.success ||
        !parsed.data.recommendation.trim() ||
        (parsed.data.blockKey !== null &&
          !visibleKeys.has(parsed.data.blockKey))
      )
        return [];
      return [parsed.data];
    });
    return { reviewMode: mode, findings, structuralScore };
  }
  return null;
};

async function assertCheckupRevisions(
  id: string,
  pageRevision: number,
  site: Awaited<ReturnType<typeof ownSite>>,
) {
  const [samePage, sameSite] = await Promise.all([
    SitePage.exists({ _id: id, siteId: site._id, revision: pageRevision }),
    Site.exists({
      _id: site._id,
      revision: site.revision,
      planRevision: site.planRevision,
      confirmedPlanHash: site.confirmedPlanHash ?? null,
      ...(site.demoMode ? { demoMode: true } : { demoMode: { $ne: true } }),
    }),
  ]);
  ensure(samePage && sameSite, 409, "REVISION_CONFLICT");
}

async function draftIssues(
  input: PageInput,
  site: Awaited<ReturnType<typeof ownSite>>,
  previewIssues: Issue[],
) {
  const issues = [...previewIssues];
  const assetIds = input.blocks.flatMap((block) => [
    block.assetId,
    ...(block.items ?? []).map((item) => item.assetId),
  ]);
  const ids = [...new Set(assetIds.filter((id): id is string => !!id))];
  const refs = [
    ...input.refs,
    ...input.blocks.flatMap((b) => [
      ...b.refs,
      ...(b.items ?? []).flatMap((i) => i.refs),
    ]),
  ];
  const [assets, withdrawn, referencedDemoFacts] = await Promise.all([
    Asset.find({ _id: { $in: ids }, status: "ready" })
      .select("mime")
      .lean(),
    Product.exists({
      _id: { $in: site.productIds },
      crmSourceStatus: { $in: ["archived", "withdrawn"] },
    }),
    FactSheet.find({
      _id: { $in: [...new Set(refs.map((ref) => ref.factId))] },
      $or: [
        { demoOnly: true },
        { status: "candidate" },
        { "source.kind": "demo-fixture" },
      ],
    })
      .select("status demoOnly source.kind")
      .lean(),
  ]);
  const mimeById = new Map(
    assets.map((asset) => [String(asset._id), asset.mime]),
  );
  function add(code: string, field: string, blockKey: string | null = null) {
    issues.push({ code, field, blockKey, token: "" });
  }
  if (withdrawn) add("CRM_SOURCE_WITHDRAWN", "site");
  if (site.demoOnly) add("DEMO_ONLY", "site");
  if (
    referencedDemoFacts.some(
      (fact) =>
        fact.demoOnly ||
        fact.source?.kind === "demo-fixture" ||
        (isDemoFact(fact) &&
          (site.demoMode || fact.source?.kind === "ai-suggested")),
    )
  )
    add("DEMO_FACTS_UNCONFIRMED", "page");
  if (!siteDto(site).planConfirmed) add("PLAN_NOT_CONFIRMED", "page");
  if (site.status === "archived") add("SITE_ARCHIVED", "page");
  for (const block of input.blocks) {
    const image = (id: string) =>
      ["image/jpeg", "image/png", "image/webp"].includes(
        mimeById.get(id) ?? "",
      );
    if (
      (block.assetId && !image(block.assetId)) ||
      block.items?.some(
        (item) =>
          item.assetId &&
          (block.type === "downloads"
            ? mimeById.get(item.assetId) !== "application/pdf"
            : !image(item.assetId)),
      )
    )
      add("IMAGE_UNAVAILABLE", `blocks.${block.key}`, block.key);
  }
  return issues;
}

export async function canvasCheckup(
  id: string,
  input?: unknown,
  mode: "saved" | "draft" = "saved",
): Promise<CanvasCheckup> {
  const draft = mode === "draft" ? draftInput.parse(input) : null;
  const page = await ownedPage(id);
  const site = await ownSite(String(page.siteId));
  if (draft) {
    ensure(
      page.revision === draft.pageRevision &&
        site.revision === draft.siteRevision,
      409,
      "REVISION_CONFLICT",
    );
    const preview = await previewDraft(id, draft.data, { canvas: true });
    const issues = await draftIssues(draft.data, site, preview.issues);
    const { checks, readiness } = renderedChecks(
      { ...draft.data, path: page.path, issues },
      preview.html,
      false,
    );
    await assertCheckupRevisions(id, draft.pageRevision, site);
    return {
      pageRevision: page.revision,
      siteRevision: site.revision,
      matchedReport: null,
      checks,
      readiness,
    };
  }
  const dto = await pageView(page, site);
  // Use renderer output for stable visible IDs; never execute the HTML or call AI.
  const preview = await previewCanvas(id);
  ensure(preview.hash === dto.hash, 409, "REVISION_CONFLICT");
  const { checks, readiness, visibleKeys } = renderedChecks(dto, preview.html);
  const matchedReport = await findReview(dto, site, visibleKeys);
  await assertCheckupRevisions(id, dto.revision, site);
  return {
    pageRevision: dto.revision,
    siteRevision: site.revision,
    matchedReport,
    checks,
    readiness,
  };
}
