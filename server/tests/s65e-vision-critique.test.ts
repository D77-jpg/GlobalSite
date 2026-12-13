import { before, after, beforeEach, test, mock } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import dns from "node:dns/promises";
import mongoose from "mongoose";
import sharp from "sharp";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import supertest from "supertest";
import { zipSync } from "fflate";
import { assertRequest, assertResponse } from "./contract";
import type {
  AgentCaptureData,
  ReviewCapturer,
} from "../src/services/agents/types";

process.env.NODE_ENV = "test";
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
let mongo: MongoMemoryReplSet, storage: string;
let models: typeof import("../src/models");
let ctx: typeof import("../src/models/tenant-context");
let agents: typeof import("../src/services/site-agents.service");
let app: ReturnType<typeof import("../src/app").createApp>;
let org: string;
let artifactKey: string;
const jar = new Map<string, string>();
const tenant = <T>(fn: () => Promise<T>) => ctx.runWithTenant(org, fn);
const main = {
  PLATFORM_AI_BASE_URL: "https://text.example.com/v1",
  PLATFORM_AI_MODEL: "text-fixture",
  PLATFORM_AI_API_KEY: randomUUID(),
};
const visual = {
  PLATFORM_AI_VISION_BASE_URL: "https://vision.example.com/v1",
  PLATFORM_AI_VISION_API_KEY: randomUUID(),
  PLATFORM_AI_VISION_MODEL: "visual-fixture",
};
function clearProviders() {
  for (const key of [
    ...Object.keys(main),
    ...Object.keys(visual),
    "AI_ALLOWED_HOSTS",
    "AI_UNKNOWN_ABSORB_LIMIT",
    "PLATFORM_AI_OUTPUT_MODE",
    "AI_LOCAL_BASE_URL",
  ])
    delete process.env[key];
}
async function request(
  method: "get" | "post" | "put",
  route: string,
  data?: unknown,
  idempotency?: string,
) {
  const http = supertest(app);
  const client = http[method]("/api/v1" + route)
    .set("Origin", "http://localhost:5173")
    .set("Cookie", [...jar].map(([k, v]) => k + "=" + v).join("; "))
    .set("X-CSRF-Token", jar.get("gs_csrf") ?? "");
  if (idempotency) client.set("Idempotency-Key", idempotency);
  const res = await (data ? client.send(data as object) : client);
  for (const cookie of res.headers["set-cookie"] ?? []) {
    const [k, v] = cookie.split(";")[0].split("=");
    jar.set(k, v);
  }
  assertResponse(
    method.toUpperCase(),
    route,
    res.status,
    res.body,
    res.headers["content-type"] ?? "",
  );
  if (data && res.status < 300)
    assertRequest(method.toUpperCase(), route, data);
  return res;
}
before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s65e-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" },
  });
  await (await import("../src/db")).connectDatabase(mongo.getUri("globalsite"));
  models = await import("../src/models");
  ctx = await import("../src/models/tenant-context");
  agents = await import("../src/services/site-agents.service");
  app = (await import("../src/app")).createApp();
  clearProviders();
  const email = randomUUID() + "@example.invalid",
    password = "Fixture-" + randomBytes(18).toString("hex");
  const reg = await request("post", "/auth/register", {
    email,
    password,
    name: "Review Fixture",
    organizationName: "Vision Fixture",
    locale: "en",
  });
  const mail = await request("get", "/dev/mail/" + reg.body.data.devReceipt);
  await request("post", "/auth/verify-email", {
    token: new URL(mail.body.data.text).searchParams.get("token"),
  });
  await request("post", "/auth/login", { email, password });
  org = (await request("get", "/auth/me")).body.data.organizationId;
  const files: Record<string, Uint8Array> = {};
  for (const [file, width, height] of [
    ["fold", 1440, 900],
    ["1440", 1440, 5300],
    ["390", 390, 4600],
  ] as const) {
    files[file + ".jpg"] = await sharp({
      create: { width, height, channels: 3, background: "#556677" },
    })
      .jpeg()
      .toBuffer();
  }
  const { storeArtifact } = await import("../src/services/storage.service");
  artifactKey = await tenant(() =>
    storeArtifact(Buffer.from(zipSync(files)), randomUUID()),
  );
});
beforeEach(async () => {
  mock.restoreAll();
  clearProviders();
  await tenant(() =>
    models.Site.updateMany({}, { $set: { status: "archived" } }),
  );
});
after(async () => {
  mock.restoreAll();
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.ok(path.basename(storage).startsWith("gs-s65e-"));
    await fs.rm(storage, { recursive: true, force: true });
  }
});

