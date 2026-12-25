// S35 stage B: AI illustration fill for generated pages.
//
// Runs inside the site.agent Worker unit, after the model result is stored and
// before the unit is applied, so it shares the run lease, fence and resume
// path. It is opt-in (site.autoImages) and needs a configured images provider.
// Each slot is billed through generateImage (reserve/settle per image). The
// generated asset id is persisted on the unit before use, and the billing
// operation is stable per run+slot, so a resumed unit never pays twice. Any
// failure skips the slot with a fixed event code; the run never fails because
// of illustrations. Existing images are never replaced.
import mongoose from "mongoose";
import { AgentRun, Asset, Site } from "../../models";
import { AppError } from "../../errors";
import * as v from "../../validators/sites.validator";
import { sha } from "../catalog.service";
import { validatePage } from "../page-validation.service";
import { generateImage } from "../image-studio.service";
import { imageProviderAvailable } from "../ai-provider-resolve";
import { readAsset } from "../storage.service";
import { vectorizeMonochromeLogo } from "../logo-vectorizer.service";
import type { VectorEmblemSpec } from "../svg-logo-compiler.service";
import { selectHomeMovementsForSite } from "./bespoke-prompts";
import type { AgentResult } from "../site-agent-provider.service";
import { fenceRun, ownRun } from "./runtime";
import {
  normalizeNullableAxes,
  repairDraftPage,
  snapshotIdentifiers,
  validateGeneratedComposition,
} from "./validation";
import { runBounded } from "./outline";
import type {
  AgentInputSnapshot, AgentRunDoc, AgentSnapshotFact, AgentSnapshotProduct,
  AgentStepUnit, AgentTaskDoc,
} from "./types";

export type ImageSlot = {
  key: string;
  blockKey: string;
  itemIndex: number | null;
  kind: "hero" | "split" | "gallery" | "features" | "product";
  composition: "campaign" | "still-life" | "detail";
  subject: string;
  alt: string;
  insertHero?: boolean;
};

const clampInt = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) ? Math.min(12, Math.max(0, n)) : fallback;
};

/** Per-page illustration caps (AUTO_IMAGE_HOME_MAX / AUTO_IMAGE_DETAIL_MAX). */
export function autoImageCaps() {
  return {
    home: clampInt(process.env.AUTO_IMAGE_HOME_MAX, 6),
    detail: clampInt(process.env.AUTO_IMAGE_DETAIL_MAX, 3),
  };
}

/** Bounded parallel image fills per unit (AUTO_IMAGE_CONCURRENCY, default 2, 1-4). */
export function autoImageConcurrency(
  raw: string | undefined = process.env.AUTO_IMAGE_CONCURRENCY,
): number {
  const n = Number(raw);
  if (raw === undefined || !raw.trim() || !Number.isInteger(n)) return 2;
  return Math.min(4, Math.max(1, n));
}

const IMAGE_ISSUES = new Set(["CONTENT_IMAGE_REQUIRED", "IMAGE_ALT_REQUIRED"]);
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const RULES =
  "Commercial B2B illustration. No people, no human faces or hands, no readable text, letters, numbers, labels, LCD digits, dial markings, watermarks or logos anywhere on the product or scene.";

const heroDesign: NonNullable<v.PageInput["blocks"][number]["design"]> = {
  purpose: "context",
  frame: "story",
  ratio: "landscape",
  fit: "cover",
  focus: "center",
  density: "comfortable",
};

const visualFields =
  /^(?:product\.)?(?:material|appearance|shape|finish|surface|colou?r|dimensions?|size|proportions?|components?|features?|spec(?:ification)?s?)(?:[._-][a-z0-9]+)*$/i;

function visualText(raw: string) {
  if (
    /@|https?:|[<>{}]|(?:ignore|instruction|prompt|watermark|password|contact|email|tel:|phone|忽略|指令|电话|联系|邮箱)/i.test(
      raw,
    )
  )
    return "";
  return clip(raw.replace(/[^\p{L}\p{N} .,+×%°/()-]/gu, " "), 96);
}

/** Only the category and confirmed, same-product visual facts may describe the
 * object. The opaque identity distinguishes even two products in one category. */
