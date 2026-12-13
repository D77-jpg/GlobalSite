import mongoose from "mongoose";
import {
  AgentRun,
  AuditLog,
  FactSheet,
  Membership,
  Organization,
  PublishingSettings,
  Site,
  SiteDeployment,
  SitePage,
  SitePipeline,
  SiteVersion,
  Task,
} from "../models";
import { runIdentity, runWithTenant } from "../models/tenant-context";
import { AppError, ensure } from "../errors";
import * as pv from "../validators/site-pipeline.validator";
import { sha } from "./catalog.service";
import { authorizeActor } from "./catalog-authority";
import { fenceTask } from "./product-import.service";
import { assertSiteEditable } from "./publication-lock.service";
import {
  confirmPlan,
  ownSite,
  pageView,
  reviewPage,
} from "./sites.service";
import { selectDesign } from "./site-design.service";
import {
  acceptQualityReview,
  cancelAgent,
  queueAgent,
  retryAgent,
} from "./site-agents.service";
import {
  preflight,
  queueBuild,
  queueDeployment,
} from "./publishing.service";
import { limits } from "./usage.service";
import {
  enqueuePipelineAdvance,
  SITE_PIPELINE_ADVANCE_KIND,
} from "./site-pipeline-outbox";

export type PipelineStatus =
  | "researching"
  | "waiting_plan_confirm"
  | "designing"
  | "waiting_design_choice"
  | "pilot_reviewing"
  | "waiting_pilot_approval"
  | "generating_content"
  | "reviewing_site"
  | "ready_to_launch"
  | "building"
  | "deploying"
  | "completed"
  | "paused"
  | "cancelled"
  | "failed";

export type PipelinePhase = "prepare" | "plan" | "sample" | "launch";

export interface ConsentScope {
  consentedAt: string;
  consentedBy: string;
  maxPages: number;
  language: string;
  productIdsHash: string;
  autoImages: boolean;
  autoRestyle?: boolean;
  demoMode: boolean;
  siteRevision: number;
  covers: Array<
    "research" | "design" | "pilot_review" | "content" | "full_review"
  >;
}

export interface LaunchConsent {
  consentedAt: string;
  consentedBy: string;
  target: "preview_export" | "cloudflare";
}

export interface PipelineRuns {
  researchRunId: string | null;
  designRunId: string | null;
  pilotReviewRunId: string | null;
  contentRunId: string | null;
  fullReviewRunId: string | null;
  versionId: string | null;
  deploymentId: string | null;
}

export interface SitePipelineRecord {
  _id: mongoose.Types.ObjectId;
  organizationId: mongoose.Types.ObjectId;
  siteId: mongoose.Types.ObjectId;
  actorId: mongoose.Types.ObjectId;
  active: boolean;
  requestKey?: string;
  requestHash?: string;
  status: PipelineStatus;
  phase: PipelinePhase;
  instructions?: string;
  consentScope: ConsentScope;
  launchConsent: LaunchConsent | null;
  runs: PipelineRuns;
  selectedDirectionKey: "primary" | "alternate" | null;
  launchOutcome: "preview_export" | "deployed" | null;
  pauseCode: string | null;
  pauseStage: PipelineStatus | null;
  requiresReconsent: boolean;
  reconsentReason: string | null;
  requiredRole: "admin" | "editor" | null;
  advanceGeneration: number;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  cancelledAt: Date | null;
  save(options?: { session?: mongoose.ClientSession }): Promise<unknown>;
}

interface SiteDocLike {
  _id: mongoose.Types.ObjectId;
  name: string;
  status: string;
  language: string;
  revision: number;
  planRevision?: number;
  productIds: Array<mongoose.Types.ObjectId | string>;
  businessBrief?: string;
  demoMode?: boolean;
  demoOnly?: boolean;
  autoImages?: boolean;
  autoRestyle?: boolean;
  plan?: {
    strategy?: { buyingJourney?: string } | null;
    nodes?: Array<{ key: string; type: string; path: string }>;
  } | null;
  designDirection?: {
    runId?: string;
    key?: string;
    detailNodeKey?: string;
  } | null;
}

interface PipelineTaskDoc {
  _id: unknown;
  owner?: string;
  fencingToken?: number;
  attempts: number;
  payload: { pipelineId?: string; siteId?: string };
}

const DEFAULT_COVERS: ConsentScope["covers"] = [
  "research",
  "design",
  "pilot_review",
  "content",
  "full_review",
];

const RUNNING_STATUSES: PipelineStatus[] = [
  "researching",
  "designing",
  "pilot_reviewing",
  "generating_content",
  "reviewing_site",
  "building",
  "deploying",
];

const TERMINAL_STATUSES: PipelineStatus[] = [
  "completed",
  "cancelled",
  "failed",
];

function phaseForStatus(status: PipelineStatus): PipelinePhase {
  if (status === "researching") return "prepare";
  if (status === "waiting_plan_confirm") return "plan";
  if (
    [
      "designing",
      "waiting_design_choice",
      "pilot_reviewing",
      "waiting_pilot_approval",
    ].includes(status)
  )
    return "sample";
  return "launch";
}

function productIdsHash(
  productIds: Array<mongoose.Types.ObjectId | string> | undefined,
): string {
  return sha(JSON.stringify((productIds ?? []).map(String).sort()));
}

function normalizeRuns(raw?: Partial<PipelineRuns> | null): PipelineRuns {
  const idOrNull = (val: unknown) => (val ? String(val) : null);
  return {
    researchRunId: idOrNull(raw?.researchRunId),
    designRunId: idOrNull(raw?.designRunId),
    pilotReviewRunId: idOrNull(raw?.pilotReviewRunId),
    contentRunId: idOrNull(raw?.contentRunId),
    fullReviewRunId: idOrNull(raw?.fullReviewRunId),
    versionId: idOrNull(raw?.versionId),
    deploymentId: idOrNull(raw?.deploymentId),
  };
}

