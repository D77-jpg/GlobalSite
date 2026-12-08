import { before, after, beforeEach, test, mock } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import supertest from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { assertRequest, assertResponse } from "./contract";
import { compositionPage } from "./fixtures/composition";

process.env.NODE_ENV = "test";
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.MONGOMS_VERSION ??= "7.0.14";

let mongo: MongoMemoryReplSet;
let app: unknown;
let storage: string;
let m: typeof import("../src/models");
let ctx: typeof import("../src/models/tenant-context");
let runtime: typeof import("../src/background/runtime");
let agents: typeof import("../src/services/site-agents.service");
let pipelines: typeof import("../src/services/site-pipeline.service");
let cf: typeof import("../src/services/cloudflare-pages.service");
let a: Awaited<ReturnType<typeof account>>;

const origin = "http://localhost:5173";
const password = "Fixture-" + randomBytes(20).toString("hex");

class Client {
  jar = new Map<string, string>();
  make(method: string, url: string) {
    const agent = supertest(app as Parameters<typeof supertest>[0]) as Record<
      string,
      (u: string) => supertest.Test
    >;
    return agent[method.toLowerCase()]("/api/v1" + url)
      .set("Origin", origin)
      .set("Cookie", [...this.jar].map(([k, v]) => k + "=" + v).join("; "))
      .set("X-CSRF-Token", this.jar.get("gs_csrf") ?? "");
  }
  check(r: supertest.Response, method: string, url: string) {
    assertResponse(
      method,
      url,
      r.status,
      r.body,
      r.headers["content-type"] ?? "",
    );
    for (const item of (r.headers["set-cookie"] as string[] | undefined) ?? []) {
      const [k, v] = item.split(";")[0].split("=");
      this.jar.set(k, v);
    }
    return r;
  }
  async request(
    method: string,
    url: string,
    data?: unknown,
    headers: Record<string, string> = {},
  ) {
    let r = this.make(method, url);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    if (data !== undefined) r = r.send(data as object);
    const result = await r;
    if (result.status < 300 && data !== undefined)
      assertRequest(method, url, data);
    return this.check(result, method, url);
  }
}

async function account() {
  const client = new Client();
  const email = randomUUID() + "@example.invalid";
  const reg = await client.request("POST", "/auth/register", {
    name: "Pipeline Admin",
    email,
    password,
    organizationName: "Pipeline Studio",
    locale: "en",
  });
  assert.equal(reg.status, 202);
  const mail = await client.request(
    "GET",
    "/dev/mail/" + reg.body.data.devReceipt,
  );
  const token = new URL(mail.body.data.text).searchParams.get("token");
  assert.equal(
    (await client.request("POST", "/auth/verify-email", { token })).status,
    200,
  );
  assert.equal(
    (await client.request("POST", "/auth/login", { email, password })).status,
    200,
  );
  return { client, me: (await client.request("GET", "/auth/me")).body.data };
}

const tenant = <T>(fn: () => Promise<T>) =>
  ctx.runWithTenant(a.me.organizationId, fn);

async function setRole(role: "admin" | "editor" | "viewer") {
  await tenant(() =>
    m.Membership.updateOne({ userId: a.me.user.id }, { $set: { role } }),
  );
}

const cleanMetrics = [375, 768, 1440].map((width) => ({
  width,
  overflow: false,
  brokenImages: 0,
  height: 900,
  words: 320,
  headings: ["Overview"],
  blankSections: 0,
}));

function makeDesignedPage(
  baseIndex: number,
  title: string,
  sectionDesignFrame: "gallery" | "index" | "story" | "split" | "steps" | "table" | "band" = "story",
) {
  const page = compositionPage(baseIndex);
  return {
    ...page,
    title,
    blocks: page.blocks.map((b, i) => ({
      ...b,
      design: {
        purpose: i === 0 ? "discovery" : "context",
        frame: i === 0 ? sectionDesignFrame : "story",
        ratio: "natural",
        fit: "contain",
        focus: "center",
        density: "comfortable",
      },
    })),
  };
}

function makePlanOutput(detailType: "product" | "solution", productId: string | null) {
  const detailKey = detailType === "product" ? "cnc-lathe" : "precision-machining";
  const detailPath = detailType === "product" ? "/products/cnc-lathe" : "/solutions/precision-machining";
  return {
    strategy: {
      version: "v1",
      offering: "Industrial CNC machinery and turnkey machining",
      buyingJourney: "technical-selection",
      decisionFactors: ["Spindle stability", "Repeatability"],
      navigation: [
        { label: "Equipment", nodeKeys: [detailKey] },
        { label: "Contact", nodeKeys: ["contact"] },
      ],
      productSections: ["specs", "material", "application"],
      visualPriorities: ["Clear machine profile", "Readable specifications"],
      questions: [],
    },
    nodes: [
      {
        key: "home",
        path: "/",
        type: "home",
        title: "Precision Machinery",
        parentKey: null,
        productId: null,
        brief: {
          purpose: "Introduce industrial equipment range",
          buyerQuestions: ["Which machine models are available?"],
          requiredFactTypes: [],
          sections: ["overview"],
        },
        keywords: ["cnc machinery"],
        intent: "compare",
      },
      {
        key: detailKey,
        path: detailPath,
        type: detailType,
        title: detailType === "product" ? "CNC Lathe Series" : "Precision Machining Solutions",
        parentKey: "home",
        productId: detailType === "product" ? productId : null,
        brief: {
          purpose: "Detail technical scope",
          buyerQuestions: ["What are the core machine specs?"],
          requiredFactTypes: [],
          sections: ["specs"],
        },
        keywords: ["precision machining"],
        intent: "specify",
      },
      {
        key: "contact",
        path: "/contact",
        type: "contact",
        title: "Request Engineering Quote",
        parentKey: "home",
        productId: null,
        brief: {
          purpose: "Capture B2B inquiry",
          buyerQuestions: ["How do we request a quote?"],
          requiredFactTypes: [],
          sections: ["inquiry"],
        },
        keywords: ["industrial quote"],
        intent: "buy",
      },
    ],
    keywords: [{ term: "cnc machinery", intent: "compare", cluster: "core" }],
    clusters: [{ key: "core", label: "Core", intent: "compare", keywords: ["cnc machinery"] }],
  };
}