const capture: AgentCaptureData = {
  artifactKey: "",
  metrics: [375, 768, 1440].map((width) => ({
    width,
    overflow: false,
    brokenImages: 0,
    height: 900,
    words: 80,
    headings: ["Fixture"],
    blankSections: 0,
  })),
};
const fake: ReviewCapturer = async () => ({ ...capture, artifactKey });
const card = {
  scores: {
    brand: 75,
    hero: 77,
    typography: 74,
    surfaces: 78,
    imagery: 73,
    mobile: 73,
  },
  corrections: [
    {
      dimension: "typography",
      target: "overview",
      action: "copy",
      severity: "warning",
      instruction: "Shorten the opening paragraph.",
    },
  ],
};
async function site() {
  const s = (
    await request("post", "/sites", {
      name: "Review Fixture",
      templateId: "machinery",
      targetMarkets: ["UK"],
      language: "en",
      brandColor: "#254f64",
      logoId: null,
      productIds: [],
    })
  ).body.data;
  const url = "/sites/" + s.id;
  const plan = await request("put", url + "/plan", {
    revision: s.planRevision,
    nodes: [
      {
        key: "home",
        title: "Home",
        path: "/",
        type: "home",
        parentKey: null,
        productId: null,
        keywords: ["industry"],
        intent: "source",
      },
    ],
    keywords: [],
    clusters: [],
  });
  await request("post", url + "/plan/confirm", {
    revision: plan.body.data.planRevision,
  });
  const page = (await request("post", url + "/pages", { nodeKey: "home" })).body
    .data;
  return { url: url + "/agent-runs", page };
}
const input = {
  step: "review",
  consent: true,
  pageKey: "home",
  polishConsent: true,
};
const taskFor = (id: string) =>
  tenant(() =>
    models.Task.findOneAndUpdate(
      { "payload.runId": id, kind: "site.agent" },
      {
        $set: {
          status: "running",
          owner: "vision-fixture",
          leaseUntil: new Date(Date.now() + 120000),
        },
        $inc: { fencingToken: 1, attempts: 1 },
      },
      { new: true, sort: { _id: -1 } },
    ),
  );
