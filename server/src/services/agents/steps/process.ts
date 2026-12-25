import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AgentRun, AuditLog, SitePage, UsageRecord } from "../../../models";
import { AppError, ensure } from "../../../errors";
import * as v from "../../../validators/sites.validator";
import { decrypt, encrypt } from "../../credential-crypto";
import { authorizeActor } from "../../catalog-authority";
import { absorbUnknownUsage, settle } from "../../usage.service";
import {
  AiUsageUnknownError,
  usageUnknownReasonOf,
} from "../../ai-usage-unknown";
import {
  callSiteAgent,
  type AgentResult,
} from "../../site-agent-provider.service";
import {
  assetImages,
  captureSitePage,
  reviewImages,
} from "../../site-review.service";
import { referenceResearch } from "../../site-reference.service";
import { resolveReviewProvider, resolveTextProvider } from "../../ai-provider-resolve";
import {
  assertCoffeeAssetVersions,
  coffeeUsedAssets,
} from "../../coffee-home-assets";
import { procurementCoverage } from "../../b2b-planning.service";
import {
  assertSnapshot,
  assertTranslationDraft,
  candidatePurpose,
  fenceRun,
  ownRun,
  terminal,
} from "../runtime";
import {
  extractFailedBlockKeys,
  isCoffeeUnit,
  normalizeNullableAxes,
  prepareBespokeContentPage,
  prepareCoffeePage,
  prepareDesignPage,
  repairDraftPage,
  validateGeneratedComposition,
  validationFeedback,
} from "../validation";
import { isBespokeRun } from "../bespoke-prompts";
import {
  ensureBespokeAutoImages,
  ensureBespokeVectorEmblem,
  fillUnitImages,
} from "../auto-images";
import { analyzeOrganizationAssetsPhotometry } from "../../media-photometry.service";
import { runBounded } from "../outline";
import { selectFullReviewKeys } from "../quality-baseline";
import { unitPrompt } from "../prompts";
import { aestheticInput } from "../../creative-critique.service";
import { processPolish } from "./polish";
import { applyUnit } from "./apply-unit";
import { enqueuePipelineAdvance } from "../../site-pipeline-outbox";
import type {
  AgentProcessOutcome,
  AgentTaskDoc,
  ProviderCallable,
  ReviewCapturer,
} from "../types";

/**
 * S50 Step 1: Bounded parallel execution for independent `content` subpages
 * (AGENT_CONTENT_CONCURRENCY, default 3, clamped 1-4). Non-content steps
 * (`design`, `research`, `review`, `refine`) stay strictly sequential.
 */
export function contentStepConcurrency(
  raw: string | undefined = process.env.AGENT_CONTENT_CONCURRENCY,
): number {
  const n = Number(raw);
  if (raw === undefined || !raw.trim() || !Number.isInteger(n)) return 3;
  return Math.min(4, Math.max(1, n));
}