function makeDetailPage(
  baseIndex: number,
  title: string,
  detailType: "product" | "solution",
  refs: {
    specRef?: { factId: string; revision: number };
    matRef?: { factId: string; revision: number };
    appRef?: { factId: string; revision: number };
  } = {},
) {
  const base = makeDesignedPage(baseIndex, title, baseIndex === 0 ? "table" : "story");
  if (detailType === "solution") return base;
  const copySpecs =
    "Spindle precision turning series for industrial components. For an engineering brief, identify the drawing revision and the features that affect fit. Separate nominal dimensions from the tolerances that matter to the assembly, and record any unresolved questions for technical review before comparing quotations.";
  const copyMaterial =
    "Heavy-duty rigid industrial frame. For an assembly discussion, define the boundary between purchased components and the work being requested. Identify interfaces, expected documentation and the conditions for acceptance so that the scope can be reviewed without assuming unconfirmed services.";
  const copyApp =
    "Industrial component turning workshops. For a practical evaluation, describe how the unit will be positioned, operated and maintained inside your facility. Ask which details must be confirmed through a sample review, and keep appearance references separate from measurable requirements.";
  return {
    ...base,
    blocks: [
      {
        key: "specs",
        type: "specs",
        heading: "Technical specifications",
        body: copySpecs,
        items: [],
        table: { columns: ["Parameter", "Notes"], rows: [] },
        faq: [],
        assetId: null,
        alt: "",
        refs: refs.specRef ? [refs.specRef] : [],
        design: {
          purpose: "selection",
          frame: "table",
          ratio: "natural",
          fit: "contain",
          focus: "center",
          density: "compact",
        },
      },
      {
        key: "material",
        type: "text",
        heading: "Structure and materials",
        body: copyMaterial,
        items: [],
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: refs.matRef ? [refs.matRef] : [],
        design: {
          purpose: "context",
          frame: "story",
          ratio: "natural",
          fit: "contain",
          focus: "center",
          density: "comfortable",
        },
      },
      {
        key: "application",
        type: "text",
        heading: "Application scope",
        body: copyApp,
        items: [],
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: refs.appRef ? [refs.appRef] : [],
        design: {
          purpose: "context",
          frame: "story",
          ratio: "natural",
          fit: "contain",
          focus: "center",
          density: "comfortable",
        },
      },
    ],
  };
}

async function runAdvanceTasks() {
  let count = 0;
  while (await runtime.tick("fast")) {
    count++;
    if (count > 20) break;
  }
  return count;
}

async function processAgentRun(
  runId: string,
  outputFactory: (input: Record<string, unknown>) => unknown,
  tokens = 120,
) {
  const task = await tenant(() =>
    m.Task.findOneAndUpdate(
      { "payload.runId": runId, kind: "site.agent" },
      {
        $set: {
          status: "running",
          owner: "test-worker",
          leaseUntil: new Date(Date.now() + 60000),
        },
        $inc: { fencingToken: 1, attempts: 1 },
      },
      { new: true, sort: { _id: -1 } },
    ),
  );
  assert(task, "expected pending site.agent task for " + runId);
  const outcome = await tenant(() =>
    agents.processSiteAgent(
      task as never,
      async (_system, input, operationId, save) => {
        const usage = await import("../src/services/usage.service");
        await usage.reserve("ai_tokens", 500, operationId);
        const result = { output: outputFactory(input), tokens };
        await save(result);
        await usage.settle("ai_tokens", operationId, tokens);
        return result;
      },
      async () => ({ artifactKey: randomUUID(), metrics: cleanMetrics }),
    ),
  );
  if (outcome.status !== "done") {
    const failedRun = await tenant(() => m.AgentRun.findById(runId));
    const fb = failedRun?.steps?.map((s: any) => ({
      key: s.key,
      status: s.status,
      errorCode: s.errorCode,
      validationFeedback: s.validationFeedback,
    }));
    assert.equal(outcome.status, "done", JSON.stringify({ outcome, fb }));
  }
}