async function perform(id: string, reviewer?: ReviewCapturer) {
  const task = await taskFor(id);
  const result = await tenant(() =>
    agents.processSiteAgent(task, undefined, reviewer),
  );
  const dto = (await request("get", "/agent-runs/" + id)).body.data;
  return { result, dto, output: dto.steps[0].output, task };
}
function transport(answer: (task: string) => unknown) {
  Object.assign(process.env, main, visual);
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  const requests: {
    host: string;
    model: string;
    content: any;
    authenticated: boolean;
  }[] = [];
  mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      const host = new URL(url).hostname;
      const key =
        host === "vision.example.com"
          ? visual.PLATFORM_AI_VISION_API_KEY
          : main.PLATFORM_AI_API_KEY;
      requests.push({
        host,
        model: body.model,
        content: body.messages[1].content,
        authenticated:
          new Headers(options.headers).get("authorization") === "Bearer " + key,
      });
      const output = answer(body.model);
      return new Response(
        JSON.stringify({
          ...(output ? { usage: { total_tokens: 31 } } : {}),
          choices: [
            {
              message: { content: JSON.stringify(output) },
              finish_reason: "stop",
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    },
  );
  return requests;
}

test("S65-E optional vision resolves independently and never forwards the main key to another origin", async () => {
  const { platformReviewProvider } = await import(
    "../src/services/ai-provider-resolve"
  );
  assert.equal(platformReviewProvider(main), null);
  assert.equal(
    platformReviewProvider({
      ...main,
      ...visual,
      PLATFORM_AI_VISION_API_KEY: "",
    }),
    null,
  );
  assert.equal(
    platformReviewProvider({
      ...main,
      ...visual,
      PLATFORM_AI_VISION_BASE_URL: "file:///private",
    }),
    null,
  );
  const shared = platformReviewProvider({
    ...main,
    PLATFORM_AI_VISION_MODEL: "enabled",
  });
  assert.ok(shared?.apiKey() === main.PLATFORM_AI_API_KEY);
  assert.equal(
    platformReviewProvider(visual)?.baseUrl,
    visual.PLATFORM_AI_VISION_BASE_URL,
  );
});

test("S65-E six axes, strict correction targets, score threshold and local round cap", async () => {
  const { scoreVisualCritique, localPolish, polishPlan, applyTargetedEdit } =
    await import("../src/services/creative-critique.service");
  const parsed = scoreVisualCritique(card);
  assert.equal(parsed.total, 75);
  for (const mobile of [undefined, -1, 101, 1.5])
    assert.throws(() =>
      scoreVisualCritique({ ...card, scores: { ...card.scores, mobile } }),
    );
  assert.throws(() => scoreVisualCritique({ ...card, css: "*{}" }));
  assert.equal(polishPlan({ ...parsed, total: 82 }, capture).triggered, false);
  assert.equal(polishPlan({ ...parsed, total: 81 }, capture).targets.length, 1);
  const broken = {
    ...capture,
    metrics: [{ width: 390, overflow: true, brokenImages: 0 }],
  };
  assert.equal(polishPlan({ ...parsed, total: 99 }, broken).triggered, true);
  const page = (await import("./fixtures/composition")).compositionPage(0);
  page.presentation!.heroLayout = "editorial";
  const one = localPolish(page, broken, parsed, 1)!;
  assert.ok(one);
  assert.equal(localPolish(one, broken, parsed, 3), null);
  assert.equal(
    applyTargetedEdit(page, parsed, {
      edits: [{ target: null, field: "headline", text: "Changed" }],
    }),
    null,
  );
  const { prepareReviewImages } = await import(
    "../src/services/site-review.service"
  );
  assert.deepEqual(await prepareReviewImages({}), []);
});

test("S65-E HTTP rejects broad authorization and structural fallback ignores model claims without screenshots", async () => {
  const { url } = await site();
  assert.equal(
    (await request("post", url, { ...input, pageKey: undefined }, randomUUID()))
      .status,
    400,
  );
  assert.equal(
    (await request("post", url, { ...input, step: "refine" }, randomUUID()))
      .status,
    400,
  );
  Object.assign(process.env, main);
  const outbound = mock.method(globalThis, "fetch", async () => {
    throw new Error("No vision provider configured");
  });
  const queued = await request("post", url, input, randomUUID());
  const { output, result } = await perform(queued.body.data.id, fake);
  assert.equal(result.status, "done");
  assert.equal(outbound.mock.callCount(), 0);
  assert.equal(output.reviewMode, "structural");
  assert.equal(output.visualInput, false);
  assert.equal(output.requiresHumanVisualReview, true);
  assert.equal(output.aesthetics, undefined);
  assert.equal(output.polishRunId, undefined);
});

test("S65-E real isolated browser sends three bounded JPEGs, HTTP report requires successful scores, ordinary review stays read-only", async () => {
  const { url } = await site();
  const calls = transport(() => ({
    summary: "Review the hierarchy.",
    findings: [],
    aesthetics: card,
  }));
  const queued = await request(
    "post",
    url,
    { step: "review", consent: true, pageKey: "home" },
    randomUUID(),
  );
  const { result, output, dto } = await perform(queued.body.data.id);
  assert.equal(result.status, "done", JSON.stringify(result));
  assert.equal(output.reviewMode, "visual");
  assert.equal(output.visualInput, true);
  assert.equal(output.aesthetics.total, 75);
  assert.equal(output.polishRunId, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].host, "vision.example.com");
  assert.ok(calls[0].authenticated);
  const images = calls[0].content.filter((i: any) => i.type === "image_url");
  assert.equal(images.length, 3);
  let total = 0;
  for (const [index, image] of images.entries()) {
    assert.equal(image.image_url.detail, "high");
    const bytes = Buffer.from(image.image_url.url.split(",")[1], "base64");
    total += bytes.length;
    assert.ok(bytes.length <= 640 * 1024);
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, "jpeg");
    if (index === 0) assert.deepEqual([meta.width, meta.height], [1440, 900]);
    if (index === 1) assert.ok(meta.width! <= 960 && meta.height! <= 3200);
    if (index === 2) assert.equal(meta.width, 390);
  }
  assert.ok(total <= 1600 * 1024);
  assert.ok(!JSON.stringify(dto).includes("base64"));
  assert.ok(!JSON.stringify(dto).includes(visual.PLATFORM_AI_VISION_MODEL));
});

const edit = {
  edits: [
    {
      target: "overview",
      field: "body",
      text: "Contact our team to discuss your purchasing requirements.",
    },
  ],
};
async function optIn(answer: unknown) {
  const { url, page } = await site();
  const calls = transport((model) =>
    model === "visual-fixture"
      ? { summary: "Inspect the introduction.", findings: [], aesthetics: card }
      : answer,
  );
  const key = randomUUID();
  const queued = await request("post", url, input, key);
  const { result, output } = await perform(queued.body.data.id, fake);
  assert.equal(result.status, "done", JSON.stringify(result));
  assert.equal(output.reviewMode, "visual");
  assert.ok(output.polishRunId);
  const replay = await request("post", url, input, key);
  assert.equal(
    replay.body.data.steps[0].output.polishRunId,
    output.polishRunId,
  );
  return { id: output.polishRunId, page, calls };
}
test("S65-E explicit single-page consent produces one targeted edit and one fresh capture, stale fences cannot dispatch", async () => {
  const { id, calls, page } = await optIn(edit);
  let snapshots = 0;
  const task = await taskFor(id);
  const stale = await tenant(() =>
    agents.processSiteAgent({
      ...task.toObject(),
      fencingToken: task.fencingToken - 1,
    }),
  );
  assert.equal(stale.status, "dead");
  assert.equal(calls.length, 1);
  const result = await tenant(() =>
    agents.processSiteAgent(task, undefined, async (snap, path, key) => {
      assert.equal((snap as any).pages[0].blocks[0].body, edit.edits[0].text);
      snapshots++;
      return fake(snap, path, key);
    }),
  );
  assert.equal(result.status, "done", JSON.stringify(result));
  assert.equal(snapshots, 1);
  assert.equal(
    (await tenant(() => agents.processSiteAgent(task))).status,
    "done",
  );
  const dto = (await request("get", "/agent-runs/" + id)).body.data;
  assert.equal(dto.steps[0].output.polish.aiRounds, 1);
  assert.equal(dto.steps[0].output.requiresNewReview, true);
  assert.equal(dto.tokens, 31);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].host, "text.example.com");
  assert.ok(calls[1].authenticated);
  const saved = (await request("get", "/pages/" + page.id)).body.data;
  assert.equal(saved.revision, page.revision + 1);
  assert.notEqual(saved.status, "approved");
  const records = await tenant(() =>
    models.UsageRecord.find({ operationId: "site:" + id + ":polish:1" }),
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].actual, 31);
});
test("S65-E unknown polish usage is absorbed once, no retry or double charge on redelivery", async () => {
  const { id, page, calls } = await optIn(null);
  const { dto, task } = await perform(id, fake);
  assert.equal(dto.status, "failed");
  assert.equal(dto.errorCode, "AI_USAGE_UNKNOWN");
  assert.equal(dto.steps[0].usageUnknownReason, "usage_missing");
  await tenant(() => agents.processSiteAgent(task));
  const retry = await request("post", "/agent-runs/" + id + "/retry", {
    consent: true,
  });
  assert.equal(retry.status, 409);
  assert.equal(calls.length, 2);
  const records = await tenant(() =>
    models.UsageRecord.find({ operationId: "site:" + id + ":polish:1" }),
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].actual, 0);
  assert.equal(records[0].state, "released");
  assert.equal(records[0].absorbed, true);
  assert.equal(records[0].unknownReason, "usage_missing");
  assert.equal(
    (await request("get", "/pages/" + page.id)).body.data.revision,
    page.revision,
  );
});
test("S65-E retry after screenshot interruption reuses known response and settled usage", async () => {
  const { id, calls } = await optIn(edit);
  const first = await perform(id, async () => {
    throw Error("capture interrupted");
  });
  assert.equal(first.dto.status, "failed");
  assert.equal(
    (await request("post", "/agent-runs/" + id + "/retry", {})).status,
    400,
  );
  assert.equal(
    (await request("post", "/agent-runs/" + id + "/retry", { consent: true }))
      .status,
    202,
  );
  const resumed = await perform(id, fake);
  assert.equal(resumed.dto.status, "succeeded", JSON.stringify(resumed.result));
  assert.equal(calls.length, 2);
  assert.equal(resumed.dto.tokens, 31);
  assert.equal(resumed.output.polish.aiRounds, 1);
});

