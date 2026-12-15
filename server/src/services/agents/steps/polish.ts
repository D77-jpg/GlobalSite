import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import {
  AgentRun,
  AuditLog,
  SitePage,
  Task,
  UsageRecord,
} from "../../../models";
import { ensure } from "../../../errors";
import { pageInput } from "../../../validators/sites.validator";
import { authorizeActor } from "../../catalog-authority";
import { assertSiteEditable } from "../../publication-lock.service";
import { settleInSession } from "../../usage.service";
import { AiUsageUnknownError } from "../../ai-usage-unknown";
import { validatePage } from "../../page-validation.service";
import { writePage } from "../../sites.service";
import {
  applyTargetedEdit,
  localPolish,
  MAX_AI_ROUNDS,
  MAX_LOCAL_ROUNDS,
  measuredDefects,
  polishPlan,
  type Aesthetics,
} from "../../creative-critique.service";
import { assertSnapshot, fenceRun, ownRun } from "../runtime";
import {
  snapshotIdentifiers,
  snapshotCoffeeProducts,
  validateGeneratedComposition,
} from "../validation";
import { protectedPattern } from "../translation";
import { unitPrompt } from "../prompts";
import {
  applyBespokeSectionPatches,
  localBespokePolish,
  selectBespokePatchTargets,
  shouldRollbackBespokePatch,
} from "../bespoke-patch.service";
import type { Snapshot } from "../../static-template.service";
import type {
  AgentCaptureData,
  AgentRunDoc,
  AgentStepUnit,
  AgentTaskDoc,
  PageInput,
  ProviderCallable,
  ReviewCapturer,
} from "../types";

// Called inside the parent's fenced completion transaction, after releasing
// its active content lock. Never expand an ordinary review/pipeline consent.
export async function enqueuePolish(
  parent: AgentRunDoc,
  unit: AgentStepUnit,
  pageId: string,
  card: Aesthetics | undefined,
  childId: mongoose.Types.ObjectId,
  session: mongoose.ClientSession,
) {
  ensure(
    parent.step === "review" &&
      parent.steps.length === 1 &&
      unit.polishConsent &&
      !parent.inputSnapshot.site.demoOnly &&
      !parent.inputSnapshot.site.demoMode,
    409,
    "POLISH_NOT_AUTHORIZED",
  );
  await assertSiteEditable(String(parent.siteId), session);
  const reviewId = String(parent._id);
  await AgentRun.create(
    [
      {
        _id: childId,
        siteId: parent.siteId,
        kind: "site.agent",
        step: "refine",
        lockKey: "content",
        active: true,
        requestKey: "polish:" + reviewId,
        requestHash: parent.requestHash,
        actorId: parent.actorId,
        inputSnapshot: parent.inputSnapshot,
        inputSummary: parent.inputSummary,
        tokens: 0,
        steps: [
          {
            key: unit.key,
            node: unit.node,
            expectedRevision: unit.expectedRevision,
            draft: unit.draft,
            beforeCapture: unit.capture,
            inputSummary: unit.inputSummary,
            status: "pending",
            attempts: 0,
            history: [],
            tokens: 0,
            elapsedMs: 0,
            output: null,
            polish: {
              reviewId,
              pageId,
              card,
              keys: [randomUUID(), randomUUID(), randomUUID()],
              localRounds: 0,
              aiRounds: 0,
            },
          },
        ],
      },
    ],
    { session },
  );
  await Task.create(
    [
      {
        kind: "site.agent",
        operationId: "site-agent:" + childId + ":0",
        payload: { runId: String(childId) },
      },
    ],
    { session },
  );
  await AuditLog.create(
    [
      {
        action: "site.polish.queued",
        actorId: parent.actorId,
        targetId: String(childId),
      },
    ],
    { session },
  );
}