async function createSiteWithProduct(extra: Record<string, unknown> = {}) {
  const prod = await a.client.request("POST", "/products", {
    sku: "SKU-" + randomUUID().slice(0, 6),
    name: "Industrial CNC Lathe",
    category: "Machinery",
    status: "active",
  });
  assert.equal(prod.status, 201);
  const productId = prod.body.data.id as string;

  const fact = await a.client.request("POST", "/facts", {
    subjectType: "organization",
    type: "company.overview",
    value: "ISO-focused machinery exporter serving industrial buyers.",
    source: { kind: "manual", label: "Company brief", quote: "Industrial machinery exporter." },
  });
  assert.equal(fact.status, 201);
  const confirmed = await a.client.request(
    "POST",
    "/facts/" + fact.body.data.id + "/confirm",
    { revision: fact.body.data.revision },
  );
  assert.equal(confirmed.status, 200);

  const specFact = (
    await a.client.request("POST", "/facts", {
      subjectType: "product",
      subjectId: productId,
      type: "product.spec",
      value: "Spindle precision turning series for industrial components.",
      source: { kind: "manual", label: "Spec sheet", quote: "Spindle precision turning." },
    })
  ).body.data;
  const specConf = (
    await a.client.request("POST", "/facts/" + specFact.id + "/confirm", {
      revision: specFact.revision,
    })
  ).body.data;
  const matFact = (
    await a.client.request("POST", "/facts", {
      subjectType: "product",
      subjectId: productId,
      type: "product.material",
      value: "Heavy-duty rigid industrial frame.",
      source: { kind: "manual", label: "Spec sheet", quote: "Heavy-duty rigid industrial frame." },
    })
  ).body.data;
  const matConf = (
    await a.client.request("POST", "/facts/" + matFact.id + "/confirm", {
      revision: matFact.revision,
    })
  ).body.data;
  const appFact = (
    await a.client.request("POST", "/facts", {
      subjectType: "product",
      subjectId: productId,
      type: "product.application",
      value: "Industrial component turning workshops.",
      source: { kind: "manual", label: "Spec sheet", quote: "Industrial component turning workshops." },
    })
  ).body.data;
  const appConf = (
    await a.client.request("POST", "/facts/" + appFact.id + "/confirm", {
      revision: appFact.revision,
    })
  ).body.data;

  const siteRes = await a.client.request("POST", "/sites", {
    name: "Apex Machinery",
    templateId: "adaptive",
    targetMarkets: ["Germany"],
    language: "en",
    brandColor: "#1f2a2e",
    logoId: null,
    productIds: [productId],
    businessBrief: "Export industrial CNC lathes to European manufacturing plants.",
    ...extra,
  });
  assert.equal(siteRes.status, 201);
  return {
    site: siteRes.body.data,
    productId,
    factId: fact.body.data.id as string,
    refs: {
      specRef: { factId: specConf.id as string, revision: specConf.revision as number },
      matRef: { factId: matConf.id as string, revision: matConf.revision as number },
      appRef: { factId: appConf.id as string, revision: appConf.revision as number },
    },
  };
}

before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "globalsite-s45-t1-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION },
  });
  await (await import("../src/db")).connectDatabase(mongo.getUri("globalsite"));
  m = await import("../src/models");
  ctx = await import("../src/models/tenant-context");
  runtime = await import("../src/background/runtime");
  agents = await import("../src/services/site-agents.service");
  pipelines = await import("../src/services/site-pipeline.service");
  cf = await import("../src/services/cloudflare-pages.service");
  app = (await import("../src/app")).createApp();
  a = await account();
  await ctx.runIdentity(() =>
    m.Organization.updateOne(
      { _id: a.me.organizationId },
      { $set: { plan: "growth" } },
    ),
  );
});

beforeEach(async () => {
  mock.restoreAll();
  await ctx.runIdentity(() => m.RateLimit.deleteMany({}));
  await tenant(async () => {
    await m.SitePipeline.deleteMany({});
    await m.Site.deleteMany({});
    await m.SitePage.deleteMany({});
    await m.SiteBlock.deleteMany({});
    await m.AgentRun.deleteMany({});
    await m.Task.deleteMany({});
  });
  await setRole("admin");
});

after(async () => {
  mock.restoreAll();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert(path.basename(storage).startsWith("globalsite-s45-t1-"));
    await fs.rm(storage, { recursive: true, force: true });
  }
});