test("S65-E invalid scores cannot upgrade a successful text response or trigger another paid call", async () => {
  const { url } = await site();
  const calls = transport(() => ({
    summary: "Text only.",
    findings: [],
    aesthetics: { ...card, scores: { ...card.scores, brand: 101 } },
  }));
  const queued = await request("post", url, input, randomUUID());
  const { output } = await perform(queued.body.data.id, fake);
  assert.equal(output.reviewMode, "text");
  assert.equal(output.visualInput, false);
  assert.equal(output.aesthetics, undefined);
  assert.equal(output.polishRunId, undefined);
  assert.equal(output.baseline.method, "structural");
  assert.equal(calls.length, 1);
});

test("S65-E hard layout issues use two recaptured local passes, no extra AI call or approval", async () => {
  const { url, page } = await site();
  const { savePage } = await import("../src/services/sites.service");
  const { compositionPage } = await import("./fixtures/composition");
  const original = compositionPage(0);
  original.presentation!.heroLayout = "editorial";
  const user = (await request("get", "/auth/me")).body.data.user.id;
  const data = original;
  const frames = ["gallery", "index", "band", "steps", "band"] as const;
  data.blocks.forEach((block, index) => {
    block.design = {
      purpose: "discovery",
      frame: frames[index],
      ratio: "natural",
      fit: "cover",
      focus: "center",
      density: "comfortable",
    };
  });
  await tenant(() => savePage(page.id, page.revision, data, user));
  const calls = transport(() => ({
    summary: "Layout",
    findings: [],
    aesthetics: {
      scores: {
        brand: 95,
        hero: 90,
        typography: 94,
        surfaces: 91,
        imagery: 94,
        mobile: 88,
      },
      corrections: [],
    },
  }));
  const bad = {
    ...capture,
    artifactKey,
    metrics: capture.metrics.map((m) => ({ ...m, overflow: m.width === 375 })),
  };
  const queued = await request("post", url, input, randomUUID());
  const { output } = await perform(queued.body.data.id, async () => bad);
  assert.ok(output.polishRunId);
  const keys = new Set<string>();
  const child = await perform(output.polishRunId, async (_snap, _path, key) => {
    keys.add(key);
    return keys.size === 1 ? bad : { ...capture, artifactKey };
  });
  assert.equal(child.result.status, "done", JSON.stringify(child.result));
  assert.equal(keys.size, 2);
  assert.equal(child.output.polish.localRounds, 2);
  assert.equal(child.output.polish.aiRounds, 0);
  assert.deepEqual(child.output.polish.remainingHardDefects, []);
  assert.equal(calls.length, 1);
});