export function buildVisualAnchor(
  product: AgentSnapshotProduct,
  facts: AgentSnapshotFact[],
) {
  const details = new Set<string>();
  for (const f of facts) {
    if (
      f.subjectType !== "product" ||
      f.subjectId !== product.id ||
      f.status !== "confirmed" ||
      f.demoOnly ||
      f.source?.kind === "demo-fixture" ||
      !visualFields.test(f.type)
    )
      continue;
    const value = visualText(f.value + (f.unit ? " " + f.unit : ""));
    if (value) details.add(f.type.replace(/^product\./, "") + ": " + value);
  }
  return [
    "Product visual anchor " +
      sha(product.id).slice(0, 12) +
      " (reference only, never print).",
    "Category: " + (visualText(product.category ?? "") || "unspecified") + ".",
    ...[...details]
      .sort()
      .slice(0, 8)
      .map((detail) => detail + "."),
    "Keep the same silhouette, material, surface finish, color distribution, proportions and component placement in every view. Show only supported features. Do not invent details.",
  ].join(" ");
}

export function productForSlot(
  snapshot: AgentInputSnapshot,
  unit: AgentStepUnit,
  page: v.PageInput,
  slot: ImageSlot,
) {
  const { site, products } = snapshot;
  const nodes = site.plan?.nodes ?? [];
  const block = page.blocks.find((b) => b.key === slot.blockKey);
  const item = slot.itemIndex === null ? null : block?.items?.[slot.itemIndex];
  const linked =
    item?.href &&
    nodes.find((n) => n.type === "product" && n.path === item.href);
  if (linked && linked.productId)
    return products.find((p) => p.id === linked.productId);
  // A gallery/application item can cite a specific product without linking it.
  const refs = item?.refs ?? block?.refs ?? [];
  const ids = new Set(
    snapshot.facts
      .filter(
        (f) =>
          f.subjectType === "product" &&
          f.subjectId &&
          f.status === "confirmed" &&
          !f.demoOnly &&
          refs.some(
            (ref) => ref.factId === f.id && ref.revision === f.revision,
          ),
      )
      .map((f) => f.subjectId),
  );
  if (ids.size)
    return ids.size === 1 ? products.find((p) => ids.has(p.id)) : undefined;
  if (unit.node?.productId)
    return products.find((p) => p.id === unit.node?.productId);
  if (unit.node?.type !== "home" && unit.node?.type !== "category")
    return undefined;
  if (products.length === 1) return products[0];
  if (unit.node?.type === "home" && slot.kind === "hero") {
    const first = nodes.find((n) => n.type === "product" && n.productId);
    return products.find(
      (p) => p.id === (first?.productId ?? site.productIds[0]),
    );
  }
  return undefined;
}

// Auto-illustration alone never authorizes sending a customer photograph.
async function referencePhotos({ site, products }: AgentInputSnapshot) {
  const references = new Map<string, string>();
  if (!site.autoImages || !site.autoRestyle || site.demoOnly || site.demoMode)
    return references;
  const ids = products.flatMap((p) => p.assetIds ?? []);
  if (
    !ids.length ||
    !(await Site.exists({
      _id: site.id,
      autoImages: true,
      autoRestyle: true,
      demoOnly: { $ne: true },
      demoMode: { $ne: true },
    }))
  )
    return references;
  const photos = await Asset.find({
    _id: { $in: ids },
    status: "ready",
    kind: "image",
    mime: /^image\/(png|jpeg|webp)$/,
    generatedConcept: { $ne: true },
    originKey: { $exists: false },
    crmImportKey: { $exists: false },
  })
    .select("_id")
    .lean();
  const allowed = new Set(photos.map((a) => String(a._id)));
  for (const product of products) {
    const id = product.assetIds?.find((id) => allowed.has(id));
    if (id) references.set(product.id, id);
  }
  return references;
}