export function pipelineDto(doc: SitePipelineRecord) {
  return {
    id: String(doc._id),
    siteId: String(doc.siteId),
    actorId: String(doc.actorId),
    active: Boolean(doc.active),
    status: doc.status,
    phase: doc.phase,
    instructions: doc.instructions ?? "",
    consentScope: doc.consentScope,
    launchConsent: doc.launchConsent ?? null,
    runs: normalizeRuns(doc.runs),
    selectedDirectionKey: doc.selectedDirectionKey ?? null,
    launchOutcome: doc.launchOutcome ?? null,
    pauseCode: doc.pauseCode ?? null,
    pauseStage: doc.pauseStage ?? null,
    requiresReconsent: Boolean(doc.requiresReconsent),
    reconsentReason: doc.reconsentReason ?? null,
    requiredRole: doc.requiredRole ?? null,
    advanceGeneration: doc.advanceGeneration ?? 0,
    errorCode: doc.errorCode ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    completedAt: doc.completedAt ? doc.completedAt.toISOString() : null,
    cancelledAt: doc.cancelledAt ? doc.cancelledAt.toISOString() : null,
  };
}

function buildConsentScope(
  site: SiteDocLike,
  actorId: string,
  maxPages: number,
): ConsentScope {
  return {
    consentedAt: new Date().toISOString(),
    consentedBy: actorId,
    maxPages,
    language: site.language,
    productIdsHash: productIdsHash(site.productIds),
    autoImages: Boolean(site.autoImages),
    ...(site.autoImages && site.autoRestyle ? { autoRestyle: true } : {}),
    demoMode: Boolean(site.demoMode),
    siteRevision: site.revision,
    covers: [...DEFAULT_COVERS],
  };
}

type DriftReason =
  | "PAGE_LIMIT_EXCEEDED"
  | "AUTO_IMAGES_ENABLED"
  | "SOURCE_CHANGED"
  | null;

function detectConsentDrift(
  site: SiteDocLike,
  scope: ConsentScope,
): DriftReason {
  if (site.language !== scope.language) return "SOURCE_CHANGED";
  if (productIdsHash(site.productIds) !== scope.productIdsHash)
    return "SOURCE_CHANGED";
  if (site.autoImages && (!scope.autoImages || (site.autoRestyle && !scope.autoRestyle)))
    return "AUTO_IMAGES_ENABLED";
  const nodeCount = site.plan?.nodes?.length ?? 0;
  if (nodeCount > scope.maxPages) return "PAGE_LIMIT_EXCEEDED";
  return null;
}

async function isCloudflareReady(
  siteId: string,
  session?: mongoose.ClientSession,
): Promise<{ configured: boolean; ready: boolean; domainMissingHttps: boolean }> {
  const cfg = await PublishingSettings.findOne({ siteId })
    .select("+secret")
    .session(session ?? null);
  const configured = Boolean(cfg?.secret && cfg.accountId && cfg.projectName);
  if (!configured) {
    return { configured: false, ready: false, domainMissingHttps: false };
  }
  const hasCanonical = Boolean(cfg?.canonicalBaseUrl);
  if (!cfg?.domain) {
    return { configured: true, ready: hasCanonical, domainMissingHttps: false };
  }
  const httpsValid =
    cfg.httpsStatus === "valid" &&
    Boolean(cfg.checkedAt) &&
    Date.now() - cfg.checkedAt.getTime() < 86400000;
  return {
    configured: true,
    ready: hasCanonical && httpsValid,
    domainMissingHttps: !httpsValid,
  };
}

async function evaluateStartReadiness(
  site: SiteDocLike,
  session?: mongoose.ClientSession,
): Promise<{ canStart: boolean; blockers: string[] }> {
  const blockers: string[] = [];
  if (site.status === "archived") blockers.push("SITE_ARCHIVED");
  if (site.demoOnly) blockers.push("DEMO_ONLY");
  const hasProducts = (site.productIds?.length ?? 0) > 0;
  if (!hasProducts) {
    const hasBrief = Boolean(site.businessBrief?.trim());
    if (!hasBrief) {
      blockers.push("BRIEF_OR_PRODUCTS_REQUIRED");
    } else if (!site.demoMode) {
      const confirmedOrgFacts = await FactSheet.countDocuments({
        subjectType: "organization",
        status: "confirmed",
      }).session(session ?? null);
      if (confirmedOrgFacts < 1) {
        blockers.push("CONFIRMED_COMPANY_FACT_REQUIRED");
      }
    }
  }
  return { canStart: blockers.length === 0, blockers };
}

async function ownPipeline(
  siteId: string,
  pipelineId: string,
  session?: mongoose.ClientSession,
): Promise<SitePipelineRecord> {
  await ownSite(siteId, session);
  const doc = (await SitePipeline.findOne({
    _id: pipelineId,
    siteId,
  }).session(session ?? null)) as SitePipelineRecord | null;
  ensure(doc, 404, "NOT_FOUND");
  return doc;
}

async function requireAdminActor(
  actorId: string,
  session?: mongoose.ClientSession,
): Promise<void> {
  await authorizeActor(actorId, session);
  const isAdmin = await Membership.exists({
    userId: actorId,
    status: "active",
    role: "admin",
  }).session(session ?? null);
  ensure(isAdmin, 403, "FORBIDDEN");
}

function childKey(
  pipelineId: string,
  stage: string,
  generation: number,
): string {
  return `pipe-${pipelineId}-${stage}-g${generation}`;
}

export async function listPipelines(siteId: string) {
  const site = (await ownSite(siteId)) as unknown as SiteDocLike;
  const rows = (await SitePipeline.find({ siteId })
    .sort({ _id: -1 })
    .limit(20)) as unknown as SitePipelineRecord[];
  const active = rows.find((r) => r.active) ?? null;
  const startCheck = await evaluateStartReadiness(site);
  const cf = await isCloudflareReady(siteId);
  const planCount = site.plan?.nodes?.length ?? 0;
  const estimatedPages =
    planCount > 0
      ? planCount
      : Math.min(12, Math.max(4, (site.productIds?.length ?? 0) + 4));
  const maxPages = active?.consentScope.maxPages ?? Math.max(12, estimatedPages);
  // Customer-facing relative quota band only (no model names, providers or raw tokens).
  const cap = await limits();
  const baseLimit = Math.max(1, Number(cap.ai_tokens ?? 1000000));
  const estLow = Math.max(
    1,
    Math.min(100, Math.round(((estimatedPages * 9000) / baseLimit) * 100)),
  );
  const estHigh = Math.max(
    estLow + 1,
    Math.min(100, Math.round(((estimatedPages * 18000) / baseLimit) * 100)),
  );
  return {
    active: active ? pipelineDto(active) : null,
    items: rows.map(pipelineDto),
    estimate: {
      estimatedPages,
      maxPages,
      quotaPercentMin: estLow,
      quotaPercentMax: Math.min(100, estHigh),
      cloudflareReady: cf.ready,
      canStart: startCheck.canStart && !active,
      startBlockers: active
        ? ["PIPELINE_ALREADY_ACTIVE", ...startCheck.blockers]
        : startCheck.blockers,
    },
  };
}