test("S65-E quota exhaustion pauses before targeted send and fresh consent resumes once", async () => {
  const { id, calls } = await optIn(edit);
  const { reserve, limits, settle } = await import(
    "../src/services/usage.service"
  );
  const hold = randomUUID();
  const allowed = await tenant(() => limits());
  const bucket = await tenant(() =>
    models.UsageBucket.findOne({ metric: "ai_tokens" }),
  );
  await tenant(() =>
    reserve(
      "ai_tokens",
      allowed.ai_tokens - bucket.consumed - bucket.reserved,
      hold,
    ),
  );
  const first = await perform(id, fake);
  assert.equal(first.dto.status, "paused");
  assert.equal(first.dto.errorCode, "QUOTA_EXCEEDED");
  assert.equal(calls.length, 1);
  await tenant(() => settle("ai_tokens", hold, 0));
  assert.equal(
    (await request("post", "/agent-runs/" + id + "/retry", { consent: true }))
      .status,
    202,
  );
  assert.equal((await perform(id, fake)).dto.status, "succeeded");
  assert.equal(calls.length, 2);
});

test("S65-E exhausted absorption allowance pauses and explicit reconciliation never re-sends", async () => {
  process.env.AI_UNKNOWN_ABSORB_LIMIT = "0";
  const { id, calls } = await optIn(null);
  const first = await perform(id, fake);
  assert.equal(first.dto.status, "paused");
  const usage = () =>
    tenant(() =>
      models.UsageRecord.findOne({ operationId: "site:" + id + ":polish:1" }),
    );
  assert.equal((await usage()).state, "reserved");
  assert.equal(
    (await request("post", "/agent-runs/" + id + "/retry", {})).status,
    400,
  );
  const resumed = await request("post", "/agent-runs/" + id + "/retry", {
    consent: true,
  });
  assert.equal(resumed.status, 202);
  assert.equal(resumed.body.data.errorCode, "POLISH_LIMIT");
  assert.equal((await usage()).actual, 0);
  assert.equal((await usage()).absorbedBy, "retry");
  assert.equal(calls.length, 2);
});