test("S45 T1 full happy path (preview_export) + idempotency + zero duplicate billing + no AgentRun.active collision", async () => {
  const { site, productId, refs } = await createSiteWithProduct();

  // Read-only estimate before start
  const listBefore = await a.client.request("GET", "/sites/" + site.id + "/pipelines");
  assert.equal(listBefore.status, 200);
  assert.equal(listBefore.body.data.active, null);
  assert.equal(listBefore.body.data.estimate.canStart, true);
  assert.equal(listBefore.body.data.estimate.cloudflareReady, false);

  // Start pipeline with idempotency key
  const key = "pipe-start-" + randomUUID().slice(0, 12);
  const started = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true, maxPages: 8, instructions: "Keep copy concise" },
    { "Idempotency-Key": key },
  );
  assert.equal(started.status, 202);
  const pid = started.body.data.id as string;
  assert.equal(started.body.data.status, "researching");
  assert.equal(started.body.data.active, true);

  // Replay with same Idempotency-Key returns same pipeline
  const replay = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true, maxPages: 8, instructions: "Keep copy concise" },
    { "Idempotency-Key": key },
  );
  assert.equal(replay.status, 202);
  assert.equal(replay.body.data.id, pid);

  // Concurrent start with different key is rejected with 409 PIPELINE_BUSY
  const busy = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true, maxPages: 6 },
    { "Idempotency-Key": "other-key-" + randomUUID().slice(0, 12) },
  );
  assert.equal(busy.status, 409);
  assert.equal(busy.body.error.code, "PIPELINE_BUSY");

  // Verify SitePipeline NEVER occupies AgentRun.active before research queues
  assert.equal(
    await tenant(() => m.AgentRun.countDocuments({ siteId: site.id, active: true })),
    0,
  );

  // Fast lane queues research
  await runAdvanceTasks();
  let p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.researchRunId, "researchRunId should be populated");

  // Process research -> transactional Outbox enqueues advance -> waiting_plan_confirm
  await processAgentRun(p.runs.researchRunId, () => makePlanOutput("product", productId));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_plan_confirm");
  assert.equal(p.requiredRole, "admin");

  // RBAC: editor cannot confirm plan
  await setRole("editor");
  const curSite = (await a.client.request("GET", "/sites/" + site.id)).body.data;
  const editorConfirm = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/confirm-plan",
    { revision: curSite.planRevision },
  );
  assert.equal(editorConfirm.status, 403);
  await setRole("admin");

  // Admin confirms plan -> advances to designing
  const confirmed = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/confirm-plan",
    { revision: curSite.planRevision },
  );
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.data.status, "designing");

  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.designRunId, "designRunId should be populated");

  // Process design (4 units: primary-home, primary-detail, alternate-home, alternate-detail)
  await processAgentRun(p.runs.designRunId, (input) => {
    const dir = String(input.proposalKey ?? "primary");
    const kind = String(input.designPageKind ?? "home");
    const idx = dir === "primary" ? 0 : 1;
    return {
      label: dir === "primary" ? "Technical Precision" : "Gallery Flagship",
      rationale: "Distinct layout direction for engineering buyers.",
      page:
        kind === "home"
          ? makeDesignedPage(idx, dir === "primary" ? "Apex Precision Home" : "Apex Gallery Home", idx === 0 ? "table" : "gallery")
          : makeDetailPage(idx, dir === "primary" ? "CNC Lathe Technical" : "CNC Lathe Gallery", "product", refs),
    };
  });
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_design_choice");

  // Read-only previewDesign works with zero DB writes
  const previewPrimary = await a.client.request(
    "GET",
    `/sites/${site.id}/design-proposals/${p.runs.designRunId}/primary/preview?page=home`,
  );
  assert.equal(previewPrimary.status, 200);
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    0,
  );

  // Beat 1: editor chooses design -> writes 2 pilot pages + auto-queues pilot 2-page review
  await setRole("editor");
  const siteBeforeDesign = (await a.client.request("GET", "/sites/" + site.id)).body.data;
  const chosen = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/choose-design",
    { revision: siteBeforeDesign.revision, key: "primary" },
  );
  assert.equal(chosen.status, 200);
  assert.equal(chosen.body.data.status, "pilot_reviewing");
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    2,
  );

  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.pilotReviewRunId, "pilotReviewRunId should be populated");

  // Process pilot 2-page review -> waiting_pilot_approval
  await processAgentRun(p.runs.pilotReviewRunId, () => ({
    summary: "Pilot home and detail screenshots look clean.",
    findings: [],
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_pilot_approval");
  assert.equal(p.pauseCode, null);

  // RBAC: editor blocked at Beat 2 confirm-pilot
  const editorPilot = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/confirm-pilot",
    {},
  );
  assert.equal(editorPilot.status, 403);
  await setRole("admin");

  // Beat 2: admin confirms pilot (accepts review + approves pilot 2 pages + advances to generating_content)
  const pilotConfirmed = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/confirm-pilot",
    {},
  );
  assert.equal(pilotConfirmed.status, 200);
  assert.equal(pilotConfirmed.body.data.status, "generating_content");

  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.contentRunId, "contentRunId should be populated");

  // Process remaining content (contact page) -> auto-advances to reviewing_site
  await processAgentRun(p.runs.contentRunId, () => ({
    page: makeDesignedPage(0, "Contact Apex Machinery", "story"),
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "reviewing_site");
  assert(p.runs.fullReviewRunId, "fullReviewRunId should be auto-queued");

  // Process full-site review -> ready_to_launch
  await processAgentRun(p.runs.fullReviewRunId, () => ({
    summary: "Full site browser and content review complete.",
    findings: [],
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "ready_to_launch");

  // Accept full review, approve remaining contact page, and set canonicalBaseUrl (no Cloudflare)
  assert.equal(
    (await a.client.request("POST", "/agent-runs/" + p.runs.fullReviewRunId + "/accept-review", {})).status,
    200,
  );
  const pages = (await a.client.request("GET", "/sites/" + site.id + "/pages")).body.data.items;
  for (const pg of pages) {
    if (pg.status !== "approved") {
      const appr = await a.client.request("POST", "/pages/" + pg.id + "/approve", {
        revision: pg.revision,
      });
      assert.equal(appr.status, 200);
    }
  }
  const pubCfg = (await a.client.request("GET", "/sites/" + site.id + "/publishing-settings")).body.data;
  const savedPub = await a.client.request("PUT", "/sites/" + site.id + "/publishing-settings", {
    revision: pubCfg.revision,
    canonicalBaseUrl: "https://apex-machinery.example",
    accountId: null,
    projectName: null,
    productionBranch: "main",
    domain: null,
  });
  assert.equal(savedPub.status, 200);

  // Launch (unconfigured Cloudflare -> preview_export endpoint)
  const launched = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/launch",
    { confirm: true },
  );
  assert.equal(launched.status, 202);
  assert.equal(launched.body.data.status, "building");
  assert.equal(launched.body.data.launchConsent.target, "preview_export");

  // Fast lane queues site.build -> heavy lane builds static zip -> fast lane completes pipeline
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.versionId, "versionId should be populated");
  while (await runtime.tick("heavy")) {
    // runs site.build
  }
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "completed");
  assert.equal(p.active, false);
  assert.equal(p.launchOutcome, "preview_export");

  // Verify UsageRecord: zero dangling reservations, zero parent-billed records
  const records = await tenant(() => m.UsageRecord.find({}));
  assert(records.length > 0);
  assert.equal(
    records.filter((r) => r.state === "reserved").length,
    0,
    "expected zero dangling reservations",
  );
  assert.equal(
    records.filter((r) => String(r.operationId).startsWith("site.pipeline")).length,
    0,
    "parent pipeline must never bill directly",
  );
});

