import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSolutionRationale,
  describeWorkbenchBlocker,
  launchEndpointCopy,
  workbenchSteps,
  type SitePipelineDto,
} from "../src/sites/workbench-state";

function samplePipeline(overrides: Partial<SitePipelineDto> = {}): SitePipelineDto {
  return {
    id: "a".repeat(24),
    siteId: "b".repeat(24),
    actorId: "c".repeat(24),
    active: true,
    status: "researching",
    phase: "prepare",
    consentScope: {
      consentedAt: "2026-12-08T00:00:00.000Z",
      consentedBy: "c".repeat(24),
      maxPages: 12,
      language: "en",
      productIdsHash: "hash",
      autoImages: false,
      demoMode: false,
      siteRevision: 1,
      covers: ["research", "design", "pilot_review", "content", "full_review"],
    },
    launchConsent: null,
    runs: {
      researchRunId: null,
      designRunId: null,
      pilotReviewRunId: null,
      contentRunId: null,
      fullReviewRunId: null,
      versionId: null,
      deploymentId: null,
    },
    selectedDirectionKey: null,
    launchOutcome: null,
    pauseCode: null,
    pauseStage: null,
    requiresReconsent: false,
    reconsentReason: null,
    requiredRole: null,
    advanceGeneration: 1,
    errorCode: null,
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:00.000Z",
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

test("workbenchSteps reflects real SitePipeline phases accurately", () => {
  const prep = workbenchSteps(samplePipeline({ status: "researching", phase: "prepare" }), null, [], "zh");
  assert.deepEqual(
    prep.map((s) => s.state),
    ["active", "pending", "pending", "pending"],
  );

  const plan = workbenchSteps(samplePipeline({ status: "waiting_plan_confirm", phase: "plan" }), null, [], "en");
  assert.deepEqual(
    plan.map((s) => s.state),
    ["done", "active", "pending", "pending"],
  );

  const sample = workbenchSteps(samplePipeline({ status: "waiting_pilot_approval", phase: "sample" }), null, [], "zh");
  assert.deepEqual(
    sample.map((s) => s.state),
    ["done", "done", "active", "pending"],
  );

  const done = workbenchSteps(
    samplePipeline({ status: "completed", phase: "launch", active: false, launchOutcome: "preview_export" }),
    null,
    [],
    "zh",
  );
  assert.deepEqual(
    done.map((s) => s.state),
    ["done", "done", "done", "done"],
  );
});

test("launchEndpointCopy cleanly distinguishes preview_export vs Cloudflare live deploy", () => {
  const preview = launchEndpointCopy(false, null, "zh");
  assert.equal(preview.mode, "preview_export");
  assert.equal(preview.requiresAdmin, false);
  assert.match(preview.completedTitle, /ZIP/);
  assert.doesNotMatch(preview.completedTitle, /确已上线/);

  const cf = launchEndpointCopy(true, null, "zh");
  assert.equal(cf.mode, "cloudflare");
  assert.equal(cf.requiresAdmin, true);
  assert.match(cf.completedTitle, /确已上线/);
});

test("describeWorkbenchBlocker surfaces RBAC role and never leaks tokens/models", () => {
  const codes = [
    "BRIEF_OR_PRODUCTS_REQUIRED",
    "CONFIRMED_COMPANY_FACT_REQUIRED",
    "RECONSENT_REQUIRED",
    "PAGE_LIMIT_EXCEEDED",
    "AUTO_IMAGES_ENABLED",
    "QUOTA_EXCEEDED",
    "AI_USAGE_UNKNOWN",
    "PILOT_QUALITY_BLOCKED",
    "DEMO_FACTS_UNCONFIRMED",
    "ADMIN_REQUIRED_FOR_DEPLOY",
    "CANONICAL_REQUIRED",
    "DOMAIN_NOT_READY",
  ];
  for (const locale of ["zh", "en"] as const) {
    for (const code of codes) {
      const b = describeWorkbenchBlocker(code, locale);
      assert.ok(b.title.length > 0);
      assert.ok(b.action.length > 0);
      assert.doesNotMatch(b.title + " " + b.action, /token|openai|gemini|claude/i);
    }
  }
  assert.equal(describeWorkbenchBlocker("ADMIN_REQUIRED_FOR_DEPLOY", "zh").requiredRole, "admin");
  assert.equal(describeWorkbenchBlocker("DEMO_FACTS_UNCONFIRMED", "en").requiredRole, "admin");
});

test("buildSolutionRationale produces deterministic rationale card with zero AI calls", () => {
  const card = buildSolutionRationale(
    {
      offering: "Precision CNC machinery",
      buyingJourney: "technical-selection",
      decisionFactors: ["Spindle accuracy", "Delivery schedule"],
    },
    {
      label: "Flagship Editorial",
      rationale: "Highlights machine silhouette and spec tables.",
      page: {
        presentation: {
          heroLayout: "panorama",
          composition: { pack: "flagship", productLayout: "rows" },
        },
      },
    },
    "zh",
  );
  assert.match(card.packLabel, /Flagship/);
  assert.match(card.buyingJourneyLabel, /工业设备/);
  assert.equal(card.rationale, "Highlights machine silhouette and spec tables.");
  assert.ok(card.highlights.includes("Spindle accuracy"));
});