test("S65-E a revision change during capture blocks screenshot transmission and settles zero", async () => {
  const { url, page } = await site();
  const calls = transport(() => ({
    summary: "stale",
    findings: [],
    aesthetics: card,
  }));
  const queued = await request("post", url, input, randomUUID());
  const { result } = await perform(queued.body.data.id, async (...args) => {
    await tenant(() =>
      models.SitePage.updateOne({ _id: page.id }, { $inc: { revision: 1 } }),
    );
    return fake(...args);
  });
  assert.deepEqual(result, { status: "dead", error: "SOURCE_CHANGED" });
  assert.equal(calls.length, 0);
  const record = await tenant(() =>
    models.UsageRecord.findOne({
      operationId: "site:" + queued.body.data.id + ":0:0:1",
    }),
  );
  assert.equal(record?.actual, 0);
});

test("S65-E an intervening page edit blocks the child before reserving or dispatching", async () => {
  const { id, calls, page } = await optIn(edit);
  await tenant(() =>
    models.SitePage.updateOne({ _id: page.id }, { $inc: { revision: 1 } }),
  );
  const { result } = await perform(id, fake);
  assert.deepEqual(result, { status: "dead", error: "SOURCE_CHANGED" });
  assert.equal(calls.length, 1);
  assert.equal(
    await tenant(() =>
      models.UsageRecord.countDocuments({
        operationId: "site:" + id + ":polish:1",
      }),
    ),
    0,
  );
});