test("S45 T1 0-product brief-only start rule + demoMode gate + Reconciler recovery + re-consent boundaries", async () => {
  // 1. 0 products & no brief -> rejected
  const emptySite = (
    await a.client.request("POST", "/sites", {
      name: "Zero Product Co",
      templateId: "adaptive",
      targetMarkets: ["US"],
      language: "en",
      brandColor: "#12305f",
      logoId: null,
      productIds: [],
      businessBrief: "",
    })
  ).body.data;
  const startEmpty = await a.client.request(
    "POST",
    "/sites/" + emptySite.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "empty-" + randomUUID().slice(0, 10) },
  );
  assert.equal(startEmpty.status, 409);
  assert.equal(startEmpty.body.error.code, "BRIEF_OR_PRODUCTS_REQUIRED");

  // 2. 0 products + brief + demoMode=false + 0 confirmed org facts -> rejected
  await tenant(() => m.FactSheet.deleteMany({ subjectType: "organization" }));
  const briefSite = (
    await a.client.request("POST", "/sites", {
      name: "Brief Only Export",
      templateId: "adaptive",
      targetMarkets: ["US"],
      language: "en",
      brandColor: "#12305f",
      logoId: null,
      productIds: [],
      businessBrief: "Custom CNC turning and milling for overseas OEM buyers.",
    })
  ).body.data;
  const startNoFact = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "nofact-" + randomUUID().slice(0, 10) },
  );
  assert.equal(startNoFact.status, 409);
  assert.equal(startNoFact.body.error.code, "CONFIRMED_COMPANY_FACT_REQUIRED");

  // 3. Confirm 1 company fact -> 0-product brief-only start SUCCEEDS!
  const orgFact = (
    await a.client.request("POST", "/facts", {
      subjectType: "organization",
      type: "company.capability",
      value: "5-axis CNC machining workshop in Ningbo.",
      source: { kind: "manual", label: "Owner brief", quote: "5-axis CNC workshop." },
    })
  ).body.data;
  await a.client.request("POST", "/facts/" + orgFact.id + "/confirm", {
    revision: orgFact.revision,
  });

  const started = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines",
    { consent: true, maxPages: 2 },
    { "Idempotency-Key": "briefok-" + randomUUID().slice(0, 10) },
  );
  assert.equal(started.status, 202);
  const pid = started.body.data.id as string;

  // Simulate lost Outbox task (worker crash/restart): delete pending advance task, run Reconciler
  await tenant(() => m.Task.deleteMany({ kind: "site.pipeline.advance" }));
  const recovered = await pipelines.reconcileStuckPipelines({ minAgeMs: 0 });
  assert.equal(recovered, 1, "Reconciler should re-enqueue stuck pipeline");
  await runAdvanceTasks();

  let p = (await a.client.request("GET", "/sites/" + briefSite.id + "/pipelines/" + pid)).body.data;
  assert(p.runs.researchRunId, "research queued after reconciler recovery");

  // Complete research with 3 pages (exceeds maxPages=2!) -> waiting_plan_confirm
  await processAgentRun(p.runs.researchRunId, () => makePlanOutput("solution", null));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + briefSite.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_plan_confirm");

  // Confirming 3-page plan when consentScope.maxPages=2 requires explicit re-consent!
  const sNow = (await a.client.request("GET", "/sites/" + briefSite.id)).body.data;
  const noConsent = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines/" + pid + "/confirm-plan",
    { revision: sNow.planRevision },
  );
  assert.equal(noConsent.status, 409);
  assert.equal(noConsent.body.error.code, "RECONSENT_REQUIRED");

  const withConsent = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines/" + pid + "/confirm-plan",
    { revision: sNow.planRevision, consent: true },
  );
  assert.equal(withConsent.status, 200);
  assert.equal(withConsent.body.data.consentScope.maxPages, 3);

  // Turning autoImages ON mid-run triggers pause + AUTO_IMAGES_ENABLED re-consent
  const sAfter = (await a.client.request("GET", "/sites/" + briefSite.id)).body.data;
  assert.equal(
    (
      await a.client.request("PATCH", "/sites/" + briefSite.id + "/options", {
        revision: sAfter.revision,
        autoImages: true,
      })
    ).status,
    200,
  );
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + briefSite.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "paused");
  assert.equal(p.pauseCode, "AUTO_IMAGES_ENABLED");
  assert.equal(p.requiresReconsent, true);

  // Resume without consent -> 409 RECONSENT_REQUIRED; with consent: true -> resumes!
  const resumeNo = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines/" + pid + "/resume",
    {},
  );
  assert.equal(resumeNo.status, 409);
  assert.equal(resumeNo.body.error.code, "RECONSENT_REQUIRED");

  const resumeYes = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines/" + pid + "/resume",
    { consent: true },
  );
  assert.equal(resumeYes.status, 200);
  assert.equal(resumeYes.body.data.status, "designing");

  // Cancel cleans up pipeline
  const cancelled = await a.client.request(
    "POST",
    "/sites/" + briefSite.id + "/pipelines/" + pid + "/cancel",
    {},
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.status, "cancelled");
  assert.equal(cancelled.body.data.active, false);
});