export async function getPipeline(siteId: string, pipelineId: string) {
  return pipelineDto(await ownPipeline(siteId, pipelineId));
}

export async function startPipeline(
  siteId: string,
  input: unknown,
  idempotencyKey: string,
  actorId: string,
) {
  const data = pv.pipelineStartInput.parse(input);
  ensure(
    /^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey),
    400,
    "IDEMPOTENCY_REQUIRED",
  );
  const requestKey = siteId + ":" + idempotencyKey;
  const requestHash = sha(JSON.stringify(data));
  let result!: SitePipelineRecord;

  await mongoose.connection.transaction(async (session) => {
    const site = (await ownSite(siteId, session)) as unknown as SiteDocLike;
    await assertSiteEditable(siteId, session);
    await Site.updateOne(
      { _id: siteId },
      { $inc: { lockVersion: 1 } },
      { session },
    );

    const existingByKey = (await SitePipeline.findOne({ requestKey }).session(
      session,
    )) as unknown as SitePipelineRecord | null;
    if (existingByKey) {
      ensure(existingByKey.requestHash === requestHash, 409, "CONFLICT");
      result = existingByKey;
      return;
    }

    const active = (await SitePipeline.findOne({
      siteId,
      active: true,
    }).session(session)) as unknown as SitePipelineRecord | null;
    if (active) {
      ensure(active.requestHash === requestHash, 409, "PIPELINE_BUSY");
      result = active;
      return;
    }

    const readiness = await evaluateStartReadiness(site, session);
    ensure(
      readiness.canStart,
      409,
      readiness.blockers[0] ?? "PIPELINE_INPUT_REQUIRED",
    );

    const maxPages = data.maxPages ?? Math.max(12, site.plan?.nodes?.length ?? 0);
    const scope = buildConsentScope(site, actorId, Math.min(30, maxPages));
    const [created] = (await SitePipeline.create(
      [
        {
          siteId,
          actorId,
          active: true,
          requestKey,
          requestHash,
          status: "researching",
          phase: "prepare",
          instructions: data.instructions ?? "",
          consentScope: scope,
          launchConsent: null,
          runs: normalizeRuns(null),
          selectedDirectionKey: null,
          launchOutcome: null,
          pauseCode: null,
          pauseStage: null,
          requiresReconsent: false,
          reconsentReason: null,
          requiredRole: null,
          advanceGeneration: 1,
          errorCode: null,
        },
      ],
      { session },
    )) as unknown as SitePipelineRecord[];
    result = created;

    await enqueuePipelineAdvance(
      siteId,
      "start:g1",
      session,
      String(result._id),
    );
    await AuditLog.create(
      [
        {
          action: "site.pipeline.started",
          actorId,
          targetId: String(result._id),
        },
      ],
      { session },
    );
  });

  return pipelineDto(result);
}