export async function processSiteAgent(
  task: AgentTaskDoc,
  provider: ProviderCallable = callSiteAgent,
  reviewer: ReviewCapturer = captureSitePage as ReviewCapturer,
): Promise<AgentProcessOutcome> {
  ensure(task.payload.runId, 400, "INVALID_TASK");
  const runId = task.payload.runId!;
  let run = await ownRun(runId);
  if (terminal.includes(run.status)) return { status: "done" };
  let failedStepIndex: number | null = null;
  // Serialize short Mongo transactions touching the shared AgentRun document
  // while slow LLM calls and image fills execute concurrently across units.
  let dbChain: Promise<unknown> = Promise.resolve();
  const withRunLock = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = dbChain.then(fn, fn);
    dbChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  try {
    await mongoose.connection.transaction(async (session) => {
      await fenceRun(task, session);
      run = await ownRun(runId, session);
      ensure(!run.cancelRequested, 409, "AGENT_CANCELLED");
      await authorizeActor(String(run.actorId), session);
      await assertSnapshot(run, session);
      await AgentRun.updateOne(
        { _id: run._id },
        { $set: { status: "running" } },
        { session },
      );
    });

    if (run.steps[0]?.polish) {
      await processPolish(task, provider, reviewer);
      return { status: "done" };
    }

    const executeUnit = async (index: number): Promise<void> => {
      const currentRun = await withRunLock(() => ownRun(runId));
      if (currentRun.steps[index].status === "succeeded") return;
      ensure(!currentRun.cancelRequested, 409, "AGENT_CANCELLED");
      await assertSnapshot(currentRun);
      await authorizeActor(String(currentRun.actorId));
      let unit = currentRun.steps[index];
      const coffee = isCoffeeUnit(currentRun, unit);
      let result = unit.pendingResult as AgentResult | undefined;
      let operationId = unit.operationId;

      if (
        !result &&
        !unit.operationId &&
        !coffee &&
        unit.pageKind &&
        (unit.repairCandidateCipher || unit.candidateCipher)
      ) {
        const cipher = (unit.repairCandidateCipher ??
          unit.candidateCipher) as Parameters<typeof decrypt>[0];
        const candidate = JSON.parse(
          decrypt(
            cipher,
            unit.repairCandidatePurpose ?? candidatePurpose(currentRun, unit),
          ),
        ) as { label: string; rationale: string; page: v.PageInput };
        try {
          const prepared = prepareDesignPage(currentRun, unit, candidate);
          const filled = await fillUnitImages(
            currentRun,
            index,
            { output: prepared, tokens: 0 },
            task,
          );
          await withRunLock(async () => {
            const latest = await ownRun(runId);
            await applyUnit(latest, index, filled, task);
          });
          return;
        } catch (error) {
          if (
            error instanceof z.ZodError ||
            (error instanceof AppError && error.code === "AI_OUTPUT_INVALID")
          ) {
            const isDirectionClone =
              error instanceof z.ZodError &&
              error.issues.some(
                (i) =>
                  (i as { params?: { qualityCode?: string } }).params
                    ?.qualityCode === "CONTENT_DIRECTIONS_REQUIRED",
              );
            if (!isDirectionClone) {
              const failedKeys =
                error instanceof z.ZodError
                  ? extractFailedBlockKeys(
                      error.issues.map((i) => ({
                        field: i.path.slice(1).join("."),
                      })),
                    )
                  : [];
              unit = {
                ...unit,
                draftCandidate: candidate,
                ...(failedKeys.length > 0 && failedKeys.length <= 2
                  ? { failedBlockKeys: failedKeys }
                  : {}),
              };
            }
          } else throw error;
        }
      }

      if (!result) {
        if (unit.operationId) {
          const previous = await UsageRecord.findOne({
            metric: "ai_tokens",
            operationId: unit.operationId,
          });
          // S35 acceptance fix: a released (incl. platform-absorbed) or settled
          // previous operation is closed; the next attempt reserves again under
          // a new operation ID. An open reservation means an interrupted call.
          if (previous && !["released", "settled"].includes(previous.state))
            throw new AiUsageUnknownError("interrupted");
        }
        await withRunLock(() =>
          mongoose.connection.transaction(async (session) => {
            await fenceRun(task, session);
            const fresh = await ownRun(runId, session);
            ensure(!fresh.cancelRequested, 409, "AGENT_CANCELLED");
            if (fresh.step === "translate") {
              await assertTranslationDraft(fresh, fresh.steps[index], session);
            }
            unit = {
              ...fresh.steps[index],
              ...(unit.draftCandidate
                ? { draftCandidate: unit.draftCandidate }
                : {}),
              ...(unit.failedBlockKeys?.length
                ? { failedBlockKeys: unit.failedBlockKeys }
                : {}),
              status: "running",
              attempts: fresh.steps[index].attempts + 1,
            };
            operationId =
              "site:" +
              fresh._id +
              ":" +
              index +
              ":" +
              fresh.retryGeneration +
              ":" +
              unit.attempts;
            unit.operationId = operationId;
            unit.startedAt = new Date();
            const storedUnit = { ...unit };
            // The decrypted repair candidate is transient prompt input only.
            delete storedUnit.draftCandidate;
            // The unknown-outcome reason describes the previous attempt only.
            delete storedUnit.usageUnknownReason;
            fresh.steps[index] = storedUnit;
            fresh.markModified("steps");
            await fresh.save({ session });
          }),
        );
        const start = Date.now();

        if (run.step === "research" && !unit.referenceResearch) {
          const references = await referenceResearch(
            run.inputSnapshot.site.buyerProfile?.referenceUrls ?? [],
          );
          await mongoose.connection.transaction(async (session) => {
            await fenceRun(task, session);
            const fresh = await ownRun(String(run._id), session);
            ensure(!fresh.cancelRequested, 409, "AGENT_CANCELLED");
            fresh.steps[index].referenceResearch = references;
            fresh.markModified("steps");
            await fresh.save({ session });
          });
          unit = { ...unit, referenceResearch: references };
        }

        if (run.step === "review" && !unit.capture) {
          const snapshot = {
            site: run.inputSnapshot.site,
            pages: run.inputSnapshot.pages,
            products: run.inputSnapshot.products,
            facts: run.inputSnapshot.facts,
            assets: {},
            settings: { canonicalBaseUrl: "https://review.invalid" },
            inquiry: { enabled: false },
            createdAt: run.createdAt.toISOString(),
          };
          if (!unit.captureKey) {
            const key = randomUUID();
            await mongoose.connection.transaction(async (session) => {
              await fenceRun(task, session);
              const fresh = await ownRun(String(run._id), session);
              fresh.steps[index].captureKey = key;
              fresh.markModified("steps");
              await fresh.save({ session });
            });
            unit.captureKey = key;
          }
          const capture = await reviewer(
            snapshot,
            unit.node!.path,
            unit.captureKey,
          );
          await mongoose.connection.transaction(async (session) => {
            await fenceRun(task, session);
            const fresh = await ownRun(String(run._id), session);
            ensure(!fresh.cancelRequested, 409, "AGENT_CANCELLED");
            fresh.steps[index].capture = capture;
            // Capture proves only that the browser ran. No provider receipt yet.
            delete fresh.steps[index].visualInput;
            delete fresh.steps[index].reviewMode;
            fresh.markModified("steps");
            await fresh.save({ session });
          });
          unit = { ...unit, capture };
        }

        const fullReviewKeys =
          run.step === "review" ? selectFullReviewKeys(run.steps) : null;
        const sampledStructural =
          run.step === "review" &&
          provider === callSiteAgent &&
          !!fullReviewKeys &&
          !fullReviewKeys.has(unit.key);
        const bespoke = isBespokeRun(run);
        const textConfig =
          run.step === "review"
            ? await resolveReviewProvider()
            : await resolveTextProvider();
        const designVisionConfig =
          bespoke && run.step === "design" && !textConfig?.supportsVision
            ? await resolveReviewProvider()
            : textConfig;
        const config =
          bespoke && run.step === "design" && designVisionConfig?.supportsVision
            ? designVisionConfig
            : textConfig;
        let images: { label: string; data: string }[] = [];
        if (
          run.step === "review" &&
          !sampledStructural &&
          config?.supportsVision &&
          unit.capture
        ) {
          images = await reviewImages(unit.capture.artifactKey);
        } else if (
          bespoke &&
          run.step === "design" &&
          config?.supportsVision
        ) {
          const styleRefIds = run.inputSnapshot.site.styleReferenceAssetIds ?? [];
          const prodAssetIds = run.inputSnapshot.products
            .filter(
              (p) => !unit.node?.productId || p.id === unit.node.productId,
            )
            .flatMap((p) => p.assetIds ?? []);
          const styleImgs = styleRefIds.length
            ? await assetImages(styleRefIds, {
                limit: 3,
                labelPrefix:
                  "Private aesthetic/layout style reference (NEVER copy text, logos, or embed this image; use ONLY for mood, spacing, and typography inspiration)",
              })
            : [];
          const prodImgs = prodAssetIds.length
            ? await assetImages(prodAssetIds, { limit: 3 })
            : [];
          images = [...styleImgs, ...prodImgs];
        } else if (
          !coffee &&
          ["design", "content", "refine", "rewrite"].includes(run.step) &&
          config?.supportsVision
        ) {
          images = await assetImages(
            run.inputSnapshot.products
              .filter(
                (p) => !unit.node?.productId || p.id === unit.node.productId,
              )
              .flatMap((p) => p.assetIds ?? []),
          );
        }

        if (
          bespoke &&
          currentRun.inputSnapshot.site.autoImages &&
          ["design", "content"].includes(run.step)
        ) {
          const generatedImages = await ensureBespokeAutoImages(
            currentRun,
            index,
            task,
          );
          if (Object.keys(generatedImages).length > 0) {
            unit = { ...unit, generatedImages };
          }
          if (run.step === "design" && (!unit.pageKind || unit.pageKind === "home")) {
            const vectorEmblem = await ensureBespokeVectorEmblem(
              currentRun,
              index,
              task,
            );
            if (vectorEmblem) {
              unit = { ...unit, vectorEmblem };
            }
          }
        }

        if (
          bespoke &&
          ["design", "content", "refine"].includes(run.step)
        ) {
          const allAssetIds = [
            ...new Set([
              ...currentRun.inputSnapshot.products.flatMap((p) => p.assetIds ?? []),
              ...Object.values(unit.generatedImages ?? {}),
            ]),
          ];
          const mediaPhotometry = await analyzeOrganizationAssetsPhotometry(allAssetIds);
          if (mediaPhotometry.length > 0) {
            unit = { ...unit, mediaPhotometry };
          }
        }

        const withScreenshots = run.step === "review" && images.length === 3;
        const prompt = unitPrompt(
          currentRun,
          run.step === "review"
            ? { ...unit, visualInput: withScreenshots }
            : unit,
        );
        const selectedProvider: ProviderCallable =
          run.step === "review" &&
          (!withScreenshots || sampledStructural) &&
          provider === callSiteAgent
            ? async (_system, _input, _operation, save) => {
                const findings: Array<{
                  blockKey: null;
                  code: "layout" | "imagery" | "procurement";
                  severity: "warning" | "error";
                  recommendation: string;
                }> = [];
                const metrics = unit.capture?.metrics ?? [];
                if (metrics.some((m) => m.overflow))
                  findings.push({
                    blockKey: null,
                    code: "layout",
                    severity: "error",
                    recommendation:
                      "Correct horizontal overflow at the recorded viewport.",
                  });
                if (metrics.some((m) => m.brokenImages))
                  findings.push({
                    blockKey: null,
                    code: "imagery",
                    severity: "error",
                    recommendation:
                      "Replace unavailable images before publishing.",
                  });
                if (
                  procurementCoverage(
                    run.inputSnapshot.site,
                    run.inputSnapshot.products,
                    run.inputSnapshot.facts,
                    { allowDemoFacts: !!run.inputSnapshot.site.demoMode },
                  ).gaps.length
                )
                  findings.push({
                    blockKey: null,
                    code: "procurement",
                    severity: "warning",
                    recommendation:
                      "Review the procurement information gaps and confirm required company and product data.",
                  });
                const r: AgentResult = {
                  output: {
                    summary: sampledStructural
                      ? "Browser measurements, screenshots and structural baseline are ready (sampled sibling page; run a single-page review for full AI critique). A human must inspect screenshots."
                      : "Browser measurements and screenshots are ready. Visual review is unavailable; a human must inspect content, images and purchasing usefulness.",
                    findings,
                  },
                  tokens: 0,
                  visualInput: false,
                  reviewMode: "structural",
                };
                await save(r);
                return r;
              }
            : provider;

        result = await selectedProvider(
          prompt.system,
          prompt.input,
          operationId!,
          async (pending) => {
            if (run.step === "review") {
              const validCard = aestheticInput.safeParse(
                pending.output?.aesthetics,
              );
              pending.visualInput =
                withScreenshots &&
                pending.visualInput === true &&
                !pending.errorCode &&
                validCard.success;
              pending.reviewMode = pending.visualInput
                ? "visual"
                : pending.reviewMode === "structural"
                  ? "structural"
                  : "text";
              // A bad or missing scorecard never creates a visual score or
              // triggers a second metered call to fix optional annotations.
              if (
                !pending.visualInput &&
                pending.output &&
                typeof pending.output === "object"
              ) {
                delete pending.output.aesthetics;
                delete pending.output.scores;
              }
            }
            await withRunLock(() =>
              mongoose.connection.transaction(async (session) => {
                await fenceRun(task, session);
                const fresh = await ownRun(runId, session);
                if (fresh.step === "review") {
                  ensure(
                    fresh.steps[index].operationId === operationId &&
                      !fresh.steps[index].pendingResult,
                    409,
                    "RUN_SUPERSEDED",
                  );
                }
                const elapsedMs = Date.now() - start;
                const u = {
                  ...fresh.steps[index],
                  pendingResult: pending,
                  tokens: (fresh.steps[index].tokens ?? 0) + pending.tokens,
                  elapsedMs: (fresh.steps[index].elapsedMs ?? 0) + elapsedMs,
                  history: [
                    ...fresh.steps[index].history,
                    {
                      attempt: fresh.steps[index].attempts,
                      status: pending.errorCode ? "invalid" : "received",
                      tokens: pending.tokens,
                      elapsedMs,
                      errorCode: pending.errorCode ?? null,
                      ...(pending.invalidReason
                        ? { invalidReason: pending.invalidReason }
                        : {}),
                      ...(pending.repaired ? { repaired: true } : {}),
                      ...(pending.modelName
                        ? { modelName: pending.modelName }
                        : {}),
                    },
                  ],
                };
                fresh.steps[index] = u;
                fresh.tokens = (fresh.tokens ?? 0) + pending.tokens;
                fresh.elapsedMs = (fresh.elapsedMs ?? 0) + elapsedMs;
                fresh.markModified("steps");
                await fresh.save({ session });
              }),
            );
          },
          images,
          run.step === "review"
            ? () =>
                mongoose.connection.transaction(async (session) => {
                  await fenceRun(task, session);
                  const active = await ownRun(runId, session);
                  ensure(
                    active.active &&
                      !active.cancelRequested &&
                      active.steps[index].operationId === operationId,
                    409,
                    "AGENT_CANCELLED",
                  );
                  await authorizeActor(String(active.actorId), session);
                  await assertSnapshot(active, session);
                  const page = active.steps[index];
                  ensure(
                    await SitePage.exists({
                      siteId: active.siteId,
                      nodeKey: page.key,
                      revision: page.expectedRevision,
                    }).session(session),
                    409,
                    "SOURCE_CHANGED",
                  );
                })
            : undefined,
        );
        if (run.step === "review") {
          // Trust only the result persisted by the fenced save callback.
          const saved = (await ownRun(runId)).steps[index].pendingResult;
          ensure(saved, 409, "AI_OUTPUT_INVALID");
          result = saved;
        }
      } else {
        await settle("ai_tokens", operationId!, result.tokens);
      }

      // Recipe home units only select frozen photos/illustrations. Bespoke units
      // reference real/generated assets via asset://<id> directly. Other pages
      // retain S35's opt-in generated image fill with its existing billing.
      if (
        !result.errorCode &&
        !coffee &&
        !isBespokeRun(currentRun) &&
        run.step !== "translate"
      ) {
        const current = await ownRun(runId);
        result = await fillUnitImages(current, index, result, task);
      }

      if (run.step === "refine" && !result.errorCode) {
        const fresh = await ownRun(String(run._id));
        let u = fresh.steps[index];
        if (!u.afterCapture) {
          const bespokeFresh = isBespokeRun(fresh);
          const outObj =
            coffee || bespokeFresh
              ? null
              : (normalizeNullableAxes(result.output) as
                  | { page?: unknown }
                  | null
                  | undefined);
          let page = bespokeFresh
            ? prepareBespokeContentPage(fresh, u, result.output)
            : coffee
              ? prepareCoffeePage(fresh, u, result.output)
              : v.pageInput.parse(outObj?.page);
          if (coffee)
            await assertCoffeeAssetVersions(
              fresh.inputSnapshot.coffeeAssets ?? [],
              coffeeUsedAssets(page, fresh.inputSnapshot.facts),
            );
          if (!coffee && !bespokeFresh) page = repairDraftPage(fresh, u, page);
          validateGeneratedComposition(fresh, page, u.node!.type);
          if (!u.afterCaptureKey) {
            const key = randomUUID();
            await mongoose.connection.transaction(async (session) => {
              await fenceRun(task, session);
              await AgentRun.updateOne(
                { _id: fresh._id },
                { $set: { ["steps." + index + ".afterCaptureKey"]: key } },
                { session },
              );
            });
            u = { ...u, afterCaptureKey: key };
          }
          const snapshot = {
            site: fresh.inputSnapshot.site,
            pages: fresh.inputSnapshot.pages.map((p) =>
              p.nodeKey === u.key ? { ...p, ...page } : p,
            ),
            products: fresh.inputSnapshot.products,
            facts: fresh.inputSnapshot.facts,
            assets: {},
            settings: { canonicalBaseUrl: "https://review.invalid" },
            inquiry: { enabled: false },
            createdAt: fresh.createdAt.toISOString(),
          };
          const afterCapture = await reviewer(
            snapshot,
            u.node!.path,
            u.afterCaptureKey!,
          );
          await mongoose.connection.transaction(async (session) => {
            await fenceRun(task, session);
            const current = await ownRun(String(fresh._id), session);
            ensure(!current.cancelRequested, 409, "AGENT_CANCELLED");
            await assertSnapshot(current, session);
            current.steps[index].afterCapture = afterCapture;
            current.markModified("steps");
            await current.save({ session });
          });
        }
      }
      await withRunLock(async () => {
        const latest = await ownRun(runId);
        await applyUnit(latest, index, result, task);
      });
    };

    const pendingIndices = run.steps
      .map((s, idx) => (s.status === "succeeded" ? -1 : idx))
      .filter((idx) => idx >= 0);
    const concurrency =
      run.step === "content" ? contentStepConcurrency() : 1;

    if (concurrency > 1 && pendingIndices.length > 1) {
      let firstError: unknown = null;
      await runBounded(pendingIndices, concurrency, async (idx) => {
        if (firstError) return;
        try {
          await executeUnit(idx);
        } catch (err) {
          if (!firstError) {
            firstError = err;
            failedStepIndex = idx;
          }
        }
      });
      if (firstError) throw firstError;
    } else {
      for (const idx of pendingIndices) {
        try {
          await executeUnit(idx);
        } catch (err) {
          failedStepIndex = idx;
          throw err;
        }
      }
    }
    return { status: "done" };
  } catch (error) {
    const code =
      error instanceof AppError
        ? error.code
        : error instanceof z.ZodError
          ? "AI_OUTPUT_INVALID"
          : "AGENT_FAILED";
    if (code === "LEASE_LOST" || code === "RUN_SUPERSEDED")
      return { status: "dead", error: code };
    let outcome: AgentProcessOutcome = {
      status: "dead",
      error: code,
    };
    await mongoose.connection.transaction(async (session) => {
      await fenceRun(task, session);
      const fresh = await ownRun(runId, session);
      const index =
        failedStepIndex !== null &&
        failedStepIndex >= 0 &&
        failedStepIndex < fresh.steps.length &&
        fresh.steps[failedStepIndex].status !== "succeeded"
          ? failedStepIndex
          : fresh.steps.findIndex((u) => u.status !== "succeeded");
      const unit = index >= 0 ? fresh.steps[index] : null;
      const cancelled = fresh.cancelRequested || code === "AGENT_CANCELLED";
      // S35 acceptance fix: the platform absorbs an unknown outcome. The
      // customer's reservation is released (not charged) and the record is
      // marked for reconciliation; the unit then retries like AI_TRANSIENT
      // within its three attempts. Above AI_UNKNOWN_ABSORB_LIMIT per month the
      // job pauses until the user retries. A saved result (pendingResult) is a
      // known outcome and keeps the previous pause-and-settle behaviour.
      const unknown = code === "AI_USAGE_UNKNOWN";
      const unknownReason = unknown
        ? (usageUnknownReasonOf(error) ??
          unit?.usageUnknownReason ??
          "unrecorded")
        : undefined;
      const absorption =
        unknownReason && unit && !unit.pendingResult && unit.operationId
          ? await absorbUnknownUsage(
              "ai_tokens",
              unit.operationId,
              unknownReason,
              session,
            )
          : "none";
      const paused =
        ["QUOTA_EXCEEDED", "AI_UNCONFIGURED"].includes(code) ||
        (unknown && (absorption === "limit" || !!unit?.pendingResult));
      const retry =
        !unit?.polish &&
        !cancelled &&
        !paused &&
        [
          "AI_TRANSIENT",
          "AI_RATE_LIMIT",
          "AI_OUTPUT_INVALID",
          "AI_USAGE_UNKNOWN",
        ].includes(code) &&
        (unit?.attempts ?? 3) < 3;
      fresh.status = cancelled
        ? "cancelled"
        : paused
          ? "paused"
          : retry
            ? "queued"
            : "failed";
      fresh.active = paused || retry;
      fresh.errorCode = cancelled ? "AGENT_CANCELLED" : code;
      if (unit) {
        const elapsedMs = unit.startedAt
          ? Date.now() - new Date(unit.startedAt).getTime()
          : 0;
        const failedBlockKeys =
          code === "AI_OUTPUT_INVALID" && error instanceof z.ZodError
            ? extractFailedBlockKeys(
                error.issues.map((i) => ({
                  field: i.path.slice(1).join("."),
                })),
              )
            : [];
        fresh.steps[index] = {
          ...unit,
          status: cancelled
            ? "cancelled"
            : paused
              ? "paused"
              : retry
                ? "pending"
                : "failed",
          errorCode: fresh.errorCode,
          ...(unknownReason ? { usageUnknownReason: unknownReason } : {}),
          ...(code === "AI_OUTPUT_INVALID" || code === "TRANSLATION_UNSAFE"
            ? {
                pendingResult: undefined,
                ...(fresh.step === "design" &&
                !isCoffeeUnit(fresh, unit) &&
                unit.pageKind &&
                v.designPageOutput.safeParse(
                  normalizeNullableAxes(unit.pendingResult?.output),
                ).success
                  ? {
                      candidateCipher: encrypt(
                        JSON.stringify(
                          v.designPageOutput.parse(
                            normalizeNullableAxes(unit.pendingResult!.output),
                          ),
                        ),
                        candidatePurpose(fresh, unit),
                      ),
                    }
                  : {}),
                ...(failedBlockKeys.length > 0 && failedBlockKeys.length <= 2
                  ? { failedBlockKeys }
                  : {}),
                responseDiagnostics: unit.pendingResult?.responseDiagnostics,
                validationFeedback: unit.pendingResult?.invalidReason
                  ? [
                      {
                        path: "response",
                        code: unit.pendingResult.invalidReason,
                      },
                    ]
                  : validationFeedback(error),
                // A received, metered invalid result is a known attempt. The next
                // attempt needs a new operation ID; unresolved requests retain theirs.
                ...(unit.pendingResult ? { operationId: undefined } : {}),
              }
            : {}),
          ...(!unit.pendingResult
            ? {
                elapsedMs: (unit.elapsedMs ?? 0) + elapsedMs,
                history: [
                  ...unit.history,
                  {
                    attempt: Math.max(1, unit.attempts),
                    status: "failed",
                    tokens: 0,
                    elapsedMs,
                    errorCode: fresh.errorCode,
                  },
                ],
              }
            : {}),
        };
        if (!unit.pendingResult)
          fresh.elapsedMs = (fresh.elapsedMs ?? 0) + elapsedMs;
        fresh.markModified("steps");
      }
      await fresh.save({ session });
      if (["failed", "paused", "cancelled"].includes(fresh.status)) {
        await enqueuePipelineAdvance(
          String(fresh.siteId),
          "agent-stop:" +
            String(fresh._id) +
            ":" +
            fresh.retryGeneration +
            ":" +
            fresh.status,
          session,
        );
      }
      await AuditLog.create(
        [
          {
            action: "site.agent." + fresh.status,
            actorId: fresh.actorId,
            targetId: String(fresh._id),
          },
        ],
        { session },
      );
      outcome = {
        status: retry ? "pending" : "dead",
        error: fresh.errorCode ?? undefined,
      };
    });
    return outcome;
  }
}