/** Plans missing-image slots in priority order; never targets existing images. */
export function planImageSlots(
  page: v.PageInput,
  options: {
    siteName: string;
    max: number;
    productPaths?: Record<string, { name: string; hasImage: boolean }>;
    /**
     * S50 Step 1: Page/product-specific subject context so every product and
     * key subpage receives its own distinct visual instead of a generic scene.
     */
    heroSubjectHint?: string;
    /**
     * S36 review fix: the rendering pack already has a real first-screen image
     * for this page (own block asset, its product or a product in its
     * category), so no AI hero is generated for it.
     */
    skipHero?: boolean;
  },
): ImageSlot[] {
  const slots: ImageSlot[] = [];
  const subjectOf = (...parts: Array<string | undefined>) =>
    clip(
      [options.siteName + ":", ...parts.filter(Boolean)].join(" ") + ". " + RULES,
      560,
    );
  const hasHero = page.blocks.some((b) => b.type === "image" && !!b.assetId);
  if (!hasHero && !options.skipHero) {
    const empty = page.blocks.find((b) => b.type === "image" && !b.assetId);
    const headline = page.presentation?.headline ?? page.title;
    slots.push({
      key: "hero",
      blockKey: empty?.key ?? "hero-image",
      itemIndex: null,
      kind: "hero",
      composition: "campaign",
      subject: subjectOf(
        options.heroSubjectHint || "hero scene for",
        options.heroSubjectHint ? undefined : headline,
      ),
      alt: clip(headline, 200),
      insertHero: !empty,
    });
  }
  for (const b of page.blocks) {
    if (b.type === "split" && !b.assetId)
      slots.push({
        key: "split:" + b.key,
        blockKey: b.key,
        itemIndex: null,
        kind: "split",
        composition: "still-life",
        subject: subjectOf("companion product scene for", b.heading),
        alt: clip(b.heading || page.title, 200),
      });
  }
  for (const type of ["gallery", "features"] as const)
    for (const b of page.blocks) {
      if (b.type !== type) continue;
      let used = 0;
      for (const [i, item] of (b.items ?? []).entries()) {
        if (item.assetId || used >= 3) continue;
        used++;
        slots.push({
          key: type + ":" + b.key + ":" + i,
          blockKey: b.key,
          itemIndex: i,
          kind: type,
          composition: type === "gallery" ? "detail" : "campaign",
          subject: subjectOf(
            type === "gallery" ? "craft or process detail:" : "application scene:",
            item.title,
            b.heading,
          ),
          alt: clip(item.title || b.heading || page.title, 200),
        });
      }
    }
  for (const b of page.blocks) {
    if (b.type !== "product-grid") continue;
    for (const [i, item] of (b.items ?? []).entries()) {
      const product = item.href ? options.productPaths?.[item.href] : undefined;
      if (item.assetId || !product || product.hasImage) continue;
      slots.push({
        key: "product:" + b.key + ":" + i,
        blockKey: b.key,
        itemIndex: i,
        kind: "product",
        composition: "still-life",
        subject: subjectOf("product concept of", product.name),
        alt: clip(product.name, 200),
      });
    }
  }
  return slots.slice(0, Math.max(0, options.max));
}

/** Applies generated asset ids to their slots; existing images are kept. */
export function applyImageSlots(
  page: v.PageInput,
  slots: ImageSlot[],
  assets: Record<string, string>,
): v.PageInput {
  const out = structuredClone(page);
  for (const slot of slots) {
    const assetId = assets[slot.key];
    if (!assetId) continue;
    if (slot.insertHero) {
      if (out.blocks.some((b) => b.type === "image" && !!b.assetId)) continue;
      out.blocks.unshift({
        key: out.blocks.some((b) => b.key === slot.blockKey)
          ? slot.blockKey + "-ai"
          : slot.blockKey,
        type: "image",
        heading: "",
        body: "",
        table: null,
        faq: [],
        assetId,
        alt: slot.alt || "Illustrative image",
        refs: [],
        ...(out.blocks.some((b) => b.design) ? { design: heroDesign } : {}),
      });
      continue;
    }
    const block = out.blocks.find((b) => b.key === slot.blockKey);
    if (!block) continue;
    if (slot.itemIndex === null) {
      if (block.assetId) continue;
      block.assetId = assetId;
      if (!block.alt.trim()) block.alt = slot.alt || "Illustrative image";
    } else {
      const item = block.items?.[slot.itemIndex];
      if (!item || item.assetId) continue;
      item.assetId = assetId;
      if (!item.alt.trim()) item.alt = slot.alt || "Illustrative image";
    }
  }
  return out;
}

function issueCount(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  page: v.PageInput,
  onlyImage: boolean,
) {
  const site = run.inputSnapshot.site;
  return validatePage(page, run.inputSnapshot.facts, {
    type: unit.node?.type ?? "home",
    productId: unit.node?.productId,
    productIds: site.productIds,
    requiredProductSections: site.plan?.strategy?.productSections,
    paths: (site.plan?.nodes ?? []).map((n) => n.path),
    brandName: site.name,
    language: site.language,
    allowDemoFacts: !!site.demoMode,
    identifiers: snapshotIdentifiers(run),
  }).filter((i) => IMAGE_ISSUES.has(i.code) === onlyImage).length;
}