test("S45 T1 Cloudflare dual-endpoint launch (RBAC editor blocked, admin build->deploy)", async () => {
  const { site, productId, refs } = await createSiteWithProduct();

  // Mock Cloudflare Pages client
  mock.method(cf.pagesClient, "uploadFiles", async () => ({ "/index.html": "abc" }));
  mock.method(cf.pagesClient, "submitDeployment", async () => ({
    id: "cf-dep-1",
    url: "https://apex-test.pages.dev",
  }));
  mock.method(cf.pagesClient, "verifyDeployment", async () => true);

  const started = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "cf-pipe-" + randomUUID().slice(0, 10) },
  );
  const pid = started.body.data.id as string;

  await runAdvanceTasks();
  let p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.researchRunId, () => makePlanOutput("product", productId));
  await runAdvanceTasks();
  const s1 = (await a.client.request("GET", "/sites/" + site.id)).body.data;
  const c1 = await a.client.request("POST", "/sites/" + site.id + "/pipelines/" + pid + "/confirm-plan", {
    revision: s1.planRevision,
  });
  assert.equal(c1.status, 200, JSON.stringify(c1.body));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.designRunId, (input) => {
    const dir = String(input.proposalKey ?? "primary");
    const kind = String(input.designPageKind ?? "home");
    const idx = dir === "primary" ? 0 : 1;
    return {
      label: dir,
      rationale: "Distinct visual direction.",
      page:
        kind === "home"
          ? makeDesignedPage(idx, dir + " Home", idx === 0 ? "table" : "gallery")
          : makeDetailPage(idx, dir + " Detail", "product", refs),
    };
  });
  await runAdvanceTasks();
  const s2 = (await a.client.request("GET", "/sites/" + site.id)).body.data;
  await a.client.request("POST", "/sites/" + site.id + "/pipelines/" + pid + "/choose-design", {
    revision: s2.revision,
    key: "primary",
  });
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.pilotReviewRunId, () => ({ summary: "ok", findings: [] }));
  await runAdvanceTasks();
  await a.client.request("POST", "/sites/" + site.id + "/pipelines/" + pid + "/confirm-pilot", {});
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.contentRunId, () => ({
    page: makeDesignedPage(0, "Contact CF Site", "story"),
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.fullReviewRunId, () => ({ summary: "ok", findings: [] }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "ready_to_launch");

  // Accept review & approve remaining pages
  await a.client.request("POST", "/agent-runs/" + p.runs.fullReviewRunId + "/accept-review", {});
  const pages = (await a.client.request("GET", "/sites/" + site.id + "/pages")).body.data.items;
  for (const pg of pages) {
    if (pg.status !== "approved") {
      await a.client.request("POST", "/pages/" + pg.id + "/approve", { revision: pg.revision });
    }
  }

  // Configure Cloudflare Pages (pages.dev, no custom domain)
  const pubCfg = (await a.client.request("GET", "/sites/" + site.id + "/publishing-settings")).body.data;
  const savedPub = await a.client.request("PUT", "/sites/" + site.id + "/publishing-settings", {
    revision: pubCfg.revision,
    canonicalBaseUrl: "https://apex-test.pages.dev",
    accountId: "a".repeat(32),
    projectName: "apex-test",
    productionBranch: "main",
    domain: null,
    token: "cf-fixture-token-1234567890",
  });
  assert.equal(savedPub.status, 200);

  // RBAC: editor cannot launch Cloudflare deploy
  await setRole("editor");
  const editorLaunch = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/launch",
    { confirm: true },
  );
  assert.equal(editorLaunch.status, 403);
  assert.equal(editorLaunch.body.error.code, "ADMIN_REQUIRED_FOR_DEPLOY");

  // Admin launches -> build -> auto deploy -> completed (deployed)
  await setRole("admin");
  const adminLaunch = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/launch",
    { confirm: true },
  );
  assert.equal(adminLaunch.status, 202);
  assert.equal(adminLaunch.body.data.launchConsent.target, "cloudflare");

  await runAdvanceTasks(); // queues build
  while (await runtime.tick("heavy")) {
    // runs site.build
  }
  await runAdvanceTasks(); // transitions building -> deploying & queues site.deploy
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "deploying");
  assert(p.runs.deploymentId, "deploymentId should be populated");

  while (await runtime.tick("heavy")) {
    // runs site.deploy
  }
  await runAdvanceTasks(); // transitions deploying -> completed
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "completed");
  assert.equal(p.active, false);
  assert.equal(p.launchOutcome, "deployed");
});