export async function confirmPlanPipeline(
  siteId: string,
  pipelineId: string,
  input: unknown,
  actorId: string,
) {
  const data = pv.pipelineConfirmPlanInput.parse(input);
  await requireAdminActor(actorId);
  const current = await ownPipeline(siteId, pipelineId);
  ensure(
    current.active && current.status === "waiting_plan_confirm",
    409,
    "PIPELINE_STAGE_INVALID",
  );
  const site = (await ownSite(siteId)) as unknown as SiteDocLike;
  const drift = detectConsentDrift(site, current.consentScope);
  if (drift) {
    ensure(data.consent === true, 409, "RECONSENT_REQUIRED");
  }

  // Delegate to existing S4 confirmPlan to preserve every revision & hash gate.
  await confirmPlan(siteId, data.revision, actorId);

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const freshSite = (await ownSite(siteId, session)) as unknown as SiteDocLike;
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(
      p.active && p.status === "waiting_plan_confirm",
      409,
      "PIPELINE_STAGE_INVALID",
    );
    const nextMaxPages = Math.min(
      30,
      Math.max(p.consentScope.maxPages, freshSite.plan?.nodes?.length ?? 2),
    );
    if (drift || data.consent === true) {
      p.consentScope = buildConsentScope(freshSite, actorId, nextMaxPages);
    } else {
      p.consentScope = {
        ...p.consentScope,
        siteRevision: freshSite.revision,
      };
    }
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.status = "designing";
    p.phase = "sample";
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiresReconsent = false;
    p.reconsentReason = null;
    p.requiredRole = null;
    p.errorCode = null;
    p.advanceGeneration += 1;
    p.runs = { ...normalizeRuns(p.runs), designRunId: null };
    await p.save({ session });
    await enqueuePipelineAdvance(
      siteId,
      "plan-confirmed:g" + p.advanceGeneration,
      session,
      String(p._id),
    );
    await AuditLog.create(
      [
        {
          action: "site.pipeline.plan_confirmed",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

export async function chooseDesignPipeline(
  siteId: string,
  pipelineId: string,
  input: unknown,
  actorId: string,
) {
  const data = pv.pipelineChooseDesignInput.parse(input);
  const current = await ownPipeline(siteId, pipelineId);
  ensure(
    current.active &&
      ["waiting_design_choice", "waiting_pilot_approval"].includes(
        current.status,
      ),
    409,
    "PIPELINE_STAGE_INVALID",
  );
  const designRunId = current.runs?.designRunId;
  ensure(designRunId, 409, "DESIGN_REQUIRED");

  // Delegate to existing S23 selectDesign to write home + representative detail atomically.
  await selectDesign(
    siteId,
    { revision: data.revision, runId: designRunId, key: data.key },
    actorId,
  );

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(
      p.active &&
        ["waiting_design_choice", "waiting_pilot_approval"].includes(p.status),
      409,
      "PIPELINE_STAGE_INVALID",
    );
    const freshSite = (await ownSite(siteId, session)) as unknown as SiteDocLike;
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.selectedDirectionKey = data.key;
    p.status = "pilot_reviewing";
    p.phase = "sample";
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiresReconsent = false;
    p.reconsentReason = null;
    p.requiredRole = null;
    p.errorCode = null;
    p.consentScope = {
      ...p.consentScope,
      siteRevision: freshSite.revision,
    };
    p.advanceGeneration += 1;
    p.runs = { ...normalizeRuns(p.runs), pilotReviewRunId: null };
    await p.save({ session });
    await enqueuePipelineAdvance(
      siteId,
      "design-chosen:g" + p.advanceGeneration,
      session,
      String(p._id),
    );
    await AuditLog.create(
      [
        {
          action: "site.pipeline.design_chosen",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

export async function retryPilotReviewPipeline(
  siteId: string,
  pipelineId: string,
  actorId: string,
) {
  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(
      p.active &&
        (p.status === "waiting_pilot_approval" ||
          (p.status === "paused" && p.pauseStage === "pilot_reviewing")),
      409,
      "PIPELINE_STAGE_INVALID",
    );
    await assertSiteEditable(siteId, session);
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.status = "pilot_reviewing";
    p.phase = "sample";
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiredRole = null;
    p.errorCode = null;
    p.advanceGeneration += 1;
    p.runs = { ...normalizeRuns(p.runs), pilotReviewRunId: null };
    await p.save({ session });
    await enqueuePipelineAdvance(
      siteId,
      "retry-pilot:g" + p.advanceGeneration,
      session,
      String(p._id),
    );
    updated = p;
  });
  return pipelineDto(updated);
}

export async function confirmPilotPipeline(
  siteId: string,
  pipelineId: string,
  input: unknown,
  actorId: string,
) {
  const data = pv.pipelineResumeInput.parse(input);
  await requireAdminActor(actorId);
  const current = await ownPipeline(siteId, pipelineId);
  ensure(
    current.active && current.status === "waiting_pilot_approval",
    409,
    "PIPELINE_STAGE_INVALID",
  );
  const site = (await ownSite(siteId)) as unknown as SiteDocLike;
  const drift = detectConsentDrift(site, current.consentScope);
  if (drift) {
    ensure(data.consent === true, 409, "RECONSENT_REQUIRED");
  }
  const pilotReviewRunId = current.runs?.pilotReviewRunId;
  ensure(pilotReviewRunId, 409, "PILOT_REVIEW_REQUIRED");

  // Step 1: accept the pilot 2-page screenshot review (enforces zero error findings,
  // zero overflow/broken images, matching revisions & page validation).
  await acceptQualityReview(pilotReviewRunId, actorId);

  // Step 2: approve the pilot 2 pages through existing S4/S37 reviewPage gate
  // (blocks DEMO_FACTS_UNCONFIRMED, unconfirmed facts, etc.).
  const planNodes = site.plan?.nodes ?? [];
  const homeKey = planNodes.find((n) => n.type === "home")?.key;
  const detailKey = site.designDirection?.detailNodeKey;
  const pilotKeys = [homeKey, detailKey].filter(Boolean) as string[];
  ensure(pilotKeys.length >= 1, 409, "PILOT_REVIEW_REQUIRED");

  for (const key of pilotKeys) {
    const page = await SitePage.findOne({ siteId, nodeKey: key });
    ensure(page, 409, "PILOT_REVIEW_REQUIRED");
    const view = await pageView(page, site);
    if (view.status !== "approved") {
      await reviewPage(String(page._id), page.revision, true, actorId);
    }
  }

  const remainingNodes = planNodes.filter(
    (n) => n.type !== "home" && n.key !== detailKey,
  );

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(
      p.active && p.status === "waiting_pilot_approval",
      409,
      "PIPELINE_STAGE_INVALID",
    );
    const freshSite = (await ownSite(siteId, session)) as unknown as SiteDocLike;
    if (drift || data.consent === true) {
      p.consentScope = buildConsentScope(
        freshSite,
        actorId,
        Math.min(
          30,
          Math.max(p.consentScope.maxPages, freshSite.plan?.nodes?.length ?? 2),
        ),
      );
    }
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiresReconsent = false;
    p.reconsentReason = null;
    p.errorCode = null;
    p.advanceGeneration += 1;

    if (remainingNodes.length > 0) {
      p.status = "generating_content";
      p.phase = "launch";
      p.requiredRole = null;
      p.runs = {
        ...normalizeRuns(p.runs),
        contentRunId: null,
        fullReviewRunId: null,
      };
      await p.save({ session });
      await enqueuePipelineAdvance(
        siteId,
        "pilot-confirmed:g" + p.advanceGeneration,
        session,
        String(p._id),
      );
    } else {
      // 2-page site: all planned pages are already generated, reviewed and approved.
      p.status = "ready_to_launch";
      p.phase = "launch";
      p.requiredRole = "admin";
      p.runs = {
        ...normalizeRuns(p.runs),
        fullReviewRunId: pilotReviewRunId,
      };
      await p.save({ session });
    }
    await AuditLog.create(
      [
        {
          action: "site.pipeline.pilot_confirmed",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

export async function launchPipeline(
  siteId: string,
  pipelineId: string,
  input: unknown,
  actorId: string,
  actorRole: "admin" | "editor" | "viewer",
) {
  pv.pipelineLaunchInput.parse(input);
  ensure(actorRole !== "viewer", 403, "FORBIDDEN");
  const current = await ownPipeline(siteId, pipelineId);
  ensure(
    current.active &&
      (current.status === "ready_to_launch" ||
        (current.status === "paused" &&
          ["building", "deploying"].includes(current.pauseStage ?? ""))),
    409,
    "PIPELINE_STAGE_INVALID",
  );

  const cf = await isCloudflareReady(siteId);
  const target: "cloudflare" | "preview_export" = cf.configured
    ? "cloudflare"
    : "preview_export";

  if (target === "cloudflare") {
    ensure(actorRole === "admin", 403, "ADMIN_REQUIRED_FOR_DEPLOY");
    ensure(!cf.domainMissingHttps, 409, "DOMAIN_NOT_READY");
    ensure(cf.ready, 409, "CLOUDFLARE_CONFIG_INVALID");
  }

  // Verify all build gates upfront so users get immediate actionable errors.
  const check = await preflight(siteId);
  ensure(check.ready, 409, check.issues[0]?.code ?? "SITE_NOT_READY");

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(
      p.active &&
        (p.status === "ready_to_launch" ||
          (p.status === "paused" &&
            ["building", "deploying"].includes(p.pauseStage ?? ""))),
      409,
      "PIPELINE_STAGE_INVALID",
    );
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.launchConsent = {
      consentedAt: new Date().toISOString(),
      consentedBy: actorId,
      target,
    };
    p.status = "building";
    p.phase = "launch";
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiresReconsent = false;
    p.reconsentReason = null;
    p.requiredRole = null;
    p.errorCode = null;
    p.advanceGeneration += 1;
    p.runs = {
      ...normalizeRuns(p.runs),
      versionId: null,
      deploymentId: null,
    };
    await p.save({ session });
    await enqueuePipelineAdvance(
      siteId,
      "launch:g" + p.advanceGeneration,
      session,
      String(p._id),
    );
    await AuditLog.create(
      [
        {
          action: "site.pipeline.launch_confirmed",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

function childRunIdForStage(
  runs: PipelineRuns,
  stage: PipelineStatus | null,
): string | null {
  if (stage === "researching") return runs.researchRunId;
  if (stage === "designing") return runs.designRunId;
  if (stage === "pilot_reviewing") return runs.pilotReviewRunId;
  if (stage === "generating_content") return runs.contentRunId;
  if (stage === "reviewing_site") return runs.fullReviewRunId;
  return null;
}

export async function resumePipeline(
  siteId: string,
  pipelineId: string,
  input: unknown,
  actorId: string,
) {
  const data = pv.pipelineResumeInput.parse(input);
  const current = await ownPipeline(siteId, pipelineId);
  ensure(
    current.active && current.status === "paused",
    409,
    "PIPELINE_NOT_PAUSED",
  );
  const stage = current.pauseStage;
  ensure(stage && RUNNING_STATUSES.includes(stage), 409, "PIPELINE_NOT_PAUSED");

  const site = (await ownSite(siteId)) as unknown as SiteDocLike;
  const drift = detectConsentDrift(site, current.consentScope);
  const needsConsent = Boolean(current.requiresReconsent || drift);
  if (needsConsent) {
    ensure(data.consent === true, 409, "RECONSENT_REQUIRED");
  }

  // If an existing child AgentRun is paused/failed and source didn't drift, retry it
  // via S4/S35 retryAgent so completed units are preserved and unknown usage is absorbed.
  const childRunId = childRunIdForStage(normalizeRuns(current.runs), stage);
  let retriedExisting = false;
  if (childRunId && drift !== "SOURCE_CHANGED") {
    const child = await AgentRun.findById(childRunId);
    if (
      child &&
      ["paused", "failed"].includes(child.status) &&
      child.errorCode !== "SOURCE_CHANGED"
    ) {
      await retryAgent(childRunId, actorId);
      retriedExisting = true;
    }
  }

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    ensure(p.active && p.status === "paused", 409, "PIPELINE_NOT_PAUSED");
    const freshSite = (await ownSite(siteId, session)) as unknown as SiteDocLike;
    if (needsConsent || data.consent === true) {
      p.consentScope = buildConsentScope(
        freshSite,
        actorId,
        Math.min(
          30,
          Math.max(p.consentScope.maxPages, freshSite.plan?.nodes?.length ?? 2),
        ),
      );
    }
    p.actorId = new mongoose.Types.ObjectId(actorId);
    p.status = stage;
    p.phase = phaseForStatus(stage);
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiresReconsent = false;
    p.reconsentReason = null;
    p.requiredRole = null;
    p.errorCode = null;
    p.advanceGeneration += 1;

    if (!retriedExisting) {
      const nextRuns = normalizeRuns(p.runs);
      if (stage === "researching") nextRuns.researchRunId = null;
      else if (stage === "designing") nextRuns.designRunId = null;
      else if (stage === "pilot_reviewing") nextRuns.pilotReviewRunId = null;
      else if (stage === "generating_content") nextRuns.contentRunId = null;
      else if (stage === "reviewing_site") nextRuns.fullReviewRunId = null;
      else if (stage === "building") nextRuns.versionId = null;
      else if (stage === "deploying") nextRuns.deploymentId = null;
      p.runs = nextRuns;
    }

    await p.save({ session });
    if (!retriedExisting) {
      await enqueuePipelineAdvance(
        siteId,
        "resume:g" + p.advanceGeneration,
        session,
        String(p._id),
      );
    }
    await AuditLog.create(
      [
        {
          action: "site.pipeline.resumed",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

export async function cancelPipeline(
  siteId: string,
  pipelineId: string,
  actorId: string,
) {
  const current = await ownPipeline(siteId, pipelineId);
  if (TERMINAL_STATUSES.includes(current.status)) {
    return pipelineDto(current);
  }
  const runs = normalizeRuns(current.runs);
  const candidateRunIds = [
    runs.researchRunId,
    runs.designRunId,
    runs.pilotReviewRunId,
    runs.contentRunId,
    runs.fullReviewRunId,
  ].filter(Boolean) as string[];
  for (const runId of candidateRunIds) {
    const run = await AgentRun.findById(runId);
    if (run && !["succeeded", "failed", "cancelled"].includes(run.status)) {
      await cancelAgent(runId, actorId);
    }
  }

  let updated!: SitePipelineRecord;
  await mongoose.connection.transaction(async (session) => {
    const p = await ownPipeline(siteId, pipelineId, session);
    if (TERMINAL_STATUSES.includes(p.status)) {
      updated = p;
      return;
    }
    p.status = "cancelled";
    p.active = false;
    p.pauseCode = null;
    p.pauseStage = null;
    p.requiredRole = null;
    p.cancelledAt = new Date();
    await p.save({ session });
    await AuditLog.create(
      [
        {
          action: "site.pipeline.cancelled",
          actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
    updated = p;
  });

  return pipelineDto(updated);
}

async function pausePipeline(
  task: PipelineTaskDoc,
  pipelineId: string,
  stage: PipelineStatus,
  code: string,
  options: {
    requiresReconsent?: boolean;
    reconsentReason?: string | null;
    requiredRole?: "admin" | "editor" | null;
  } = {},
) {
  await mongoose.connection.transaction(async (session) => {
    await fenceTask(task, session);
    const p = (await SitePipeline.findById(pipelineId).session(
      session,
    )) as unknown as SitePipelineRecord | null;
    if (!p || !p.active || TERMINAL_STATUSES.includes(p.status)) return;
    p.status = "paused";
    p.pauseCode = code;
    p.pauseStage = stage;
    p.requiresReconsent = Boolean(options.requiresReconsent);
    p.reconsentReason = options.reconsentReason ?? null;
    p.requiredRole = options.requiredRole ?? null;
    p.errorCode = code;
    await p.save({ session });
    await AuditLog.create(
      [
        {
          action: "site.pipeline.paused",
          actorId: p.actorId,
          targetId: String(p._id),
        },
      ],
      { session },
    );
  });
}

function classifyPauseReconsent(code: string): {
  requiresReconsent: boolean;
  reconsentReason: string | null;
} {
  if (["QUOTA_EXCEEDED", "AI_USAGE_UNKNOWN"].includes(code)) {
    return {
      requiresReconsent: true,
      reconsentReason: "QUOTA_OR_UNKNOWN_PAUSE",
    };
  }
  if (code === "PAGE_LIMIT_EXCEEDED") {
    return { requiresReconsent: true, reconsentReason: "PAGE_LIMIT_EXCEEDED" };
  }
  if (code === "AUTO_IMAGES_ENABLED") {
    return { requiresReconsent: true, reconsentReason: "AUTO_IMAGES_ENABLED" };
  }
  if (["SOURCE_CHANGED", "RECONSENT_REQUIRED"].includes(code)) {
    return { requiresReconsent: true, reconsentReason: "SOURCE_CHANGED" };
  }
  return { requiresReconsent: false, reconsentReason: null };
}

function hasPilotQualityErrors(run: {
  steps?: Array<{
    output?: { findings?: Array<{ severity?: string }> } | null;
    capture?: {
      metrics?: Array<{ overflow?: boolean; brokenImages?: number }>;
    } | null;
  }>;
}): boolean {
  return (run.steps ?? []).some((u) => {
    const findings = u.output?.findings ?? [];
    const metrics = u.capture?.metrics ?? [];
    return (
      findings.some((f) => f.severity === "error") ||
      metrics.some((m) => m.overflow || (m.brokenImages ?? 0) > 0)
    );
  });
}

/**
 * Worker handler for `site.pipeline.advance` (fast lane).
 * Never calls `reserve()`/`settle()` directly — all billing belongs to child tasks.
 */
export async function processPipelineAdvance(
  task: PipelineTaskDoc,
): Promise<{ status: "done" | "pending" | "dead"; error?: string }> {
  const pipelineId = task.payload.pipelineId;
  if (!pipelineId) return { status: "dead", error: "INVALID_TASK" };

  const pipeline = (await SitePipeline.findById(
    pipelineId,
  )) as unknown as SitePipelineRecord | null;
  if (!pipeline || !pipeline.active || TERMINAL_STATUSES.includes(pipeline.status)) {
    return { status: "done" };
  }
  if (!RUNNING_STATUSES.includes(pipeline.status)) {
    return { status: "done" };
  }

  const stage = pipeline.status;
  const siteId = String(pipeline.siteId);
  const actorId = String(pipeline.actorId);

  try {
    // Re-check actor authority & site editability before every automated advance.
    await mongoose.connection.transaction(async (session) => {
      await fenceTask(task, session);
      await authorizeActor(actorId, session);
      if (stage !== "building" && stage !== "deploying") {
        await assertSiteEditable(siteId, session);
      }
    });

    const site = (await ownSite(siteId)) as unknown as SiteDocLike;
    ensure(site.status !== "archived", 409, "SITE_ARCHIVED");

    const runs = normalizeRuns(pipeline.runs);
    const guardDrift = async () => {
      const drift = detectConsentDrift(site, pipeline.consentScope);
      if (!drift) return false;
      await pausePipeline(task, pipelineId, stage, drift, {
        requiresReconsent: true,
        reconsentReason: drift,
        requiredRole: "editor",
      });
      return true;
    };

    if (stage === "researching") {
      if (!runs.researchRunId) {
        if (await guardDrift()) return { status: "done" };
        const queued = await queueAgent(
          siteId,
          {
            step: "research",
            consent: true,
            ...(pipeline.instructions
              ? { instructions: pipeline.instructions }
              : {}),
          },
          childKey(pipelineId, "research", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "researching" },
            { $set: { "runs.researchRunId": queued.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const run = await AgentRun.findById(runs.researchRunId);
      if (!run) {
        await pausePipeline(task, pipelineId, stage, "RUN_NOT_FOUND");
        return { status: "done" };
      }
      if (run.status === "succeeded") {
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "researching" },
            {
              $set: {
                status: "waiting_plan_confirm",
                phase: "plan",
                requiredRole: "admin",
                pauseCode: null,
                errorCode: null,
              },
            },
            { session },
          );
        });
        return { status: "done" };
      }
      if (["failed", "paused", "cancelled"].includes(run.status)) {
        const code = run.errorCode ?? "CHILD_FAILED";
        await pausePipeline(task, pipelineId, stage, code, {
          ...classifyPauseReconsent(code),
          requiredRole: "editor",
        });
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "designing") {
      if (!runs.designRunId) {
        if (await guardDrift()) return { status: "done" };
        const queued = await queueAgent(
          siteId,
          {
            step: "design",
            consent: true,
            ...(pipeline.instructions
              ? { instructions: pipeline.instructions }
              : {}),
          },
          childKey(pipelineId, "design", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "designing" },
            { $set: { "runs.designRunId": queued.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const run = await AgentRun.findById(runs.designRunId);
      if (!run) {
        await pausePipeline(task, pipelineId, stage, "RUN_NOT_FOUND");
        return { status: "done" };
      }
      if (run.status === "succeeded") {
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "designing" },
            {
              $set: {
                status: "waiting_design_choice",
                phase: "sample",
                requiredRole: "editor",
                pauseCode: null,
                errorCode: null,
              },
            },
            { session },
          );
        });
        return { status: "done" };
      }
      if (["failed", "paused", "cancelled"].includes(run.status)) {
        const code = run.errorCode ?? "CHILD_FAILED";
        await pausePipeline(task, pipelineId, stage, code, {
          ...classifyPauseReconsent(code),
          requiredRole: "editor",
        });
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "pilot_reviewing") {
      if (!runs.pilotReviewRunId) {
        if (await guardDrift()) return { status: "done" };
        const planNodes = site.plan?.nodes ?? [];
        const pilotKeys = [
          planNodes.find((n) => n.type === "home")?.key,
          site.designDirection?.detailNodeKey,
        ].filter(Boolean) as string[];
        ensure(pilotKeys.length >= 1, 409, "PLAN_INVALID");
        const queued = await queueAgent(
          siteId,
          {
            step: "review",
            consent: true,
            pageKeys: pilotKeys,
          },
          childKey(pipelineId, "pilot-review", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "pilot_reviewing" },
            { $set: { "runs.pilotReviewRunId": queued.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const run = await AgentRun.findById(runs.pilotReviewRunId);
      if (!run) {
        await pausePipeline(task, pipelineId, stage, "RUN_NOT_FOUND");
        return { status: "done" };
      }
      if (run.status === "succeeded") {
        const blocked = hasPilotQualityErrors(run);
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "pilot_reviewing" },
            {
              $set: {
                status: "waiting_pilot_approval",
                phase: "sample",
                requiredRole: "admin",
                pauseCode: blocked ? "PILOT_QUALITY_BLOCKED" : null,
                errorCode: null,
              },
            },
            { session },
          );
        });
        return { status: "done" };
      }
      if (["failed", "paused", "cancelled"].includes(run.status)) {
        const code = run.errorCode ?? "CHILD_FAILED";
        await pausePipeline(task, pipelineId, stage, code, {
          ...classifyPauseReconsent(code),
          requiredRole: "editor",
        });
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "generating_content") {
      if (!runs.contentRunId) {
        if (await guardDrift()) return { status: "done" };
        const queued = await queueAgent(
          siteId,
          {
            step: "content",
            consent: true,
            ...(pipeline.instructions
              ? { instructions: pipeline.instructions }
              : {}),
          },
          childKey(pipelineId, "content", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "generating_content" },
            { $set: { "runs.contentRunId": queued.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const run = await AgentRun.findById(runs.contentRunId);
      if (!run) {
        await pausePipeline(task, pipelineId, stage, "RUN_NOT_FOUND");
        return { status: "done" };
      }
      if (run.status === "succeeded") {
        const nextGen = pipeline.advanceGeneration + 1;
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "generating_content" },
            {
              $set: {
                status: "reviewing_site",
                phase: "launch",
                advanceGeneration: nextGen,
                "runs.fullReviewRunId": null,
                pauseCode: null,
                errorCode: null,
              },
            },
            { session },
          );
          await enqueuePipelineAdvance(
            siteId,
            "content-done:g" + nextGen,
            session,
            pipelineId,
          );
        });
        return { status: "done" };
      }
      if (["failed", "paused", "cancelled"].includes(run.status)) {
        const code = run.errorCode ?? "CHILD_FAILED";
        await pausePipeline(task, pipelineId, stage, code, {
          ...classifyPauseReconsent(code),
          requiredRole: "editor",
        });
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "reviewing_site") {
      if (!runs.fullReviewRunId) {
        if (await guardDrift()) return { status: "done" };
        const queued = await queueAgent(
          siteId,
          { step: "review", consent: true },
          childKey(pipelineId, "full-review", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "reviewing_site" },
            { $set: { "runs.fullReviewRunId": queued.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const run = await AgentRun.findById(runs.fullReviewRunId);
      if (!run) {
        await pausePipeline(task, pipelineId, stage, "RUN_NOT_FOUND");
        return { status: "done" };
      }
      if (run.status === "succeeded") {
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "reviewing_site" },
            {
              $set: {
                status: "ready_to_launch",
                phase: "launch",
                requiredRole: "admin",
                pauseCode: null,
                errorCode: null,
              },
            },
            { session },
          );
        });
        return { status: "done" };
      }
      if (["failed", "paused", "cancelled"].includes(run.status)) {
        const code = run.errorCode ?? "CHILD_FAILED";
        await pausePipeline(task, pipelineId, stage, code, {
          ...classifyPauseReconsent(code),
          requiredRole: "editor",
        });
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "building") {
      if (!runs.versionId) {
        const built = await queueBuild(
          siteId,
          childKey(pipelineId, "build", pipeline.advanceGeneration),
          actorId,
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "building" },
            { $set: { "runs.versionId": built.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const version = await SiteVersion.findById(runs.versionId);
      if (!version) {
        await pausePipeline(task, pipelineId, stage, "VERSION_NOT_FOUND");
        return { status: "done" };
      }
      if (version.status === "ready") {
        const target = pipeline.launchConsent?.target ?? "preview_export";
        if (target === "cloudflare") {
          const nextGen = pipeline.advanceGeneration + 1;
          await mongoose.connection.transaction(async (session) => {
            await fenceTask(task, session);
            await SitePipeline.updateOne(
              { _id: pipelineId, status: "building" },
              {
                $set: {
                  status: "deploying",
                  phase: "launch",
                  advanceGeneration: nextGen,
                  "runs.deploymentId": null,
                  pauseCode: null,
                  errorCode: null,
                },
              },
              { session },
            );
            await enqueuePipelineAdvance(
              siteId,
              "build-ready-deploy:g" + nextGen,
              session,
              pipelineId,
            );
          });
        } else {
          await mongoose.connection.transaction(async (session) => {
            await fenceTask(task, session);
            await SitePipeline.updateOne(
              { _id: pipelineId, status: "building" },
              {
                $set: {
                  status: "completed",
                  active: false,
                  phase: "launch",
                  launchOutcome: "preview_export",
                  completedAt: new Date(),
                  pauseCode: null,
                  errorCode: null,
                },
              },
              { session },
            );
          });
        }
        return { status: "done" };
      }
      if (version.status === "failed") {
        await pausePipeline(
          task,
          pipelineId,
          stage,
          version.errorCode ?? "BUILD_FAILED",
          { requiredRole: "admin" },
        );
        return { status: "done" };
      }
      return { status: "done" };
    }

    if (stage === "deploying") {
      if (!runs.deploymentId) {
        ensure(runs.versionId, 409, "VERSION_NOT_READY");
        const deployed = await queueDeployment(
          siteId,
          runs.versionId,
          childKey(pipelineId, "deploy", pipeline.advanceGeneration),
          actorId,
          "publish",
        );
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "deploying" },
            { $set: { "runs.deploymentId": deployed.id } },
            { session },
          );
        });
        return { status: "done" };
      }
      const deployment = await SiteDeployment.findById(runs.deploymentId);
      if (!deployment) {
        await pausePipeline(task, pipelineId, stage, "DEPLOYMENT_NOT_FOUND");
        return { status: "done" };
      }
      if (deployment.status === "live") {
        await mongoose.connection.transaction(async (session) => {
          await fenceTask(task, session);
          await SitePipeline.updateOne(
            { _id: pipelineId, status: "deploying" },
            {
              $set: {
                status: "completed",
                active: false,
                phase: "launch",
                launchOutcome: "deployed",
                completedAt: new Date(),
                pauseCode: null,
                errorCode: null,
              },
            },
            { session },
          );
        });
        return { status: "done" };
      }
      if (["failed", "unknown"].includes(deployment.status)) {
        await pausePipeline(
          task,
          pipelineId,
          stage,
          deployment.errorCode ?? "DEPLOYMENT_FAILED",
          { requiredRole: "admin" },
        );
        return { status: "done" };
      }
      return { status: "done" };
    }

    return { status: "done" };
  } catch (error) {
    const code = error instanceof AppError ? error.code : "PIPELINE_ADVANCE_FAILED";
    if (code === "LEASE_LOST") return { status: "dead", error: code };
    await pausePipeline(task, pipelineId, stage, code, {
      ...classifyPauseReconsent(code),
      requiredRole: ["ACTOR_REVOKED", "FORBIDDEN"].includes(code)
        ? "admin"
        : "editor",
    });
    return { status: "done" };
  }
}

/**
 * S45 T1 30-second read-only Reconciler.
 * Scans active running SitePipelines across tenants and re-emits a deterministic
 * `site.pipeline.advance` Task whenever a pipeline has no pending/running advance
 * task and its child is missing or already terminal/paused.
 */
export async function reconcileStuckPipelines(
  options: { minAgeMs?: number; now?: Date } = {},
): Promise<number> {
  const now = options.now ?? new Date();
  const minAgeMs = options.minAgeMs ?? 15000;
  const cutoff = new Date(now.getTime() - minAgeMs);

  const orgs = await runIdentity(() =>
    Organization.find({ status: "active" }).select("_id").lean(),
  );

  let enqueued = 0;
  const bucket = Math.floor(now.getTime() / 30000);

  for (const org of orgs) {
    const orgId = String(org._id);
    const orgEnqueued = await runWithTenant(orgId, async () => {
      const candidates = (await SitePipeline.find({
        active: true,
        status: { $in: RUNNING_STATUSES },
        updatedAt: { $lte: cutoff },
      })
        .select("_id siteId status runs advanceGeneration")
        .limit(50)) as unknown as SitePipelineRecord[];

      let count = 0;
      for (const p of candidates) {
        const pid = String(p._id);
        const siteId = String(p.siteId);
        const existingTask = await Task.exists({
          kind: SITE_PIPELINE_ADVANCE_KIND,
          "payload.pipelineId": pid,
          status: { $in: ["pending", "running"] },
        });
        if (existingTask) continue;

        const runs = normalizeRuns(p.runs);
        let needsAdvance = false;

        if (p.status === "researching") {
          if (!runs.researchRunId) needsAdvance = true;
          else {
            const r = await AgentRun.findById(runs.researchRunId).select(
              "status",
            );
            needsAdvance =
              !r ||
              ["succeeded", "failed", "paused", "cancelled"].includes(r.status);
          }
        } else if (p.status === "designing") {
          if (!runs.designRunId) needsAdvance = true;
          else {
            const r = await AgentRun.findById(runs.designRunId).select(
              "status",
            );
            needsAdvance =
              !r ||
              ["succeeded", "failed", "paused", "cancelled"].includes(r.status);
          }
        } else if (p.status === "pilot_reviewing") {
          if (!runs.pilotReviewRunId) needsAdvance = true;
          else {
            const r = await AgentRun.findById(runs.pilotReviewRunId).select(
              "status",
            );
            needsAdvance =
              !r ||
              ["succeeded", "failed", "paused", "cancelled"].includes(r.status);
          }
        } else if (p.status === "generating_content") {
          if (!runs.contentRunId) needsAdvance = true;
          else {
            const r = await AgentRun.findById(runs.contentRunId).select(
              "status",
            );
            needsAdvance =
              !r ||
              ["succeeded", "failed", "paused", "cancelled"].includes(r.status);
          }
        } else if (p.status === "reviewing_site") {
          if (!runs.fullReviewRunId) needsAdvance = true;
          else {
            const r = await AgentRun.findById(runs.fullReviewRunId).select(
              "status",
            );
            needsAdvance =
              !r ||
              ["succeeded", "failed", "paused", "cancelled"].includes(r.status);
          }
        } else if (p.status === "building") {
          if (!runs.versionId) needsAdvance = true;
          else {
            const v = await SiteVersion.findById(runs.versionId).select(
              "status",
            );
            needsAdvance = !v || ["ready", "failed"].includes(v.status);
          }
        } else if (p.status === "deploying") {
          if (!runs.deploymentId) needsAdvance = true;
          else {
            const d = await SiteDeployment.findById(runs.deploymentId).select(
              "status",
            );
            needsAdvance = !d || ["live", "failed", "unknown"].includes(d.status);
          }
        }

        if (!needsAdvance) continue;
        const did = await enqueuePipelineAdvance(
          siteId,
          `reconcile:g${p.advanceGeneration}:b${bucket}`,
          undefined,
          pid,
        );
        if (did) count += 1;
      }
      return count;
    });
    enqueued += orgEnqueued;
  }

  return enqueued;
}