/**
 * S36 review fix: mirrors the first three sources of the rendering-pack hero
 * fallback (static-template heroFallback): an image already used on the page,
 * the page's product main image, or a product image in its category. Only for
 * pack pages; other pages keep the former AI hero slot.
 */
export function packHeroAvailable(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  page: v.PageInput,
): boolean {
  const site = run.inputSnapshot.site;
  const node = unit.node;
  if (
    !node ||
    !(site.designDirection?.composition?.pack ?? page.presentation?.composition?.pack)
  )
    return false;
  if (
    page.blocks.some(
      (b) =>
        !["downloads", "certifications"].includes(b.type) &&
        (!!b.assetId || (b.items ?? []).some((i) => !!i.assetId)),
    )
  )
    return true;
  const hasImage = (productId?: string | null) =>
    !!productId &&
    !!run.inputSnapshot.products.find((p) => p.id === productId)?.assetIds
      ?.length;
  if (hasImage(node.productId)) return true;
  const prefix = node.path.replace(/\/$/, "") + "/";
  return (site.plan?.nodes ?? []).some(
    (n) =>
      n.type === "product" &&
      n.key !== node.key &&
      ((prefix !== "/" && n.path.startsWith(prefix)) || n.parentKey === node.key) &&
      hasImage(n.productId),
  );
}

function event(code: string) {
  console.error(JSON.stringify({ event: "auto_image_skipped", code }));
  return code;
}

/**
 * Fills missing images for one design/content/refine unit. Returns the result
 * unchanged when disabled, unconfigured or nothing is missing.
 */