test("S45 T1 actor revocation pauses pipeline safely", async () => {
  const { site } = await createSiteWithProduct();
  const started = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "revoke-" + randomUUID().slice(0, 10) },
  );
  const pid = started.body.data.id as string;

  // Revoke membership before advance runs
  await tenant(() =>
    m.Membership.updateOne(
      { userId: a.me.user.id },
      { $set: { status: "revoked" } },
    ),
  );
  await runAdvanceTasks();

  // Restore membership so we can inspect via API
  await tenant(() =>
    m.Membership.updateOne(
      { userId: a.me.user.id },
      { $set: { status: "active" } },
    ),
  );
  const p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "paused");
  assert.equal(p.pauseCode, "ACTOR_REVOKED");
});

test("S45 T1 QUOTA_EXCEEDED and AI_USAGE_UNKNOWN pause with re-consent and S35 absorption without double billing", async () => {
  const { site, productId } = await createSiteWithProduct();
  const { AiUsageUnknownError } = await import("../src/services/ai-usage-unknown");
  const { AppError } = await import("../src/errors");

  const started = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "quota-unk-" + randomUUID().slice(0, 10) },
  );
  const pid = started.body.data.id as string;
  await runAdvanceTasks();
  let p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  const runId = p.runs.researchRunId as string;

  // Simulate QUOTA_EXCEEDED on child research run -> pipeline pauses with requiresReconsent=true
  const task1 = await tenant(() =>
    m.Task.findOneAndUpdate(
      { "payload.runId": runId, kind: "site.agent" },
      {
        $set: { status: "running", owner: "test-worker", leaseUntil: new Date(Date.now() + 60000) },
        $inc: { fencingToken: 1, attempts: 1 },
      },
      { new: true, sort: { _id: -1 } },
    ),
  );
  const resQuota = await tenant(() =>
    agents.processSiteAgent(task1 as never, async () => {
      throw new AppError(409, "QUOTA_EXCEEDED");
    }),
  );
  assert.equal(resQuota.error, "QUOTA_EXCEEDED");
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "paused");
  assert.equal(p.pauseCode, "QUOTA_EXCEEDED");
  assert.equal(p.requiresReconsent, true);
  assert.equal(p.reconsentReason, "QUOTA_OR_UNKNOWN_PAUSE");

  // Resume without consent rejected; with consent=true retries existing child run
  assert.equal(
    (await a.client.request("POST", "/sites/" + site.id + "/pipelines/" + pid + "/resume", {})).status,
    409,
  );
  const resumed1 = await a.client.request(
    "POST",
    "/sites/" + site.id + "/pipelines/" + pid + "/resume",
    { consent: true },
  );
  assert.equal(resumed1.status, 200);
  assert.equal(resumed1.body.data.status, "researching");
  assert.equal(resumed1.body.data.runs.researchRunId, runId);

  // Now simulate AI_USAGE_UNKNOWN with automatic absorb limit = 0 -> pauses with requiresReconsent=true
  const prevLimit = process.env.AI_UNKNOWN_ABSORB_LIMIT;
  process.env.AI_UNKNOWN_ABSORB_LIMIT = "0";
  try {
    const task2 = await tenant(() =>
      m.Task.findOneAndUpdate(
        { "payload.runId": runId, kind: "site.agent" },
        {
          $set: { status: "running", owner: "test-worker", leaseUntil: new Date(Date.now() + 60000) },
          $inc: { fencingToken: 1, attempts: 1 },
        },
        { new: true, sort: { _id: -1 } },
      ),
    );
    const resUnk = await tenant(() =>
      agents.processSiteAgent(task2 as never, async (_s, _i, opId) => {
        const usage = await import("../src/services/usage.service");
        await usage.reserve("ai_tokens", 500, opId);
        throw new AiUsageUnknownError("timeout");
      }),
    );
    assert.equal(resUnk.error, "AI_USAGE_UNKNOWN");
    await runAdvanceTasks();
    p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
    assert.equal(p.status, "paused");
    assert.equal(p.pauseCode, "AI_USAGE_UNKNOWN");
    assert.equal(p.requiresReconsent, true);

    // Resume with consent=true force-absorbs unknown reservation (zero customer charge) and succeeds
    const resumed2 = await a.client.request(
      "POST",
      "/sites/" + site.id + "/pipelines/" + pid + "/resume",
      { consent: true },
    );
    assert.equal(resumed2.status, 200);
    await processAgentRun(runId, () => makePlanOutput("product", productId), 90);
    await runAdvanceTasks();
    p = (await a.client.request("GET", "/sites/" + site.id + "/pipelines/" + pid)).body.data;
    assert.equal(p.status, "waiting_plan_confirm");

    // Verify S35 unknown reservation was absorbed (actual=0, state=released, absorbed=true)
    const absorbed = await tenant(() =>
      m.UsageRecord.find({ metric: "ai_tokens", absorbed: true }),
    );
    assert(absorbed.length >= 1, "expected absorbed unknown usage record");
    assert(absorbed.every((r) => r.state === "released" && r.actual === 0));
    const dangling = await tenant(() =>
      m.UsageRecord.countDocuments({ metric: "ai_tokens", state: "reserved" }),
    );
    assert.equal(dangling, 0, "zero dangling reservations after recovery");
  } finally {
    if (prevLimit === undefined) delete process.env.AI_UNKNOWN_ABSORB_LIMIT;
    else process.env.AI_UNKNOWN_ABSORB_LIMIT = prevLimit;
  }
});