async function guarded(
  task: AgentTaskDoc,
  action?: (
    run: AgentRunDoc,
    unit: AgentStepUnit,
    session: mongoose.ClientSession,
  ) => Promise<void>,
) {
  await mongoose.connection.transaction(async (session) => {
    await fenceRun(task, session);
    const run = await ownRun(task.payload.runId!, session);
    const unit = run.steps[0];
    ensure(run.active && !run.cancelRequested, 409, "AGENT_CANCELLED");
    ensure(
      run.step === "refine" &&
        run.steps.length === 1 &&
        unit.polish &&
        unit.beforeCapture &&
        unit.draft,
      409,
      "POLISH_NOT_AUTHORIZED",
    );
    await authorizeActor(String(run.actorId), session);
    const site = await assertSnapshot(run, session);
    await assertSiteEditable(String(run.siteId), session);
    ensure(
      !site.demoOnly &&
        !site.demoMode &&
        (await SitePage.exists({
          _id: unit.polish.pageId,
          siteId: run.siteId,
          nodeKey: unit.key,
          revision: unit.expectedRevision,
          retiredPath: { $in: [null, ""] },
        }).session(session)),
      409,
      "SOURCE_CHANGED",
    );
    if (!action) return;
    await action(run, unit, session);
    run.markModified("steps");
    await run.save({ session });
  });
}

function validate(run: AgentRunDoc, unit: AgentStepUnit, data: PageInput) {
  const page = pageInput.parse(data);
  const { site, facts } = run.inputSnapshot;
  validateGeneratedComposition(run, page, unit.node!.type);
  ensure(
    !validatePage(page, facts, {
      productId: unit.node!.productId,
      productIds: site.productIds,
      type: unit.node!.type,
      brandName: site.name,
      language: site.language,
      requiredProductSections: site.plan?.strategy?.productSections,
      requireComposition: !!site.designDirection?.composition,
      paths: site.plan?.nodes.map((n) => n.path),
      identifiers: snapshotIdentifiers(run),
      coffeeProducts: snapshotCoffeeProducts(run),
    }).length,
    409,
    "QUALITY_BLOCKED",
  );
  return page;
}

function capture(
  run: AgentRunDoc,
  unit: AgentStepUnit,
  page: PageInput,
  key: string,
  reviewer: ReviewCapturer,
) {
  const s = run.inputSnapshot;
  return reviewer(
    {
      site: s.site,
      products: s.products,
      facts: s.facts,
      assets: {},
      pages: s.pages.map((p) =>
        p.nodeKey === unit.key ? { ...p, ...page } : p,
      ),
      settings: { canonicalBaseUrl: "https://review.invalid" },
      inquiry: { enabled: false },
      createdAt: run.createdAt.toISOString(),
    },
    unit.node!.path,
    key,
  );
}

function safeChange(before: AgentCaptureData, after: AgentCaptureData) {
  return (
    before.metrics.every((b) =>
      after.metrics.some((m) => m.width === b.width),
    ) &&
    after.metrics.length > 0 &&
    // Compare overflow in pixels, not the full diagnostic string. An
    // improvement from 20px to 4px is safe for the second pass.
    (before.guardrails ?? []).every((prior) => {
      const current = after.guardrails?.find((v) => v.width === prior.width);
      return (
        current &&
        current.horizontalOverflowPx <= prior.horizontalOverflowPx &&
        (current.brokenImages ?? 0) <= (prior.brokenImages ?? 0) &&
        (!prior.ctaVisibleAboveFold || current.ctaVisibleAboveFold)
      );
    }) &&
    measuredDefects(after).every(
      (d) =>
        d.includes("_horizontal_overflow:") ||
        measuredDefects(before).includes(d),
    ) &&
    after.metrics.every(
      (m) =>
        m.brokenImages <=
        (before.metrics.find((b) => b.width === m.width)?.brokenImages ?? 0),
    )
  );
}