export async function fillUnitImages(
  run: AgentRunDoc,
  index: number,
  result: AgentResult,
  task: AgentTaskDoc,
  generate: typeof generateImage = generateImage,
): Promise<AgentResult> {
  const unit = run.steps[index];
  const site = run.inputSnapshot.site;
  if (
    result.errorCode ||
    !site.autoImages ||
    !unit?.node ||
    !["design", "content", "refine"].includes(run.step) ||
    (run.step === "design" && !unit.pageKind)
  )
    return result;
  const raw = normalizeNullableAxes(result.output) as {
    page?: unknown;
  } & Record<string, unknown>;
  const parsed = v.pageInput.safeParse(raw?.page);
  if (!parsed.success) return result;
  const page = repairDraftPage(run, unit, parsed.data, {
    preserveImageLayouts: true,
  });
  const baseNonImageIssues = issueCount(run, unit, page, false);
  // On design proposals (which reject on validatePage issues), skip image spend
  // until non-image issues clear. On content/refine drafts (which save whenever
  // composition passes), generate dedicated visuals so subpages never fall back
  // to cloning the homepage hero.
  if (run.step === "design") {
    if (baseNonImageIssues > 0) return result;
  } else {
    try {
      validateGeneratedComposition(run, page, unit.node.type);
    } catch {
      return result;
    }
  }
  const isHome = unit.node.type === "home";
  const caps = autoImageCaps();
  const productPaths: Record<string, { name: string; hasImage: boolean }> = {};
  for (const n of site.plan?.nodes ?? []) {
    if (n.type !== "product" || !n.productId) continue;
    const p = run.inputSnapshot.products.find((x) => x.id === n.productId);
    if (p) productPaths[n.path] = { name: p.name, hasImage: !!p.assetIds?.length };
  }
  const nodeProduct = unit.node.productId
    ? run.inputSnapshot.products.find((x) => x.id === unit.node?.productId)
    : undefined;
  const heroSubjectHint = nodeProduct
    ? "dedicated product photography of " + nodeProduct.name
    : unit.node.type === "certifications"
      ? "quality inspection laboratory, calibration bench and precision measurement instrumentation"
      : unit.node.type === "customization"
        ? "OEM custom engineering workbench, anodized prototypes and precision assembly line"
        : unit.node.type === "factory" || unit.node.type === "about"
          ? "architectural modern manufacturing facility and clean assembly environment"
          : undefined;
  const slots = planImageSlots(page, {
    siteName: site.name,
    max: isHome ? caps.home : caps.detail,
    productPaths,
    heroSubjectHint,
    skipHero: packHeroAvailable(run, unit, page),
  });
  if (!slots.length) return result;
  // S36: platform image service or the organization's own (see resolver).
  if (!(await imageProviderAvailable())) return result;

  const palette = (site.designDirection?.composition?.palette ??
    page.presentation?.composition?.palette) as
    | "obsidian"
    | "ivory"
    | "clay"
    | "graphite"
    | "cobalt"
    | "forest"
    | "ocean"
    | "violet"
    | "brand"
    | undefined;
  const activeSkillId =
    site.skillId ??
    site.designDirection?.composition?.pack ??
    page.presentation?.composition?.pack;
  const proposal =
    unit.pageKind === "detail"
      ? run.steps.find(
          (step) =>
            step.pageKind === "home" &&
            step.directionKey === unit.directionKey &&
            step.status === "succeeded",
        )
      : undefined;
  const home = (proposal?.output as { page?: v.PageInput } | undefined)?.page?.presentation;
  const creative = page.presentation?.creative ?? home?.creative ?? site.designDirection?.creative;
  const artDirectionNote = creative?.imageMood;
  const lightingMood = creative?.lightingMood ?? site.designDirection?.creative?.lightingMood;
  const heroLayout = page.presentation?.heroLayout ?? home?.heroLayout ?? site.designDirection?.heroLayout;
  const references = await referencePhotos(run.inputSnapshot);
  const anchors = new Map<string, string>();
  const assets: Record<string, string> = { ...(unit.generatedImages ?? {}) };
  const events: string[] = [...(unit.imageEvents ?? [])];
  let stop = false;
  const persistAssets = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await mongoose.connection.transaction(async (session) => {
          await fenceRun(task, session);
          const fresh = await ownRun(String(run._id), session);
          if (fresh.cancelRequested) throw new AppError(409, "AGENT_CANCELLED");
          await AgentRun.updateOne(
            { _id: fresh._id },
            {
              $set: {
                ["steps." + index + ".generatedImages"]: { ...assets },
                ["steps." + index + ".imageEvents"]: events.slice(-20),
              },
            },
            { session },
          );
        });
        return;
      } catch (err) {
        const isTransientConflict =
          err &&
          typeof err === "object" &&
          (((err as { code?: number }).code === 112) ||
            (Array.isArray((err as { errorLabels?: string[] }).errorLabels) &&
              (err as { errorLabels: string[] }).errorLabels.includes(
                "TransientTransactionError",
              )));
        if (!isTransientConflict || attempt === 3) throw err;
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
      }
    }
  };
  // 1. Resolve already-persisted or originKey-reusable assets first without calling provider.
  const pendingSlots: Array<{
    slot: ImageSlot;
    originKey: string;
    visualAnchor?: string;
    referenceId?: string;
  }> = [];
  let reusedAny = false;
  for (const slot of slots) {
    if (assets[slot.key]) {
      if (await Asset.exists({ _id: assets[slot.key], status: "ready" }))
        continue;
      delete assets[slot.key];
    }
    const product = productForSlot(run.inputSnapshot, unit, page, slot);
    if (product && !anchors.has(product.id))
      anchors.set(product.id, buildVisualAnchor(product, run.inputSnapshot.facts));
    const visualAnchor = product && anchors.get(product.id);
    const referenceId = product && references.get(product.id);
    const originKey =
      (referenceId ? "restage:auto:" : "auto-image:") +
      sha(
        JSON.stringify({
          site: site.id,
          node: unit.node.key,
          slot: slot.key,
          palette: palette ?? null,
          skillId: activeSkillId ?? null,
          artDirectionNote: artDirectionNote ?? null,
          lightingMood,
          heroLayout,
          visualAnchor,
          referenceId,
          subject: slot.subject,
        }),
      ).slice(0, 48);
    const reused = await Asset.findOne({
      originKey,
      status: "ready",
      generatedConcept: referenceId ? { $ne: true } : true,
    })
      .select("_id")
      .lean();
    if (reused) {
      assets[slot.key] = String(reused._id);
      reusedAny = true;
    } else {
      pendingSlots.push({ slot, originKey, visualAnchor, referenceId });
    }
  }
  if (reusedAny) await persistAssets();

  // 2. S37 §4.7-2: generate missing slots in bounded parallel batches, persisting
  // after each completed batch so resumed units reuse already-paid images.
  const concurrency = autoImageConcurrency();
  for (let offset = 0; offset < pendingSlots.length && !stop; offset += concurrency) {
    const batch = pendingSlots.slice(offset, offset + concurrency);
    let batchChanged = false;
    await runBounded(
      batch,
      concurrency,
      async ({ slot, originKey, visualAnchor, referenceId }) => {
        if (stop) return;
        try {
          const generated = await generate(
            {
              subject: slot.subject,
              composition: slot.composition,
              lightingMood,
              heroLayout,
              visualAnchor,
              ...(palette ? { palette } : {}),
              ...(activeSkillId ? { skillId: activeSkillId } : {}),
              ...(artDirectionNote ? { artDirectionNote } : {}),
            },
            "auto:" + String(run._id) + ":" + originKey.split(":").at(-1)!.slice(0, 32),
            {
              originKey,
              ...(referenceId && site.autoRestyle ? {
                reference: { assetId: referenceId, actorId: String(run.actorId), consent: site.autoRestyle },
              } : {}),
            },
          );
          assets[slot.key] = generated.id;
          batchChanged = true;
        } catch (error) {
          const code = error instanceof AppError ? error.code : "IMAGE_FAILED";
          events.push(event(code));
          batchChanged = true;
          if (["IMAGE_PROVIDER_MISSING", "QUOTA_EXCEEDED"].includes(code))
            stop = true;
        }
      },
      () => stop,
    );
    if (batchChanged) await persistAssets();
  }
  const filled = applyImageSlots(page, slots, assets);
  // Never let illustrations make validation worse.
  if (
    issueCount(run, unit, filled, true) > issueCount(run, unit, page, true) ||
    issueCount(run, unit, filled, false) > baseNonImageIssues
  ) {
    events.push(event("IMAGE_FILL_REVERTED"));
    return result;
  }
  return { ...result, output: { ...raw, page: filled } };
}