test("S45 T1 demoMode 0-product start allowed but commercial approval remains blocked + retry-pilot-review", async () => {
  await tenant(() => m.FactSheet.deleteMany({ subjectType: "organization" }));
  const demoSite = (
    await a.client.request("POST", "/sites", {
      name: "Demo Brief Co",
      templateId: "adaptive",
      targetMarkets: ["US"],
      language: "en",
      brandColor: "#12305f",
      logoId: null,
      productIds: [],
      businessBrief: "Custom OEM assembly services.",
    })
  ).body.data;
  const opted = await a.client.request("PATCH", "/sites/" + demoSite.id + "/options", {
    revision: demoSite.revision,
    demoMode: true,
  });
  assert.equal(opted.status, 200);

  // Add an unconfirmed candidate fact (citable in demoMode preview, blocked from approval)
  const candFactRes = await a.client.request("POST", "/facts", {
    subjectType: "organization",
    type: "company.overview",
    value: "Demo unconfirmed capability note.",
    source: { kind: "manual", label: "Demo", quote: "Demo capability" },
  });
  assert.equal(candFactRes.status, 201);
  const candFact = candFactRes.body.data;

  // 0-product brief + demoMode=true can start!
  const started = await a.client.request(
    "POST",
    "/sites/" + demoSite.id + "/pipelines",
    { consent: true },
    { "Idempotency-Key": "demo-start-" + randomUUID().slice(0, 10) },
  );
  assert.equal(started.status, 202);
  const pid = started.body.data.id as string;

  await runAdvanceTasks();
  let p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.researchRunId, () => makePlanOutput("solution", null));
  await runAdvanceTasks();
  const s1 = (await a.client.request("GET", "/sites/" + demoSite.id)).body.data;
  await a.client.request("POST", "/sites/" + demoSite.id + "/pipelines/" + pid + "/confirm-plan", {
    revision: s1.planRevision,
  });
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  await processAgentRun(p.runs.designRunId, (input) => {
    const dir = String(input.proposalKey ?? "primary");
    const kind = String(input.designPageKind ?? "home");
    const idx = dir === "primary" ? 0 : 1;
    const base = makeDesignedPage(idx, dir + " " + kind, idx === 0 ? "table" : "gallery");
    return {
      label: dir,
      rationale: "Distinct layout direction.",
      page: {
        ...base,
        refs: [{ factId: candFact.id, revision: candFact.revision }],
      },
    };
  });
  await runAdvanceTasks();
  const s2 = (await a.client.request("GET", "/sites/" + demoSite.id)).body.data;
  await a.client.request("POST", "/sites/" + demoSite.id + "/pipelines/" + pid + "/choose-design", {
    revision: s2.revision,
    key: "primary",
  });
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  const firstPilotRunId = p.runs.pilotReviewRunId as string;

  // Pilot review finishes with an error finding -> waiting_pilot_approval with PILOT_QUALITY_BLOCKED
  await processAgentRun(firstPilotRunId, () => ({
    summary: "Found layout issue on pilot page.",
    findings: [{ blockKey: null, code: "layout", severity: "error", recommendation: "Fix heading." }],
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_pilot_approval");
  assert.equal(p.pauseCode, "PILOT_QUALITY_BLOCKED");

  // Retry ONLY pilot 2-page review -> produces clean pilot review
  const retried = await a.client.request(
    "POST",
    "/sites/" + demoSite.id + "/pipelines/" + pid + "/retry-pilot-review",
    {},
  );
  assert.equal(retried.status, 200);
  assert.equal(retried.body.data.status, "pilot_reviewing");
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  assert.notEqual(p.runs.pilotReviewRunId, firstPilotRunId);
  await processAgentRun(p.runs.pilotReviewRunId, () => ({
    summary: "Pilot review clean.",
    findings: [],
  }));
  await runAdvanceTasks();
  p = (await a.client.request("GET", "/sites/" + demoSite.id + "/pipelines/" + pid)).body.data;
  assert.equal(p.status, "waiting_pilot_approval");
  assert.equal(p.pauseCode, null);

  // Beat 2 confirm-pilot still enforces S37 DEMO_FACTS_UNCONFIRMED gate!
  const blockedConfirm = await a.client.request(
    "POST",
    "/sites/" + demoSite.id + "/pipelines/" + pid + "/confirm-pilot",
    {},
  );
  assert.equal(blockedConfirm.status, 409);
  assert.equal(blockedConfirm.body.error.code, "DEMO_FACTS_UNCONFIRMED");
});