export async function processPolish(
  task: AgentTaskDoc,
  provider: ProviderCallable,
  reviewer: ReviewCapturer,
) {
  const id = task.payload.runId!;
  // Persist each accepted candidate and its capture under a fixed key. A
  // reclaimed task never starts another round on the same candidate.
  for (let i = 0; i < MAX_LOCAL_ROUNDS; i++) {
    const run = await ownRun(id),
      u = run.steps[0],
      state = u.polish!;
    if (state.localDone || state.localRounds >= MAX_LOCAL_ROUNDS) break;
    const before = u.afterCapture ?? u.beforeCapture!;
    // A shared creative stylesheet affects other pages. On a multi-page
    // snapshot only patch the local hero and block layout.
    const candidate = u.draft?.bespokeSource
      ? localBespokePolish(u.draft, before, state.localRounds + 1)
      : localPolish(
          u.draft!,
          before,
          state.card,
          state.localRounds + 1,
          run.inputSnapshot.pages.length === 1,
        );
    if (!candidate) break;
    const page = validate(run, u, candidate);
    await guarded(task, async (_r, unit) => {
      unit.status = "running";
    });
    const shot = await capture(
      run,
      u,
      page,
      state.keys[state.localRounds],
      reviewer,
    );
    await guarded(task, async (_r, unit) => {
      const fresh = unit.polish!;
      ensure(fresh.localRounds === state.localRounds, 409, "RUN_SUPERSEDED");
      fresh.localRounds++;
      const accepted = safeChange(before, shot);
      if (accepted) {
        unit.draft = page;
        unit.afterCapture = shot;
        fresh.changed = true;
      }
      fresh.localDone = !accepted || measuredDefects(shot).length === 0;
    });
  }

  let run = await ownRun(id);
  let u = run.steps[0];
  const state = u.polish!;
  const isBespokeDraft = Boolean(u.draft?.bespokeSource);
  const bespokeTargets = isBespokeDraft
    ? selectBespokePatchTargets(
        u.draft!,
        state.card,
        u.afterCapture ?? u.beforeCapture,
      )
    : [];
  const targets = polishPlan(state.card, u.beforeCapture!).targets;
  const needsAI = isBespokeDraft
    ? bespokeTargets.length > 0
    : targets.some((c) =>
        c.target === null
          ? !!u.draft?.presentation
          : u.draft?.blocks.some((b) => b.key === c.target),
      );
  if (needsAI && !u.pendingResult) {
    const operationId = "site:" + id + ":polish:1";
    const previous = await UsageRecord.findOne({
      metric: "ai_tokens",
      operationId,
    });
    if (previous?.state === "reserved")
      throw new AiUsageUnknownError("interrupted");
    ensure(!previous && state.aiRounds < MAX_AI_ROUNDS, 409, "POLISH_LIMIT");
    const prompt = unitPrompt(run, u);
    await guarded(task, async (_r, unit) => {
      unit.status = "running";
      unit.operationId = operationId;
      unit.startedAt = new Date();
      unit.polish!.localDone = true;
    });
    const start = Date.now();
    await provider(
      prompt.system,
      prompt.input,
      operationId,
      async (result) => {
        // Record a known charge even when the draft changed in flight.
        // The page write separately rechecks permissions and revision.
        await mongoose.connection.transaction(async (session) => {
          await fenceRun(task, session);
          const r = await ownRun(id, session);
          const unit = r.steps[0];
          ensure(
            unit.polish?.aiRounds === 1 &&
              !unit.pendingResult &&
              unit.operationId === operationId,
            409,
            "RUN_SUPERSEDED",
          );
          const elapsedMs = Date.now() - start;
          unit.pendingResult = result;
          unit.tokens = result.tokens;
          unit.elapsedMs = elapsedMs;
          r.tokens = result.tokens;
          r.elapsedMs = elapsedMs;
          unit.history.push({
            attempt: 1,
            status: result.errorCode ? "invalid" : "received",
            tokens: result.tokens,
            elapsedMs,
            errorCode: result.errorCode ?? null,
          });
          r.markModified("steps");
          await r.save({ session });
          await settleInSession(
            "ai_tokens",
            operationId,
            result.tokens,
            session,
          );
        });
      },
      [],
      () =>
        guarded(task, async (_r, unit) => {
          ensure(
            unit.polish!.aiRounds < MAX_AI_ROUNDS &&
              unit.operationId === operationId,
            409,
            "POLISH_LIMIT",
          );
          unit.polish!.aiRounds++;
          unit.attempts++;
        }),
    );
    run = await ownRun(id);
    u = run.steps[0];
  }

  let page = u.draft!;
  let after = u.afterCapture ?? u.beforeCapture!;
  let changed = !!u.polish!.changed;
  let rolledBack = false;
  if (needsAI) {
    ensure(
      u.pendingResult && !u.pendingResult.errorCode,
      502,
      "AI_OUTPUT_INVALID",
    );
    if (isBespokeDraft) {
      const snapAssets: Snapshot["assets"] = {};
      for (const aId of run.inputSnapshot.products.flatMap((p) => p.assetIds ?? [])) {
        if (aId) snapAssets[aId] = { path: "/assets/" + aId, width: 1200, height: 800 };
      }
      const drySnap: Snapshot = {
        site: run.inputSnapshot.site,
        pages: run.inputSnapshot.pages,
        products: [],
        facts: run.inputSnapshot.facts.map((f) => ({
          id: f.id,
          type: f.type,
          value: f.value,
          unit: f.unit,
          status: f.status,
          revision: f.revision,
        })),
        settings: { canonicalBaseUrl: "https://review.invalid" },
        assets: snapAssets,
        createdAt: run.createdAt.toISOString(),
      };
      const outcome = applyBespokeSectionPatches(
        page,
        u.pendingResult.output,
        bespokeTargets,
        drySnap,
        run.inputSnapshot.facts,
        {
          productId: u.node!.productId,
          productIds: run.inputSnapshot.site.productIds,
          type: u.node!.type,
          brandName: run.inputSnapshot.site.name,
          language: run.inputSnapshot.site.language,
          requiredProductSections:
            run.inputSnapshot.site.plan?.strategy?.productSections,
          paths: run.inputSnapshot.site.plan?.nodes.map((n) => n.path),
          identifiers: snapshotIdentifiers(run),
          coffeeProducts: snapshotCoffeeProducts(run),
        },
      );
      if (outcome.ok) {
        const candidate = validate(run, u, outcome.page);
        await guarded(task);
        const shot = await capture(
          run,
          u,
          candidate,
          state.keys[MAX_LOCAL_ROUNDS],
          reviewer,
        );
        if (shouldRollbackBespokePatch(after, shot)) {
          rolledBack = true;
        } else {
          changed ||= JSON.stringify(page) !== JSON.stringify(candidate);
          page = candidate;
          after = shot;
        }
      } else {
        rolledBack = true;
      }
    } else {
      const edited = applyTargetedEdit(
        page,
        state.card!,
        u.pendingResult.output,
        protectedPattern(run),
      );
      ensure(edited, 502, "AI_OUTPUT_INVALID");
      const candidate = validate(run, u, edited);
      await guarded(task);
      const shot = await capture(
        run,
        u,
        candidate,
        state.keys[MAX_LOCAL_ROUNDS],
        reviewer,
      );
      ensure(safeChange(after, shot), 409, "QUALITY_BLOCKED");
      changed ||= JSON.stringify(page) !== JSON.stringify(candidate);
      page = candidate;
      after = shot;
    }
  }
  await guarded(task, async (r, unit, session) => {
    if (unit.pendingResult)
      await settleInSession(
        "ai_tokens",
        unit.operationId!,
        unit.pendingResult.tokens,
        session,
      );
    if (changed) {
      const site = await assertSnapshot(r, session);
      await writePage(
        site,
        unit.node!,
        validate(r, unit, page),
        String(r.actorId),
        session,
        unit.expectedRevision!,
        id,
      );
    }
    unit.afterCapture = after;
    unit.output = {
      pageId: unit.polish!.pageId,
      requiresNewReview: changed,
      polish: {
        localRounds: unit.polish!.localRounds,
        aiRounds: unit.polish!.aiRounds,
        changed,
        ...(rolledBack ? { rolledBack: true } : {}),
        remainingHardDefects: measuredDefects(after),
      },
      comparison: (["before", "after"] as const).map((phase) => ({
        phase,
        metrics: (phase === "before" ? unit.beforeCapture! : after).metrics,
        screenshots: [375, 768, 1440].map((width) => ({
          width,
          url:
            "/api/v1/agent-runs/" +
            id +
            "/screenshots/" +
            unit.key +
            "/" +
            width +
            "?phase=" +
            phase,
        })),
      })),
    };
    unit.pendingResult = undefined;
    unit.status = "succeeded";
    unit.errorCode = null;
    r.active = false;
    r.status = "succeeded";
    r.errorCode = null;
    await AuditLog.create(
      [{ action: "site.polish.completed", actorId: r.actorId, targetId: id }],
      { session },
    );
  });
}