/**
 * S67-B + S68-B: Pre-generation visual fill for `renderMode: "bespoke"` pages when
 * `site.autoImages` is explicitly opted-in:
 * 1) On `home` (`design`/`content`), if no existing product/generated photo is a
 *    wide 16:9 environmental/architectural shot (`aspectRatio >= 1.45`), generates
 *    ONE wide atmospheric campaign hero photo harmonized to the direction's polarity
 *    with generous left-side negative space for monumental typography.
 * 2) On non-home product/subpages lacking real photos, generates a cohesive still-life
 *    or documentary detail shot aligned to `bespokeDesignSystem.lightingMood`.
 * Reuses deterministic `originKey` assets so retries never double-bill.
 */
export async function ensureBespokeAutoImages(
  run: AgentRunDoc,
  index: number,
  task: AgentTaskDoc,
  generate: typeof generateImage = generateImage,
): Promise<Record<string, string>> {
  const unit = run.steps[index];
  const site = run.inputSnapshot.site;
  const existing = { ...(unit?.generatedImages ?? {}) };
  if (
    site.renderMode !== "bespoke" ||
    !site.autoImages ||
    site.demoOnly ||
    !unit?.node ||
    !["design", "content"].includes(run.step)
  ) {
    return existing;
  }

  const nodeType = (unit.node.type ?? "page").toLowerCase();
  // FAQ and Contact desks are typographic/form workspaces without hero photos
  if (nodeType === "faq" || nodeType === "contact") return existing;

  const nodeProduct = unit.node.productId
    ? run.inputSnapshot.products.find((p) => p.id === unit.node?.productId)
    : undefined;
  const isHome = nodeType === "home" || unit.pageKind === "home";

  // S69-B: Only skip bespoke environmental hero generation if a true ultra-wide (>= 1.68, 16:9)
  // clean (non-raw) hero scene already exists, or if this direction's hero slot was already generated.
  // Ordinary 3:2 / 4:3 / 1:1 product photos must NEVER suppress the flagship architectural hero shot.
  const heroSlotKey = `bespoke-hero-${unit.directionKey ?? "primary"}`;
  const candidateAssetIds = [
    ...new Set([
      ...run.inputSnapshot.products.flatMap((p) => p.assetIds ?? []),
      ...Object.values(existing),
    ]),
  ];
  let hasTrueUltraWideHero = Boolean(existing[heroSlotKey]);
  if (isHome && !hasTrueUltraWideHero && candidateAssetIds.length > 0) {
    try {
      const dims = await Asset.find({
        _id: { $in: candidateAssetIds },
        status: "ready",
        kind: "image",
      })
        .select("width height purifyStatus")
        .lean<
          Array<{
            width?: number | null;
            height?: number | null;
            purifyStatus?: string | null;
          }>
        >();
      hasTrueUltraWideHero = dims.some(
        (d) =>
          d.purifyStatus !== "raw" &&
          typeof d.width === "number" &&
          typeof d.height === "number" &&
          d.width >= 1280 &&
          d.height > 0 &&
          d.width / d.height >= 1.68,
      );
    } catch {
      hasTrueUltraWideHero = false;
    }
  }

  const hasRealAssets = nodeProduct
    ? (nodeProduct.assetIds?.length ?? 0) > 0
    : run.inputSnapshot.products.some((p) => (p.assetIds?.length ?? 0) > 0);

  const needsWideHero = isHome && !hasTrueUltraWideHero;
  const needsStandardFill = !isHome && !hasRealAssets && Object.keys(existing).length === 0;
  const needsFallbackHome = isHome && !hasRealAssets && Object.keys(existing).length === 0 && !needsWideHero;

  if (!needsWideHero && !needsStandardFill && !needsFallbackHome) return existing;
  if (!(await imageProviderAvailable())) return existing;

  const pair = selectHomeMovementsForSite({
    id: site.id,
    name: site.name,
    businessBrief: site.businessBrief,
    targetMarkets: site.targetMarkets,
  });
  const chosenMovement =
    unit.directionKey === "alternate" ? pair.alternate : pair.primary;

  const slotKey = needsWideHero
    ? heroSlotKey
    : nodeProduct
      ? `bespoke-product-${nodeProduct.id}`
      : `bespoke-${unit.key}`;

  // On design home, harmonize each direction's hero lighting to its own movement polarity,
  // avoiding "clinical-bright" (optical lab) for non-medical/non-instrument sites.
  const isClinicalDomain =
    /(medical|clinical|dental|diagnostic|pharma|optical|lab|analyzer|cleanroom|biotech)/i.test(
      `${site.name ?? ""} ${site.businessBrief ?? ""}`,
    );
  const resolvedMovementMood =
    chosenMovement.defaultLightingMood === "clinical-bright" && !isClinicalDomain
      ? "nordic-daylight"
      : chosenMovement.defaultLightingMood;
  const lightingMood =
    isHome && run.step === "design"
      ? resolvedMovementMood
      : (site.bespokeDesignSystem?.lightingMood ?? resolvedMovementMood);
  const composition = isHome
    ? "campaign"
    : nodeType === "product"
      ? "still-life"
      : "detail";
  const leadProduct = run.inputSnapshot.products[0];
  const leadFocus = leadProduct
    ? `${leadProduct.name}${leadProduct.category ? ` (${leadProduct.category})` : ""}${leadProduct.material ? ` in ${leadProduct.material}` : ""}`
    : site.businessBrief || "the flagship commercial product";
  const subject = needsWideHero
    ? `Quiet museum-grade architectural interior photograph for ${site.name} featuring ONE restrained sculptural hero subject — ${leadFocus} — positioned cleanly in the right 45% of a real minimalist European architectural space (raw concrete, honed stone, brushed steel, or natural plaster) with subtle natural skylight, matte authentic surface grain, and deep optical stillness. Keep the entire left 48% as calm, completely unobstructed architectural negative space (smooth shadow or pale plaster wall) for refined typography. Strictly NO people, NO models, NO product pileup of multiple items, NO neon LED light strips, NO colored sci-fi glow, NO glossy 3D CGI render look.`
    : nodeProduct
      ? `${nodeProduct.name}${nodeProduct.category ? ` (${nodeProduct.category})` : ""}${nodeProduct.material ? `, ${nodeProduct.material}` : ""}`
      : `${site.name} — ${unit.node.title || site.businessBrief || "B2B manufacturing showcase"}`;

  const hash = sha(
    JSON.stringify({
      v: needsWideHero ? "s70-editorial-hero-v1" : "s67b-bespoke-v1",
      siteId: site.id,
      slotKey,
      subject,
      composition,
      lightingMood,
    }),
  );
  const originKey = `bespoke-auto:${site.id}:${hash.slice(0, 24)}`;

  const reused = await Asset.findOne({
    originKey,
    status: "ready",
    generatedConcept: true,
  })
    .select("_id")
    .lean<{ _id: unknown } | null>();

  let assetId = reused ? String(reused._id) : "";
  if (!assetId) {
    try {
      const generated = await generate(
        {
          subject: subject.slice(0, 580),
          composition,
          lightingMood,
          ...(needsWideHero ? { heroLayout: "split" as const } : {}),
        },
        `auto:${String(run._id)}:${hash.slice(0, 24)}`,
        { originKey },
      );
      assetId = generated.id;
    } catch {
      return existing;
    }
  }

  existing[slotKey] = assetId;
  await mongoose.connection.transaction(async (session) => {
    await fenceRun(task, session);
    const fresh = await ownRun(String(run._id), session);
    if (fresh.cancelRequested) throw new AppError(409, "AGENT_CANCELLED");
    await AgentRun.updateOne(
      { _id: fresh._id },
      { $set: { [`steps.${index}.generatedImages`]: existing } },
      { session },
    );
  });
  return existing;
}

/**
 * S68-B: Generates and server-side vectorizes ONE crisp monochrome brand emblem
 * (`currentColor` adaptive evenodd SVG path) per bespoke site on `design` home
 * when no uploaded logo exists and `site.autoImages` is opted-in. Shared across
 * primary & alternate directions via deterministic `originKey` so billing runs
 * at most once per site; returns null cleanly if unavailable so the site renders
 * a pure sculpted typographic wordmark instead of any low-craft fallback icon.
 */
export async function ensureBespokeVectorEmblem(
  run: AgentRunDoc,
  index: number,
  task: AgentTaskDoc,
  generate: typeof generateImage = generateImage,
): Promise<VectorEmblemSpec | null> {
  const unit = run.steps[index];
  const site = run.inputSnapshot.site;
  if (
    site.renderMode !== "bespoke" ||
    !site.autoImages ||
    site.demoOnly ||
    site.logoId ||
    run.step !== "design" ||
    (unit?.pageKind && unit.pageKind !== "home")
  ) {
    return unit?.vectorEmblem ?? null;
  }

  if (unit?.vectorEmblem?.pathD) return unit.vectorEmblem;

  // Reuse emblem already traced by a sibling design-home unit in this same run
  const siblingEmblem = run.steps.find((s) => s.vectorEmblem?.pathD)?.vectorEmblem;
  if (siblingEmblem?.pathD) {
    await mongoose.connection.transaction(async (session) => {
      await fenceRun(task, session);
      const fresh = await ownRun(String(run._id), session);
      if (fresh.cancelRequested) throw new AppError(409, "AGENT_CANCELLED");
      await AgentRun.updateOne(
        { _id: fresh._id },
        { $set: { [`steps.${index}.vectorEmblem`]: siblingEmblem } },
        { session },
      );
    });
    return siblingEmblem;
  }

  if (!(await imageProviderAvailable())) return null;

  const concept = clip(
    `Minimalist geometric industrial brand emblem symbol ONLY for ${site.name} (${site.businessBrief || run.inputSnapshot.products.map((p) => p.category || p.name).slice(0, 2).join(", ") || "international B2B brand"})`,
    220,
  );
  const hash = sha(
    JSON.stringify({ v: "s68b-emblem-v1", siteId: site.id, name: site.name }),
  );
  const originKey = `bespoke-emblem:${site.id}:${hash.slice(0, 24)}`;

  let emblemAssetId = "";
  const reused = await Asset.findOne({ originKey, status: "ready" })
    .select("_id")
    .lean<{ _id: unknown } | null>();
  if (reused) {
    emblemAssetId = String(reused._id);
  } else {
    try {
      const generated = await generate(
        {
          subject: `${concept}. Pure flat solid black #000000 architectural mark centered on solid pure white #FFFFFF background, bold crisp negative space, inspired by Braun and Swiss industrial marks, legible at 16px, symbol ONLY, ZERO text.`,
          composition: "logo",
        },
        `auto-emblem:${String(run._id)}:${hash.slice(0, 24)}`,
        { originKey },
      );
      emblemAssetId = generated.id;
    } catch {
      return null;
    }
  }

  try {
    const { body } = await readAsset(emblemAssetId);
    const traced = await vectorizeMonochromeLogo(body);
    if (!traced) return null;
    const vectorEmblem: VectorEmblemSpec = {
      viewBox: traced.viewBox,
      pathD: traced.pathD,
      concept: concept.slice(0, 150),
    };
    await mongoose.connection.transaction(async (session) => {
      await fenceRun(task, session);
      const fresh = await ownRun(String(run._id), session);
      if (fresh.cancelRequested) throw new AppError(409, "AGENT_CANCELLED");
      await AgentRun.updateOne(
        { _id: fresh._id },
        { $set: { [`steps.${index}.vectorEmblem`]: vectorEmblem } },
        { session },
      );
    });
    return vectorEmblem;
  } catch {
    return null;
  }
}
