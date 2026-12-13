import { compositionPage } from "./fixtures/composition";
import { before, after, beforeEach, test, mock } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import supertest from "supertest";

import dns from "node:dns/promises";

import { MongoMemoryReplSet } from "mongodb-memory-server";
import { assertResponse, assertRequest } from "./contract";
process.env.NODE_ENV = "test";
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.MONGOMS_VERSION ??= "7.0.14";
let mongo: MongoMemoryReplSet,
  app: any,
  storage: string,
  m: typeof import("../src/models"),
  ctx: typeof import("../src/models/tenant-context");
let a: Awaited<ReturnType<typeof account>>,
  b: Awaited<ReturnType<typeof account>>;
const origin = "http://localhost:5173",
  password = "Fixture-" + randomBytes(20).toString("hex");
class Client {
  jar = new Map<string, string>();
  make(method: string, url: string) {
    const agent = supertest(app) as any;
    return agent[method.toLowerCase()]("/api/v1" + url)
      .set("Origin", origin)
      .set("Cookie", [...this.jar].map(([k, v]) => k + "=" + v).join("; "))
      .set("X-CSRF-Token", this.jar.get("gs_csrf") ?? "");
  }
  check(r: any, method: string, url: string) {
    assertResponse(
      method,
      url,
      r.status,
      r.body,
      r.headers["content-type"] ?? "",
    );
    for (const item of r.headers["set-cookie"] ?? []) {
      const [k, v] = item.split(";")[0].split("=");
      this.jar.set(k, v);
    }
    return r;
  }
  async request(method: string, url: string, data?: unknown) {
    let r = this.make(method, url);
    if (data !== undefined) r = r.send(data);
    const result = await r;
    if (result.status < 300 && data !== undefined)
      assertRequest(method, url, data);
    return this.check(result, method, url);
  }
  async upload(
    url: string,
    bytes: Buffer,
    fileName: string,
    mime: string,
    kind?: string,
  ) {
    let r = this.make("POST", url);
    if (kind) r = r.field("kind", kind);
    return this.check(
      await r.attach("file", bytes, { filename: fileName, contentType: mime }),
      "POST",
      url,
    );
  }
}
async function account() {
  const client = new Client(),
    email = randomUUID() + "@example.invalid";
  const reg = await client.request("POST", "/auth/register", {
    name: "Catalog Fixture",
    email,
    password,
    organizationName: "Catalog Fixture",
    locale: "en",
  });
  assert.equal(reg.status, 202);
  const mail = await client.request(
      "GET",
      "/dev/mail/" + reg.body.data.devReceipt,
    ),
    token = new URL(mail.body.data.text).searchParams.get("token");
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
async function liveTask(runId: string, kind: string) {
  return tenant(() =>
    m.Task.findOneAndUpdate(
      { "payload.runId": runId, kind },
      {
        $set: {
          status: "running",
          owner: "fixture",
          leaseUntil: new Date(Date.now() + 60000),
        },
        $inc: { fencingToken: 1, attempts: 1 },
      },
      { new: true, sort: { _id: -1 } },
    ),
  );
}
async function role(value: string) {
  return tenant(() =>
    m.Membership.updateOne({ userId: a.me.user.id }, { $set: { role: value } }),
  );
}
before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "globalsite-catalog-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION },
  });
  await (await import("../src/db")).connectDatabase(mongo.getUri("globalsite"));
  m = await import("../src/models");
  ctx = await import("../src/models/tenant-context");
  app = (await import("../src/app")).createApp();
  a = await account();
  b = await account();
});
beforeEach(async () => {
  mock.restoreAll();
  await ctx.runIdentity(() => m.RateLimit.deleteMany({}));
  await role("admin");
});
after(async () => {
  mock.restoreAll();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert(path.basename(storage).startsWith("globalsite-catalog-"));
    await fs.rm(storage, { recursive: true, force: true });
  }
});

async function newSite(extra: Record<string, unknown> = {}) {
  const r = await a.client.request("POST", "/sites", {
    name: "Fixture Export",
    templateId: "machinery",
    targetMarkets: ["United States"],
    language: "en",
    brandColor: "#126a54",
    logoId: null,
    productIds: [],
    ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.data;
}
const home = {
  key: "home",
  path: "/",
  title: "Home",
  type: "home",
  parentKey: null,
  productId: null,
  keywords: ["industrial sourcing"],
  intent: "source",
};
async function planSite(site: any, nodes: any[] = [home]) {
  let r = await a.client.request("PUT", "/sites/" + site.id + "/plan", {
    revision: site.planRevision,
    nodes,
    keywords: [],
    clusters: [],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await a.client.request("POST", "/sites/" + site.id + "/plan/confirm", {
    revision: r.body.data.planRevision,
  });
  assert.equal(r.status, 200);
  return r.body.data;
}
const block = (body = "Contact our team to discuss your requirements.") => ({
  key: "overview",
  type: "text",
  heading: "About our company",
  body,
  table: null,
  faq: [],
  assetId: null,
  alt: "",
  refs: [],
});
const draft = (body?: string) => ({
  title: "Industrial solutions",
  metaDescription:
    "Explore our products and discuss your project with our team.",
  refs: [],
  blocks: [block(body)],
});
async function queue(
  site: any,
  step = "content",
  key = randomUUID(),
  extra: any = {},
) {
  const path = "/sites/" + site.id + "/agent-runs",
    data = { step, consent: true, ...extra };
  const r = await a.client
    .make("POST", path)
    .set("Idempotency-Key", key)
    .send(data);
  a.client.check(r, "POST", path);
  if (r.status < 300) assertRequest("POST", path, data);
  return r;
}
async function taskFor(id: string) {
  return liveTask(id, "site.agent");
}
async function providerFor(output: any, unitTokens = 21) {
  return async (_sys: any, _input: any, _operation: any, save: any) => {
    const result = { output, tokens: unitTokens };
    await save(result);
    return result;
  };
}
beforeEach(async () => {
  await tenant(() => m.Site.updateMany({}, { $set: { status: "archived" } }));
  await tenant(() =>
    m.AgentRun.updateMany({ kind: "site.agent" }, { $set: { active: false } }),
  );
});
test("sites isolate organizations, enforce role/plan limits and validate logo/product foreign keys", async () => {
  const site = await newSite();
  assert.equal(
    (await b.client.request("GET", "/sites/" + site.id)).status,
    404,
  );
  assert.equal(
    (
      await a.client.request("POST", "/sites", {
        name: "Second",
        templateId: "machinery",
        targetMarkets: ["UK"],
        language: "en",
        brandColor: "#123456",
        logoId: null,
        productIds: [],
      })
    ).status,
    409,
  );
  await role("viewer");
  assert.equal(
    (
      await a.client.request("PATCH", "/sites/" + site.id, {
        revision: 1,
        data: {},
      })
    ).status,
    403,
  );
  await role("admin");
  assert.equal(
    (await a.client.request("GET", "/site-templates")).body.data.length,
    4,
  );
  await assert.rejects(() => m.Site.find(), /TENANT_REQUIRED/);
  await assert.rejects(() => m.SitePage.find(), /TENANT_REQUIRED/);
  await assert.rejects(() => m.SiteBlock.find(), /TENANT_REQUIRED/);
});
test("sitemap validates paths, parent cycles and selected product scope; only admin confirms", async () => {
  const site = await newSite();
  const bad = { ...home, path: "/../admin" };
  assert.equal(
    (
      await a.client.request("PUT", "/sites/" + site.id + "/plan", {
        revision: 1,
        nodes: [bad],
        keywords: [],
        clusters: [],
      })
    ).status,
    400,
  );
  const nodes = [
    home,
    {
      ...home,
      key: "about",
      path: "/about",
      type: "about",
      parentKey: "about",
    },
  ];
  assert.equal(
    (
      await a.client.request("PUT", "/sites/" + site.id + "/plan", {
        revision: 1,
        nodes,
        keywords: [],
        clusters: [],
      })
    ).status,
    400,
  );
  const p = await a.client.request("PUT", "/sites/" + site.id + "/plan", {
    revision: 1,
    nodes: [home],
    keywords: [],
    clusters: [],
  });
  assert.equal(p.status, 200);
  await role("editor");
  assert.equal(
    (
      await a.client.request("POST", "/sites/" + site.id + "/plan/confirm", {
        revision: 2,
      })
    ).status,
    403,
  );
});
test("unsupported numbers, certifications and capacity block approval/publication; matching confirmed facts permit review", async () => {
  const site = await planSite(await newSite());
  let p = (
    await a.client.request("POST", "/sites/" + site.id + "/pages", {
      nodeKey: "home",
    })
  ).body.data;
  let data = draft(
    "Founded in 1998. Our annual capacity is 100 units. ISO 9001 certified.",
  );
  p = (
    await a.client.request("PATCH", "/pages/" + p.id, {
      revision: p.revision,
      data,
    })
  ).body.data;
  assert.equal(p.status, "blocked");
  assert(p.issues.some((i: any) => i.code === "UNSOURCED_NUMBER"));
  assert(p.issues.some((i: any) => i.code === "UNSOURCED_CERTIFICATION"));
  assert.equal(
    (
      await a.client.request("POST", "/pages/" + p.id + "/approve", {
        revision: p.revision,
      })
    ).status,
    409,
  );
  assert.equal(
    (await a.client.request("POST", "/sites/" + site.id + "/publication-check"))
      .status,
    409,
  );
  const refs: any[] = [];
  for (const [type, value, unit] of [
    ["company.founded", "1998", null],
    ["company.capacity", "100", "units"],
    ["company.certifications", "ISO 9001", null],
  ]) {
    const f = (
      await a.client.request("POST", "/facts", {
        subjectType: "organization",
        type,
        value,
        unit,
        source: { kind: "manual", quote: "Fixture " + value },
      })
    ).body.data;
    const confirmed = (
      await a.client.request("POST", "/facts/" + f.id + "/confirm", {
        revision: f.revision,
      })
    ).body.data;
    refs.push({ factId: f.id, revision: confirmed.revision });
  }
  data = { ...data, blocks: [{ ...data.blocks[0], refs }] };
  p = (
    await a.client.request("PATCH", "/pages/" + p.id, {
      revision: p.revision,
      data,
    })
  ).body.data;
  assert.equal(p.issues.length, 0);
  p = (
    await a.client.request("POST", "/pages/" + p.id + "/approve", {
      revision: p.revision,
    })
  ).body.data;
  assert.equal(p.status, "approved");
  assert.equal(
    (await a.client.request("POST", "/sites/" + site.id + "/publication-check"))
      .status,
    200,
  );
  await a.client.request("POST", "/facts/" + refs[0].factId + "/reject", {
    revision: refs[0].revision,
  });
  const changed = (await a.client.request("GET", "/pages/" + p.id)).body.data;
  assert.equal(changed.status, "blocked");
  assert.equal(
    (await a.client.request("POST", "/sites/" + site.id + "/publication-check"))
      .status,
    409,
  );
});
test("unrelated fact references cannot launder a certification; edits clear approvals and HTML preview escapes input", async () => {
  const { validatePage, renderPage } = await import(
    "../src/services/page-validation.service"
  );
  const fake = {
    id: "a".repeat(24),
    status: "confirmed",
    revision: 1,
    type: "company.founded",
    value: "9001",
    subjectType: "organization",
  };
  const data = {
    ...draft("ISO 9001 certified"),
    blocks: [
      {
        ...block("ISO 9001 certified"),
        refs: [{ factId: fake.id, revision: 1 }],
      },
    ],
  };
  assert(
    validatePage(data, [fake], { productIds: [], type: "home" }).some(
      (i) => i.code === "UNSOURCED_CERTIFICATION",
    ),
  );
  const html = renderPage(
    { ...draft("<script>alert('bad')</script>") },
    { name: '<img onerror="bad">', brandColor: "#126a54" },
  );
  assert(!html.includes("<script>"));
  assert(html.includes("&lt;script&gt;"));
  assert(html.includes("&lt;img"));
  const site = await planSite(await newSite()),
    p = (
      await a.client.request("POST", "/sites/" + site.id + "/pages", {
        nodeKey: "home",
      })
    ).body.data;
  const approved = (
    await a.client.request("POST", "/pages/" + p.id + "/approve", {
      revision: p.revision,
    })
  ).body.data;
  const edited = (
    await a.client.request("PATCH", "/pages/" + p.id, {
      revision: approved.revision,
      data: draft(),
    })
  ).body.data;
  assert.equal(edited.status, "draft");
  assert.equal(
    (await b.client.request("GET", "/pages/" + p.id + "/preview")).status,
    404,
  );
});
test("concurrent same-step triggers enqueue one run/task, and a completed replay never duplicates pages", async () => {
  const site = await planSite(await newSite());
  const responses = await Promise.all([queue(site), queue(site), queue(site)]);
  assert(
    responses.every((r) => r.status === 202),
    JSON.stringify(responses.map((r) => r.body)),
  );
  const id = responses[0].body.data.id;
  assert(responses.every((r) => r.body.data.id === id));
  assert.equal(
    await tenant(() => m.Task.countDocuments({ "payload.runId": id })),
    1,
  );
  const { processSiteAgent } = await import(
      "../src/services/site-agents.service"
    ),
    task = await taskFor(id);
  let calls = 0;
  const provider = async (_a: any, _b: any, _c: any, save: any) => {
    calls++;
    const r = { output: { page: draft() }, tokens: 20 };
    await save(r);
    return r;
  };
  assert.equal(
    (await tenant(async () => processSiteAgent(task, provider))).status,
    "done",
  );
  await tenant(async () => processSiteAgent(task, provider));
  assert.equal(calls, 1);
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    1,
  );
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + id)).body.data.status,
    "succeeded",
  );
});
test("durable step result resumes without repeating AI or data writes; transient failures retry once per attempt", async () => {
  const site = await planSite(await newSite()),
    r = await queue(site),
    id = r.body.data.id,
    task = await taskFor(id),
    { processSiteAgent } = await import("../src/services/site-agents.service"),
    { reserve } = await import("../src/services/usage.service");
  const op = "durable:" + id;
  await tenant(async () => {
    await reserve("ai_tokens", 100, op);
    const run = await m.AgentRun.findById(id);
    run.steps[0] = {
      ...run.steps[0],
      operationId: op,
      pendingResult: { output: { page: draft() }, tokens: 19 },
      attempts: 1,
    };
    run.markModified("steps");
    await run.save();
  });
  await tenant(async () =>
    processSiteAgent(task, async () => {
      assert.fail("Durable result must not call AI");
    }),
  );
  assert.equal(
    (await tenant(() => m.UsageRecord.findOne({ operationId: op })))!.actual,
    19,
  );
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    1,
  );
});
test("quota pauses the job and resumes with its frozen input; interrupted open reservations report AI_USAGE_UNKNOWN", async () => {
  const site = await planSite(await newSite()),
    r = await queue(site),
    id = r.body.data.id,
    task = await taskFor(id),
    { processSiteAgent, retryAgent } = await import(
      "../src/services/site-agents.service"
    ),
    { AppError } = await import("../src/errors");
  const outcome = await tenant(async () =>
    processSiteAgent(task, async () => {
      throw new AppError(409, "QUOTA_EXCEEDED");
    }),
  );
  assert.equal(outcome.status, "dead");
  let run = (await a.client.request("GET", "/agent-runs/" + id)).body.data;
  assert.equal(run.status, "paused");
  assert.equal(run.errorCode, "QUOTA_EXCEEDED");
  await tenant(() =>
    m.Task.updateOne({ _id: task._id }, { $set: { status: "dead" } }),
  );
  await tenant(() => retryAgent(id, a.me.user.id));
  const next = await taskFor(id);
  await tenant(async () =>
    processSiteAgent(next, await providerFor({ page: draft() })),
  );
  run = (await a.client.request("GET", "/agent-runs/" + id)).body.data;
  assert.equal(run.status, "succeeded");
  const r2 = await queue(site),
    unknownTask = await taskFor(r2.body.data.id),
    { reserve } = await import("../src/services/usage.service");
  await tenant(async () => {
    const run = await m.AgentRun.findById(r2.body.data.id);
    const op = "lost:" + run._id;
    await reserve("ai_tokens", 100, op);
    run.steps[0] = {
      ...run.steps[0],
      status: "running",
      operationId: op,
      attempts: 1,
    };
    run.markModified("steps");
    await run.save();
  });
  await tenant(async () =>
    processSiteAgent(unknownTask, async () => {
      assert.fail("Unknown outcome must never repeat");
    }),
  );
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + r2.body.data.id)).body.data
      .errorCode,
    "AI_USAGE_UNKNOWN",
  );
  assert.equal(
    (
      await a.client.request(
        "POST",
        "/agent-runs/" + r2.body.data.id + "/retry",
      )
    ).status,
    409,
  );
});
test("cancellation during a paid request records result but writes no pages; revoked actor cannot execute", async () => {
  const site = await planSite(await newSite()),
    r = await queue(site),
    id = r.body.data.id,
    task = await taskFor(id),
    { processSiteAgent, cancelAgent } = await import(
      "../src/services/site-agents.service"
    );
  await tenant(async () =>
    processSiteAgent(task, async (_a: any, _b: any, _c: any, save: any) => {
      await cancelAgent(id, a.me.user.id);
      const result = { output: { page: draft() }, tokens: 20 };
      await save(result);
      return result;
    }),
  );
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + id)).body.data.status,
    "cancelled",
  );
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    0,
  );
  const next = await queue(site),
    nextTask = await taskFor(next.body.data.id);
  await role("viewer");
  await tenant(async () =>
    processSiteAgent(nextTask, async () => {
      assert.fail("Revoked actor cannot invoke AI");
    }),
  );
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + next.body.data.id)).body
      .data.status,
    "failed",
  );
});
test("interview answers become candidate facts exactly once; research suggestions require human confirmation", async () => {
  const site = await newSite(),
    r = await queue(site, "interview"),
    id = r.body.data.id,
    task = await taskFor(id),
    { processSiteAgent } = await import("../src/services/site-agents.service");
  await tenant(async () =>
    processSiteAgent(
      task,
      await providerFor({
        questions: [
          {
            id: "year",
            type: "company.founded",
            question: "When was the company founded?",
            subjectId: null,
          },
        ],
      }),
    ),
  );
  const body = { runId: id, answers: [{ questionId: "year", answer: "1998" }] },
    url = "/sites/" + site.id + "/interview/answers",
    first = await a.client.request("POST", url, body),
    second = await a.client.request("POST", url, body);
  assert.equal(first.status, 201);
  assert.deepEqual(first.body.data.factIds, second.body.data.factIds);
  assert.equal(
    (await tenant(() => m.FactSheet.findById(first.body.data.factIds[0])))!
      .status,
    "candidate",
  );
  const research = await queue(site, "research"),
    researchTask = await taskFor(research.body.data.id);
  await tenant(async () =>
    processSiteAgent(
      researchTask,
      await providerFor({
        nodes: [home],
        keywords: [
          {
            term: "industrial sourcing",
            intent: "source",
            cluster: "industrial",
          },
        ],
        clusters: [
          {
            key: "industrial",
            label: "Industrial sourcing",
            intent: "source",
            keywords: ["industrial sourcing"],
          },
        ],
      }),
    ),
  );
  const updated = (await a.client.request("GET", "/sites/" + site.id)).body
    .data;
  assert.equal(updated.planConfirmed, false);
  assert.equal((await queue(updated)).status, 409);
});
test("FAQ lead length, product section tables, source changes and stale fences are enforced", async () => {
  const { validatePage } = await import(
    "../src/services/page-validation.service"
  );
  const data = {
    ...draft(),
    blocks: [
      {
        ...block(),
        type: "faq" as const,
        faq: [{ question: "Can you help?", answer: "Yes.", detail: "" }],
      },
    ],
  };
  const issues = validatePage(data, [], { type: "product", productIds: [] });
  assert(issues.some((i) => i.code === "FAQ_DIRECT_ANSWER_REQUIRED"));
  assert(issues.some((i) => i.code === "PRODUCT_SECTION_REQUIRED"));
  const site = await planSite(await newSite()),
    r = await queue(site),
    task = await taskFor(r.body.data.id),
    { processSiteAgent } = await import("../src/services/site-agents.service");
  await tenant(() =>
    m.Task.updateOne({ _id: task._id }, { $inc: { fencingToken: 1 } }),
  );
  await tenant(async () =>
    processSiteAgent(task, async () => {
      assert.fail("Stale worker must not call provider");
    }),
  );
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    0,
  );
});
test("provider uses configured model and meters output; no provider is a paused/manual-capable state", async (t) => {
  // Deadline assertions use the default, not a developer's local .env value.
  const savedTimeout = process.env.AI_FULL_PAGE_TIMEOUT_MS;
  delete process.env.AI_FULL_PAGE_TIMEOUT_MS;
  t.after(() => {
    if (savedTimeout !== undefined)
      process.env.AI_FULL_PAGE_TIMEOUT_MS = savedTimeout;
  });
  const { encrypt } = await import("../src/services/credential-crypto"),
    { callSiteAgent } = await import(
      "../src/services/site-agent-provider.service"
    );
  await tenant(() =>
    m.AgentAiProvider.create({
      name: "default",
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      modelName: "configured-fixture-model",
      secret: encrypt(
        "fixture-" + randomBytes(20).toString("hex"),
        "ai:" + a.me.organizationId,
      ),
    }),
  );
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  let model = "",
    expectedBudget = 32768;
  const deadlines: number[] = [];
  const seenRequests: any[] = [];
  mock.method(AbortSignal, "timeout", (ms: number) => {
    deadlines.push(ms);
    return new AbortController().signal;
  });
  mock.method(globalThis, "fetch", async (_url: any, options: any) => {
    const request = JSON.parse(options.body);
    seenRequests.push(request);
    model = request.model;
    // Full-page tasks (design/content/refine) need room for both reasoning and complete page JSON.
    assert.equal(request.max_tokens, expectedBudget);
    return new Response(
      JSON.stringify({
        usage: { total_tokens: 45 },
        choices: [{ message: { content: JSON.stringify({ page: draft() }) } }],
      }),
    );
  });
  const result = await tenant(() =>
    callSiteAgent(
      "UNIQUE_SYSTEM_PROMPT_MARKER",
      { task: "content" },
      randomUUID(),
      async () => {},
    ),
  );
  assert.equal(result.tokens, 45);
  assert.equal(model, "configured-fixture-model");
  assert.equal(seenRequests[0].messages[0].content, "UNIQUE_SYSTEM_PROMPT_MARKER");
  assert(!seenRequests[0].messages[1].content.includes("UNIQUE_SYSTEM_PROMPT_MARKER"));
  expectedBudget = 32768;
  const designOperation = randomUUID();
  const design = await tenant(() =>
    callSiteAgent(
      "Return both full proposals",
      { task: "design" },
      designOperation,
      async () => {},
    ),
  );
  assert.equal(design.tokens, 45);
  expectedBudget = 24576;
  await tenant(() =>
    callSiteAgent(
      "Review page JSON",
      { task: "review" },
      randomUUID(),
      async () => {},
    ),
  );
  // design/content/refine and review share AI_FULL_PAGE_TIMEOUT_MS.
  assert.deepEqual(deadlines, [240000, 240000, 240000]);
  const reservation = await tenant(() =>
    m.UsageRecord.findOne({
      metric: "ai_tokens",
      operationId: designOperation,
    }),
  );
  assert(reservation.amount > 32768);
  assert.equal(reservation.state, "settled");
});

test("multi-page transient retry resumes only the failed page and stale dispatch cannot affect the new attempt", async () => {
  const site = await planSite(await newSite(), [
      home,
      {
        ...home,
        key: "about",
        path: "/about",
        type: "about",
        parentKey: "home",
      },
    ]),
    r = await queue(site),
    id = r.body.data.id,
    task = await taskFor(id),
    { processSiteAgent, retryAgent } = await import(
      "../src/services/site-agents.service"
    ),
    { AppError } = await import("../src/errors");
  let calls = 0;
  const provider = async (_a: any, input: any, _c: any, save: any) => {
    calls++;
    if (input.node.key === "about" && calls === 2)
      throw new AppError(502, "AI_TRANSIENT");
    const result = { output: { page: draft() }, tokens: 20 };
    await save(result);
    return result;
  };
  assert.equal(
    (await tenant(() => processSiteAgent(task, provider))).status,
    "pending",
  );
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    1,
  );
  assert.equal(
    (await tenant(() => processSiteAgent(task, provider))).status,
    "done",
  );
  assert.equal(calls, 3);
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    2,
  );
  const next = await queue(site, "content", randomUUID(), { pageKey: "home" }),
    oldTask = await taskFor(next.body.data.id);
  await tenant(() =>
    processSiteAgent(oldTask, async () => {
      throw new AppError(409, "QUOTA_EXCEEDED");
    }),
  );
  await tenant(() => retryAgent(next.body.data.id, a.me.user.id));
  await tenant(() =>
    processSiteAgent(oldTask, async () => {
      assert.fail("Old dispatch must not call AI");
    }),
  );
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + next.body.data.id)).body
      .data.status,
    "queued",
  );
});
test("section rewrite changes only its target; current page revisions protect concurrent manual edits", async () => {
  const site = await planSite(await newSite()),
    created = (
      await a.client.request("POST", "/sites/" + site.id + "/pages", {
        nodeKey: "home",
      })
    ).body.data;
  const page = (
    await a.client.request("PATCH", "/pages/" + created.id, {
      revision: created.revision,
      data: {
        ...draft(),
        blocks: [
          block("First paragraph."),
          { ...block("Keep this paragraph."), key: "other" },
        ],
      },
    })
  ).body.data;
  const r = await queue(site, "rewrite", randomUUID(), {
      pageId: page.id,
      blockKey: "overview",
      instructions: "Make this clearer.",
    }),
    task = await taskFor(r.body.data.id),
    { processSiteAgent } = await import("../src/services/site-agents.service");
  await tenant(async () =>
    processSiteAgent(
      task,
      await providerFor({ block: block("Rewritten paragraph.") }),
    ),
  );
  let updated = (await a.client.request("GET", "/pages/" + page.id)).body.data;
  assert.equal(updated.blocks[0].body, "Rewritten paragraph.");
  assert.equal(updated.blocks[1].body, "Keep this paragraph.");
  const next = await queue(site, "rewrite", randomUUID(), {
      pageId: page.id,
      blockKey: "overview",
    }),
    nextTask = await taskFor(next.body.data.id);
  await a.client.request("PATCH", "/pages/" + page.id, {
    revision: updated.revision,
    data: {
      ...draft(),
      blocks: [
        block("Manual edit stays."),
        { ...block("Keep this paragraph."), key: "other" },
      ],
    },
  });
  await tenant(async () =>
    processSiteAgent(
      nextTask,
      await providerFor({ block: block("Must not overwrite.") }),
    ),
  );
  updated = (await a.client.request("GET", "/pages/" + page.id)).body.data;
  assert.equal(updated.blocks[0].body, "Manual edit stays.");
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + next.body.data.id)).body
      .data.errorCode,
    "SOURCE_CHANGED",
  );
});
test("real provider quota refusal pauses before HTTP", async () => {
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  const site = await planSite(await newSite()),
    r = await queue(site),
    task = await taskFor(r.body.data.id);
  const prior = await tenant(() =>
    m.UsageBucket.findOne({ metric: "ai_tokens" }),
  );
  await tenant(() =>
    m.UsageBucket.updateOne(
      { metric: "ai_tokens" },
      { $set: { consumed: 200000, reserved: 0 } },
    ),
  );
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  mock.method(globalThis, "fetch", async () => {
    assert.fail("No call after quota refusal");
  });
  await tenant(() => processSiteAgent(task));
  assert.equal(
    (await a.client.request("GET", "/agent-runs/" + r.body.data.id)).body.data
      .status,
    "paused",
  );
  await tenant(() =>
    m.UsageBucket.updateOne(
      { metric: "ai_tokens" },
      { $set: { consumed: prior!.consumed, reserved: prior!.reserved } },
    ),
  );
});

test("site logo and product references are tenant-bound; referenced assets cannot be removed", async () => {
  const sharp = (await import("sharp")).default,
    png = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "#126a54" },
    })
      .png()
      .toBuffer(),
    asset = await a.client.upload("/assets", png, "logo.png", "image/png"),
    logoId = asset.body.data.id;
  const product = (
    await a.client.request("POST", "/products", {
      name: "Logo fixture pump",
      sku: "LOGO-" + randomBytes(4).toString("hex"),
    })
  ).body.data;
  const input = {
    name: "Logo Site",
    templateId: "machinery",
    targetMarkets: ["United States"],
    language: "en",
    brandColor: "#126a54",
    logoId,
    productIds: [product.id],
  };
  assert.equal((await b.client.request("POST", "/sites", input)).status, 404);
  assert.equal((await a.client.request("POST", "/sites", input)).status, 201);
  assert.equal(
    (await a.client.request("DELETE", "/assets/" + logoId)).status,
    409,
  );
});
test("full-width numbers and spelled-out founding claims do not bypass the fact gate", async () => {
  const { validatePage } = await import(
    "../src/services/page-validation.service"
  );
  assert(
    validatePage(draft("Founded in nineteen ninety eight."), [], {
      type: "home",
      productIds: [],
    }).some((i) => i.code === "UNSOURCED_YEAR"),
  );
  assert(
    validatePage(draft("Founded in １９９８."), [], {
      type: "home",
      productIds: [],
    }).some((i) => i.code === "UNSOURCED_NUMBER"),
  );
  assert(
    !validatePage(draft("Reach our team to discuss your project."), [], {
      type: "home",
      productIds: [],
    }).some((i) => i.code === "UNSOURCED_CERTIFICATION"),
  );
});

test("confirmed sitemap path swaps retire old routes, preserve drafts and require a new review", async () => {
  let site = await planSite(await newSite(), [
    home,
    { ...home, key: "about", path: "/about", type: "about", parentKey: "home" },
    {
      ...home,
      key: "contact",
      path: "/contact",
      type: "contact",
      parentKey: "home",
    },
  ]);
  const pages: any[] = [];
  for (const nodeKey of ["about", "contact"])
    pages.push(
      (
        await a.client.request("POST", "/sites/" + site.id + "/pages", {
          nodeKey,
        })
      ).body.data,
    );
  const nodes = site.plan.nodes.map((n: any) =>
    n.key === "about"
      ? { ...n, path: "/contact" }
      : n.key === "contact"
        ? { ...n, path: "/about" }
        : n,
  );
  site = (
    await a.client.request("PUT", "/sites/" + site.id + "/plan", {
      revision: site.planRevision,
      nodes,
      keywords: [],
      clusters: [],
    })
  ).body.data;
  site = (
    await a.client.request("POST", "/sites/" + site.id + "/plan/confirm", {
      revision: site.planRevision,
    })
  ).body.data;
  for (const page of pages) {
    const current = (await a.client.request("GET", "/pages/" + page.id)).body
      .data;
    assert.equal(current.status, "blocked");
    assert(!current.path.includes("__drafts"));
    assert.equal(
      (
        await a.client.request("PATCH", "/pages/" + page.id, {
          revision: current.revision,
          data: draft(),
        })
      ).status,
      200,
    );
  }
  const current = (
    await a.client.request("GET", "/sites/" + site.id + "/pages")
  ).body.data.items;
  assert.deepEqual(current.map((p: any) => p.path).sort(), [
    "/about",
    "/contact",
  ]);
});

test("product material and nonnumeric specification rows need matching confirmed details", async () => {
  const { placeholder } = await import("../src/services/sites.service"),
    { validatePage } = await import("../src/services/page-validation.service"),
    productId = "b".repeat(24);
  const data = placeholder({ type: "product", title: "Product details" });
  data.blocks.find((b) => b.key === "material")!.body = "Steel";
  assert(
    validatePage(data, [], {
      type: "product",
      productIds: [productId],
      productId,
    }).some((i) => i.code === "UNSOURCED_DETAIL"),
  );
  const fact = {
      id: "a".repeat(24),
      revision: 2,
      status: "confirmed",
      type: "product.material",
      value: "Steel",
      subjectType: "product",
      subjectId: productId,
    },
    ref = { factId: fact.id, revision: 2 };
  data.blocks.find((b) => b.key === "material")!.refs = [ref];
  const specs = data.blocks.find((b) => b.key === "specs")!;
  specs.table!.rows = [["Material", "Steel"]];
  specs.refs = [ref];
  assert.equal(
    validatePage(data, [fact], {
      type: "product",
      productIds: [productId],
      productId,
    }).length,
    0,
  );
});

test("real provider retries metered invalid output with fresh operations and commits planning once", async () => {
  await tenant(() => m.AgentAiProvider.deleteMany({ name: "default" }));
  const { encrypt } = await import("../src/services/credential-crypto");
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  await tenant(() =>
    m.AgentAiProvider.create({
      name: "default",
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      modelName: "fixture-local-compatible",
      secret: encrypt(
        "fixture-" + randomBytes(20).toString("hex"),
        "ai:" + a.me.organizationId,
      ),
    }),
  );
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  const plan = { nodes: [home], keywords: [], clusters: [] };
  const outputs = [
    "Please clarify the website planning task.",
    JSON.stringify({ ...plan, nodes: [{ ...home, type: "unsupported" }] }),
    JSON.stringify(plan),
  ];
  let calls = 0;
  mock.method(globalThis, "fetch", async (_url: any, options: any) => {
    const body = JSON.parse(options.body);
    assert.match(body.messages[1].content, /^Execute the website task now/);
    assert(!body.messages[1].content.includes(body.messages[0].content));
    assert.match(
      body.messages[0].content,
      /Allowed node.type values: home,category,product/,
    );
    assert.match(
      body.messages[0].content,
      /Allowed intent values: learn,compare,specify,source,buy/,
    );
    assert.equal(body.model, "fixture-local-compatible");
    assert(body.messages[1].content.includes('"outputSchema"'));
    if (calls > 0)
      assert(body.messages[1].content.includes('"validationFeedback"'));
    if (calls === 2)
      assert(body.messages[1].content.includes('"nodes.0.type"'));
    return new Response(
      JSON.stringify({
        usage: { total_tokens: 23 },
        choices: [
          {
            finish_reason: calls === 0 ? "length" : "stop",
            message: { content: outputs[calls++] },
          },
        ],
      }),
    );
  });
  const site = await newSite();
  const queued = await queue(site, "research");
  const task = await taskFor(queued.body.data.id);
  for (const expected of ["pending", "pending", "done"]) {
    const result = await tenant(() => processSiteAgent(task));
    assert.equal(result.status, expected);
  }
  const run = await tenant(() => m.AgentRun.findById(queued.body.data.id));
  assert.equal(run!.status, "succeeded");
  assert.equal(run!.steps[0].attempts, 3);
  assert.equal(run!.tokens, 69);
  const records = await tenant(() =>
    m.UsageRecord.find({
      operationId: { $regex: "^site:" + run!._id + ":" },
    }),
  );
  assert.equal(records.length, 3);
  assert(records.every((r) => r.state === "settled" && r.actual === 23));
  const updated = await tenant(() => m.Site.findById(site.id));
  assert.equal(updated!.planRevision, site.planRevision + 1);
  assert.equal((await tenant(() => processSiteAgent(task))).status, "done");
  assert.equal(calls, 3);
});

test("agent prompt sends output constraints and relevant evidence without administrative metadata", async () => {
  const { unitPrompt } = await import("../src/services/site-agents.service");
  const prompt = unitPrompt(
    {
      step: "content",
      inputSnapshot: {
        site: {
          name: "Fixture",
          templateId: "packaging-bags",
          targetMarkets: ["US"],
          language: "en",
          brandColor: "#123456",
          createdAt: "private-date",
          plan: { private: true },
        },
        products: [
          {
            id: "a".repeat(24),
            name: "Cat Bed",
            assetIds: [],
            provenance: "private-provenance",
            createdAt: "private-date",
          },
        ],
        facts: [
          {
            id: "b".repeat(24),
            subjectType: "organization",
            subjectId: null,
            type: "company.name",
            value: "Fixture",
            status: "confirmed",
            revision: 1,
            reviewedBy: "private-reviewer",
            source: { private: true },
          },
        ],
        pendingTypes: [],
      },
    },
    { node: home },
  );
  const input = prompt.input as any;
  assert.equal(input.outputSchema.additionalProperties, false);
  assert.equal(
    input.outputSchema.properties.page.properties.title.maxLength,
    100,
  );
  assert.equal(input.site.plan, undefined);
  assert.equal(input.products[0].provenance, undefined);
  assert.equal(input.facts[0].reviewedBy, undefined);
  assert.equal(input.facts[0].id, "b".repeat(24));
  assert(!JSON.stringify(input).includes("private-"));
});

test("brand presentation round-trips through HTTP, blocks unsupported claims and invalidates approval", async () => {
  const site = await planSite(await newSite());
  const created = (
    await a.client.request("POST", "/sites/" + site.id + "/pages", {
      nodeKey: "home",
    })
  ).body.data;
  const presentation = {
    navigationLabel: "Home",
    headline: "Everyday cat essentials",
    summary: "Explore the collection for a home shared with cats.",
    primaryActionLabel: "Explore collection",
    inquiryHeading: "Tell us what you need to source",
    inquiryLead: "Share your chosen products and intended market.",
    visualStyle: "organic",
    heroLayout: "split",
    designNotes: "A welcoming visual direction.",
  };
  let p = (
    await a.client.request("PATCH", "/pages/" + created.id, {
      revision: created.revision,
      data: { ...draft(), presentation },
    })
  ).body.data;
  assert.deepEqual(p.presentation, presentation);
  assert.equal((await b.client.request("GET", "/pages/" + p.id)).status, 404);
  assert.equal(
    (
      await a.client.request("POST", "/pages/" + p.id + "/approve", {
        revision: p.revision,
      })
    ).status,
    200,
  );
  p = (await a.client.request("GET", "/pages/" + p.id)).body.data;
  p = (
    await a.client.request("PATCH", "/pages/" + p.id, {
      revision: p.revision,
      data: {
        ...draft(),
        presentation: {
          ...presentation,
          headline: "Made for 500 customers",
          inquiryHeading: "Confirmed specifications",
          inquiryLead: "Share your plans for 500 units.",
        },
      },
    })
  ).body.data;
  assert.equal(p.status, "blocked");
  assert(
    p.issues.some(
      (i: any) =>
        i.code === "UNSOURCED_NUMBER" && i.field === "presentation.headline",
    ),
  );
  assert(
    p.issues.some(
      (i: any) =>
        i.code === "UNSOURCED_NUMBER" && i.field === "presentation.inquiryLead",
    ),
  );
  assert(
    p.issues.some(
      (i: any) =>
        i.code === "COPY_AUDIT_LANGUAGE" && i.field === "presentation.inquiryHeading",
    ),
  );
  assert.equal(
    (
      await a.client.request("POST", "/pages/" + p.id + "/approve", {
        revision: p.revision,
      })
    ).status,
    409,
  );
  const bad = await a.client.request("PATCH", "/pages/" + p.id, {
    revision: p.revision,
    data: {
      ...draft(),
      presentation: { ...presentation, visualStyle: "url(javascript:fixture)" },
    },
  });
  assert.equal(bad.status, 400);
});
test("queued agents freeze reviewed design skills and new content uses brand presentation guidance", async () => {
  const site = await planSite(await newSite());
  const queued = await queue(site);
  const run = await tenant(() => m.AgentRun.findById(queued.body.data.id));
  assert.equal(run!.inputSnapshot.skillProfile.version, "brand-site-v4");
  const { unitPrompt } = await import("../src/services/site-agents.service");
  const prompt = unitPrompt(run, run!.steps[0]);
  assert(prompt.system.includes(run!.inputSnapshot.skillProfile.guidance));
  assert(prompt.system.includes("Do not put pipe-separated SEO titles"));
  assert("presentation" in (prompt.input as any).schema.page);
  assert.equal((prompt.input as any).task, "content");
});

test("B2B buyer profile and procurement gaps use confirmed tenant evidence only", async () => {
  const site = await newSite();
  const profile = {
    businessModel: "wholesale",
    audiences: ["Pet brands"],
    buyerNeeds: ["Compare materials"],
    primaryAction: "quote",
    referenceUrls: [],
  };
  const data = Object.fromEntries(
    [
      "name",
      "templateId",
      "targetMarkets",
      "language",
      "brandColor",
      "logoId",
      "productIds",
      "status",
    ].map((k) => [k, site[k]]),
  );
  const saved = await a.client.request("PATCH", "/sites/" + site.id, {
    revision: site.revision,
    data: { ...data, buyerProfile: profile },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data.buyerProfile, profile);
  const gaps = await a.client.request(
    "GET",
    "/sites/" + site.id + "/buyer-readiness",
  );
  assert.equal(gaps.status, 200);
  assert.equal(gaps.body.data.configured, true);
  assert.equal(gaps.body.data.canPublish, false);
  assert(gaps.body.data.gaps.some((g: any) => g.type === "company.name"));
  assert.equal(
    (await b.client.request("GET", "/sites/" + site.id + "/buyer-readiness"))
      .status,
    404,
  );
  await role("viewer");
  assert.equal(
    (
      await a.client.request("PATCH", "/sites/" + site.id, {
        revision: saved.body.data.revision,
        data: { ...data, buyerProfile: profile },
      })
    ).status,
    403,
  );
});

test("structured item claims and links cannot bypass facts or tenant asset ownership", async () => {
  const site = await planSite(await newSite());
  let page = (
    await a.client.request("POST", "/sites/" + site.id + "/pages", {
      nodeKey: "home",
    })
  ).body.data;
  const item = {
    title: "Quality information",
    body: "Serving 500 buyers",
    assetId: null,
    alt: "",
    href: null,
    refs: [],
  };
  let data = {
    ...draft(),
    blocks: [{ ...block(), type: "evidence", items: [item] }],
  };
  let r = await a.client.request("PATCH", "/pages/" + page.id, {
    revision: page.revision,
    data,
  });
  assert.equal(r.status, 200);
  page = r.body.data;
  assert(page.issues.some((i: any) => i.code === "UNSOURCED_NUMBER"));
  assert(page.issues.some((i: any) => i.code === "UNSOURCED_DETAIL"));
  r = await a.client.request("POST", "/pages/" + page.id + "/approve", {
    revision: page.revision,
  });
  assert.equal(r.status, 409);
  data = {
    ...draft(),
    blocks: [
      {
        ...block(),
        type: "features",
        items: [
          {
            ...item,
            body: "Explore the collection",
            href: "javascript:alert(1)",
          },
        ],
      },
    ],
  };
  assert.equal(
    (
      await a.client.request("PATCH", "/pages/" + page.id, {
        revision: page.revision,
        data,
      })
    ).status,
    400,
  );
  const image = await (
    await import("sharp")
  )
    .default({
      create: { width: 24, height: 24, channels: 3, background: "#dde6d9" },
    })
    .png()
    .toBuffer();
  const upload = await b.client.upload(
    "/assets",
    image,
    "fixture.png",
    "image/png",
  );
  assert.equal(upload.status, 201);
  data = {
    ...draft(),
    blocks: [
      {
        ...block(),
        type: "features",
        items: [
          {
            ...item,
            body: "Explore the collection",
            assetId: upload.body.data.id,
            alt: "Collection illustration",
          },
        ],
      },
    ],
  };
  assert.equal(
    (
      await a.client.request("PATCH", "/pages/" + page.id, {
        revision: page.revision,
        data,
      })
    ).status,
    404,
  );
});

test("review captures are private, metered once, and refine creates a new unapproved revision", async () => {
  const site = await planSite(await newSite());
  const original = (
    await a.client.request("POST", "/sites/" + site.id + "/pages", {
      nodeKey: "home",
    })
  ).body.data;
  const repeated = draft("Discuss the intended application with the engineering team.");
  repeated.blocks.push(...["process", "options"].map(key => ({ ...repeated.blocks[0], key })));
  const saved = await a.client.request("PATCH", "/pages/" + original.id, {
    revision: original.revision, data: repeated,
  });
  assert.equal(saved.status, 200);
  const page = saved.body.data;
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  const { storeArtifact } = await import("../src/services/storage.service");
  const { zipSync } = await import("fflate");
  const jpeg = await (
    await import("sharp")
  )
    .default({
      create: { width: 24, height: 24, channels: 3, background: "#dde6d9" },
    })
    .jpeg()
    .toBuffer();
  const metrics = [375, 768, 1440].map((width) => ({
    width,
    overflow: false,
    height: 900,
    words: 80,
    headings: ["Fixture"],
    brokenImages: 0,
    blankSections: 0,
  }));
  let captures = 0;
  const r = await queue(site, "review");
  assert.equal(r.status, 202);
  const task = await taskFor(r.body.data.id);
  const report = {
    summary: "Review buying clarity.",
    findings: [
      {
        blockKey: "overview",
        code: "content_thin",
        severity: "warning",
        recommendation: "Give this section a more specific purchasing purpose.",
      },
    ],
  };
  const result = await tenant(() =>
    processSiteAgent(
      task,
      async (_system, input, _op, save) => {
        assert.equal((input as any).task, "review");
        assert.equal((input as any).browser.length, 3);
        assert.ok((input as any).measuredFindings.some((f:any) => f.code === "repetition" && f.blockKey === "process"));
        const result = { output: report, tokens: 20 };
        await save(result);
        return result;
      },
      async () => {
        captures++;
        const artifactKey = await storeArtifact(
          Buffer.from(
            zipSync(
              Object.fromEntries(
                [375, 768, 1440].map((w) => [w + ".jpg", jpeg]),
              ),
            ),
          ),
          randomUUID(),
        );
        return { artifactKey, metrics };
      },
    ),
  );
  assert.equal(result.status, "done");
  assert.equal(captures, 1);
  assert.equal((await tenant(() => processSiteAgent(task))).status, "done");
  assert.equal(captures, 1);
  const run = (await a.client.request("GET", "/agent-runs/" + r.body.data.id))
    .body.data;
  assert.equal(run.steps[0].output.requiresHumanVisualReview, true);
  assert.ok(run.steps[0].output.findings.some((f:any) => f.code === "repetition" && f.blockKey === "process"));
  const shot = "/agent-runs/" + run.id + "/screenshots/home/375";
  const shotResponse = await a.client.request("GET", shot);
  assert.equal(shotResponse.status, 200);
  assert(shotResponse.headers["cache-control"].includes("no-store"));
  assert.equal((await b.client.request("GET", shot)).status, 404);
  assert.equal(
    (
      await a.client.request(
        "POST",
        "/agent-runs/" + run.id + "/accept-review",
        {},
      )
    ).status,
    200,
  );
  await role("editor");
  assert.equal(
    (
      await a.client.request(
        "POST",
        "/agent-runs/" + run.id + "/accept-review",
        {},
      )
    ).status,
    403,
  );
  await role("admin");
  const refined = await queue(site, "refine");
  assert.equal(refined.status, 202);
  const refinedTask = await taskFor(refined.body.data.id);
  assert.equal(
    (
      await tenant(() =>
        processSiteAgent(
          refinedTask,
          async (_s, input, _o, save) => {
            assert((input as any).review.findings.length);
            assert.ok((input as any).review.findings.some((f:any) => f.code === "repetition" && f.blockKey === "process"));
            const result = {
              output: {
                page: draft(
                  "Explore the range and send a purchasing brief describing your product interest and destination market.",
                ),
              },
              tokens: 25,
            };
            await save(result);
            return result;
          },
          async (_snapshot, _path, key) => {
            const artifactKey = await storeArtifact(
              Buffer.from(
                zipSync(
                  Object.fromEntries(
                    [375, 768, 1440].map((w) => [w + ".jpg", jpeg]),
                  ),
                ),
              ),
              key!,
            );
            return { artifactKey, metrics };
          },
        ),
      )
    ).status,
    "done",
  );
  const updated = (await a.client.request("GET", "/pages/" + page.id)).body
    .data;
  assert.equal(updated.revision, page.revision + 1);
  assert.notEqual(updated.status, "approved");
  const comparison = (
    await a.client.request("GET", "/agent-runs/" + refined.body.data.id)
  ).body.data.steps[0].output;
  assert.equal(comparison.requiresNewReview, true);
  assert.deepEqual(
    comparison.comparison.map((p: any) => p.phase),
    ["before", "after"],
  );
  for (const phase of ["before", "after"]) {
    const url =
      "/agent-runs/" +
      refined.body.data.id +
      "/screenshots/home/375?phase=" +
      phase;
    assert.equal((await a.client.request("GET", url)).status, 200);
    assert.equal((await b.client.request("GET", url)).status, 404);
  }

  assert.equal(
    (
      await a.client.request(
        "POST",
        "/agent-runs/" + run.id + "/accept-review",
        {},
      )
    ).status,
    409,
  );
  const stale = await queue(site, "refine");
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, "REVIEW_REQUIRED");
});

test("reference research respects robots and refuses private destinations", async () => {
  const { referenceResearch } = await import(
    "../src/services/site-reference.service"
  );
  let htmlCalls = 0;
  const results = await referenceResearch(
    ["https://public-reference.com/products"],
    async (url, kind) => {
      if (kind !== "robots") htmlCalls++;
      return {
        url,
        text:
          kind === "robots"
            ? "User-agent: *\nDisallow: /products"
            : "<h1>Products</h1>",
        status: 200,
      };
    },
  );
  assert.equal(results[0].status, "robots_disallowed");
  assert.equal(htmlCalls, 0);
  const privateResult = await referenceResearch(["https://127.0.0.1/private"]);
  assert.equal(privateResult[0].status, "unavailable");
});

test("image input is opt-in and reports actual provider transmission", async () => {
  const { callSiteAgent } = await import(
    "../src/services/site-agent-provider.service"
  );
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  let received: any;
  mock.method(globalThis, "fetch", async (_url: any, options: any) => {
    received = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        usage: { total_tokens: 20 },
        choices: [
          {
            message: {
              content: JSON.stringify({ summary: "Fixture", findings: [] }),
            },
          },
        ],
      }),
    );
  });
  const images = [
    { label: "Fixture image", data: "data:image/jpeg;base64,YWJj" },
  ];
  for (const supportsVision of [false, true]) {
    await tenant(() =>
      m.AgentAiProvider.updateOne(
        { name: "default" },
        { $set: { supportsVision, enabled: true } },
      ),
    );
    const result = await tenant(() =>
      callSiteAgent(
        "Return JSON",
        { task: "review" },
        randomUUID(),
        async () => {},
        images,
      ),
    );
    assert.equal(result.visualInput, supportsVision);
    assert.equal(received.max_tokens, 24576);
    assert.equal(Array.isArray(received.messages[1].content), supportsVision);
    if (!supportsVision)
      assert(!JSON.stringify(received).includes("data:image"));
  }
  await tenant(() =>
    callSiteAgent(
      "Return JSON",
      { task: "rewrite" },
      randomUUID(),
      async () => {},
    ),
  );
  assert.equal(received.max_tokens, 8192);
  await tenant(() =>
    m.AgentAiProvider.updateOne(
      { name: "default" },
      { $set: { supportsVision: false } },
    ),
  );
});

test("stable screenshot receipt resumes without rebuilding or reserving storage twice", async () => {
  const { captureSitePage } = await import(
    "../src/services/site-review.service"
  );
  const { storeArtifact } = await import("../src/services/storage.service");
  const { zipSync } = await import("fflate");
  const key = randomUUID(),
    metrics = [{ width: 375, overflow: false, brokenImages: 0 }];
  await tenant(async () => {
    await storeArtifact(
      Buffer.from(
        zipSync({ "report.json": Buffer.from(JSON.stringify(metrics)) }),
      ),
      key,
    );
    const before = await m.UsageBucket.findOne({ metric: "storage_bytes" });
    const snapshot = {} as any;
    assert.deepEqual(
      (await captureSitePage(snapshot, "/", key)).metrics,
      metrics,
    );
    assert.deepEqual(
      (await captureSitePage(snapshot, "/", key)).metrics,
      metrics,
    );
    const after = await m.UsageBucket.findOne({ metric: "storage_bytes" });
    assert.equal(before!.consumed, after!.consumed);
    assert.equal(before!.reserved, after!.reserved);
    assert.equal(
      await m.UsageRecord.countDocuments({ operationId: "artifact:" + key }),
      1,
    );
  });
});

test("known metered format errors retry promptly but stop after the unit attempt budget", async () => {
  // Only this file's two MongoMemoryReplSet fixture organizations exist here.
  for (const fixture of [a, b])
    await ctx.runWithTenant(fixture.me.organizationId, () =>
      m.Task.updateMany(
        { status: { $in: ["pending", "running"] } },
        { $set: { status: "dead" } },
      ),
    );
  const site = await planSite(await newSite()),
    queued = await queue(site, "content");
  const task = await tenant(() =>
    m.Task.findOne({ "payload.runId": queued.body.data.id }),
  );
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  let calls = 0;
  mock.method(globalThis, "fetch", async () => {
    calls++;
    return new Response(
      JSON.stringify({
        usage: { total_tokens: 100 },
        choices: [{ finish_reason: "length", message: { content: "" } }],
      }),
    );
  });
  const runtime = await import("../src/background/runtime");
  for (let attempt = 0; attempt < 3; attempt++) {
    await tenant(() =>
      m.Task.updateOne(
        { _id: task!._id },
        { $set: { nextAttemptAt: new Date(0) } },
      ),
    );
    await runtime.tick();
    const row = await tenant(() => m.Task.findById(task!._id));
    assert.equal(row!.status, attempt === 2 ? "dead" : "pending");
    if (attempt < 2)
      assert(new Date(row!.nextAttemptAt).getTime() - Date.now() <= 5000);
    if (attempt === 0) {
      await tenant(() =>
        m.Task.updateOne(
          { _id: task!._id, status: "pending" },
          { $set: { nextAttemptAt: new Date(Date.now() + 3600000) } },
        ),
      );
      const recovered = await runtime.claimTask(new Date(Date.now() + 5000));
      assert.equal(String(recovered!._id), String(task!._id));
      assert.equal(
        (await tenant(() => m.AgentRun.findById(queued.body.data.id)))!.steps[0]
          .attempts,
        1,
      );
      await tenant(() =>
        runtime.finishTask(recovered, "pending", "AI_OUTPUT_INVALID", 0),
      );
    }
  }
  const run = await tenant(() => m.AgentRun.findById(queued.body.data.id));
  assert.equal(calls, 3);
  assert.equal(run!.status, "failed");
  assert.equal(run!.steps[0].attempts, 3);
  assert.equal(run!.tokens, 300);
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    0,
  );
});

const proposalPage = (style = "organic", layout = "split") => ({
  ...compositionPage(0),
  presentation: {
    navigationLabel: "Home",
    headline: "Products for thoughtful buyers",
    summary: "Explore our collection and discuss your sourcing needs.",
    primaryActionLabel: "Request a quote",
    visualStyle: style,
    heroLayout: layout,
    density: "comfortable",
    designNotes: "Use product photography and a clear buying journey.",
    composition: {
      version: "v1",
      typography: style === "organic" ? "editorial" : "technical",
      palette: "clay",
      navigation: "catalogue",
      productLayout: "gallery",
    },
  },
});
const proposals = () => ({
  directions: [
    {
      key: "primary",
      label: "Product showcase",
      rationale: "Put the range and buying journey first.",
      page: proposalPage(),
    },
    {
      key: "alternate",
      label: "Editorial collection",
      rationale: "Use a compact centered composition.",
      page: proposalPage("minimal", "stacked"),
    },
  ],
});
test("design proposals run once in Worker, stay private, select atomically and enforce shared style", async () => {
  const site = await planSite(
    await newSite({
      templateId: "adaptive",
      businessBrief: "Cat supplies for wholesale buyers.",
    }),
    [
      home,
      {
        ...home,
        key: "contact",
        path: "/contact",
        title: "Contact",
        type: "contact",
      },
    ],
  );
  const rejected = await queue(site, "content");
  assert.equal(rejected.body.error.code, "DESIGN_REQUIRED");
  const response = await queue(site, "design", randomUUID(), {
    instructions: "Use larger product images",
  });
  assert.equal(response.status, 202, JSON.stringify(response.body));
  const runId = response.body.data.id;
  const { processSiteAgent, unitPrompt } = await import(
    "../src/services/site-agents.service"
  );
  const run = await tenant(() => m.AgentRun.findById(runId));
  const prompt = unitPrompt(run, run.steps[0]);
  assert.equal(
    (prompt.input as any).businessBrief,
    "Cat supplies for wholesale buyers.",
  );
  assert.match((prompt.input as any).requestedEdit, /larger product/);
  const task = await taskFor(runId);
  let calls = 0;
  const provider = async (_s: any, _i: any, _o: any, save: any) => {
    calls++;
    const output = proposals();
    const creative = {
      version: "creative-v1", conceptName: "Quiet forms",
      moodSummary: "Soft shadows and narrow captions", bespokeCss: "",
      brandMark: {
        concept: "Folded form", wordmarkCase: "original", wordmarkTracking: "normal",
        primitives: [{type: "circle", cx: 20, cy: 20, r: 12}],
      },
      tokens: {
        bgCanvas: "#f6f7f9", bgSurface: "#ffffff", bgContrast: "#101622",
        inkPrimary: "#0f172a", inkSecondary: "#475569", inkOnContrast: "#ffffff",
        accent: "#0f766e", accentInk: "#ffffff", hairline: "#ccddee",
        displayFont: "space-grotesk", bodyFont: "inter",
      },
    };
    Object.assign(output.directions[0].page.presentation, { creative });
    const result = { output, tokens: 25 };
    await save(result);
    return result;
  };
  assert.equal(
    (await tenant(() => processSiteAgent(task, provider))).status,
    "done",
  );
  await tenant(() => processSiteAgent(task, provider));
  assert.equal(calls, 1);
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    0,
  );
  const url =
    "/sites/" + site.id + "/design-proposals/" + runId + "/primary/preview";
  const preview = await a.client.request("GET", url);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.match(preview.body.data.html, /noindex/);
  assert.match(preview.body.data.html, /Products for thoughtful buyers/);
  assert.match(preview.body.data.html, /href="\/contact"/);
  assert.equal(preview.headers["cache-control"], "private, no-store");
  assert.equal((await b.client.request("GET", url)).status, 404);
  const select = "/sites/" + site.id + "/design-direction",
    input = { revision: site.revision, runId, key: "primary" };
  await role("viewer");
  assert.equal((await a.client.request("POST", select, input)).status, 403);
  await role("admin");
  const results = await Promise.all([
    a.client.request("POST", select, input),
    a.client.request("POST", select, input),
  ]);
  assert(
    results.every((r) => r.status === 200),
    JSON.stringify(results.map((r) => r.body)),
  );
  const chosen = results[0].body.data;
  assert.equal(chosen.designDirection.visualStyle, "organic");
  assert.equal(chosen.designDirection.composition.typography, "editorial");
  assert.deepEqual(chosen.designDirection.artDirection, run.inputSnapshot.genomes.primary.artDirection);
  assert.equal(chosen.designDirection.creative.brandMark.primitives[0].r, 12);
  assert.equal(chosen.designDirection.creative.lightingMood, chosen.designDirection.artDirection.lightingMood);
  assert.equal(
    await tenant(() =>
      m.AuditLog.countDocuments({
        action: "site.design.selected",
        targetId: site.id,
      }),
    ),
    1,
  );
  const homePage = (
    await a.client.request("GET", "/sites/" + site.id + "/pages")
  ).body.data.items[0];
  assert.equal(homePage.status, "draft"); // Selection never grants approval.
  assert.equal(homePage.presentation.visualStyle, "organic");
  assert.equal((await a.client.request("GET", url)).status, 200);
  const content = (await queue(chosen, "content")).body.data;
  assert(content.id);
  assert.equal(
    (
      await tenant(async () =>
        processSiteAgent(
          await taskFor(content.id),
          await providerFor({ page: proposalPage("industrial", "stacked") }),
        ),
      )
    ).status,
    "done",
  );
  const after = (await a.client.request("GET", "/pages/" + homePage.id)).body
    .data;
  assert.equal(after.presentation.visualStyle, "organic");
  assert.equal(after.revision, homePage.revision);
  const generated = (
    await a.client.request("GET", "/sites/" + site.id + "/pages")
  ).body.data.items.find((p: any) => p.nodeKey === "contact");
  assert.equal(generated.presentation.visualStyle, "organic");
  assert.deepEqual(generated.presentation.artDirection, chosen.designDirection.artDirection);
  assert.deepEqual(generated.presentation.creative, chosen.designDirection.creative);
  assert.deepEqual(
    generated.presentation.composition,
    chosen.designDirection.composition,
  );
});
test("design selection refuses stale homepage edits and proposal schema rejects identical directions", async () => {
  const { designOutput } = await import("../src/validators/sites.validator");
  const same = proposals();
  same.directions[1].page = same.directions[0].page;
  assert.equal(designOutput.safeParse(same).success, false);
  const site = await planSite(await newSite());
  const run = (await queue(site, "design")).body.data;
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  assert.equal(
    (
      await tenant(async () =>
        processSiteAgent(await taskFor(run.id), await providerFor(proposals())),
      )
    ).status,
    "done",
  );
  await a.client.request("POST", "/sites/" + site.id + "/pages", {
    nodeKey: "home",
  });
  const result = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    { revision: site.revision, runId: run.id, key: "alternate" },
  );
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, "SOURCE_CHANGED");
  assert.equal(
    (await a.client.request("GET", "/sites/" + site.id)).body.data
      .designDirection,
    undefined,
  );
});

test("new B2B Worker enforces content depth and persists distinct shared compositions through real HTTP", async () => {
  const { compositionCases, compositionPage } = await import(
    "./fixtures/composition"
  );
  const { processSiteAgent, unitPrompt } = await import(
    "../src/services/site-agents.service"
  );
  for (const [index, scenario] of compositionCases.entries()) {
    await tenant(() => m.Site.updateMany({}, { $set: { status: "archived" } }));
    const site = await planSite(
      await newSite({
        businessBrief: scenario.brief,
        buyerProfile: {
          businessModel: "manufacturer",
          audiences: ["Buying teams"],
          buyerNeeds: scenario.considerations,
          primaryAction: "quote",
          referenceUrls: [],
        },
      }),
    );
    const queued = await queue(site);
    assert.equal(queued.status, 202);
    const runId = queued.body.data.id;
    const run = await tenant(() => m.AgentRun.findById(runId));
    const prompt = unitPrompt(run, run.steps[0]);
    assert.equal((prompt.input as any).compositionBrief.patterns.length, 4);
    assert.match(prompt.system, /presentation.composition/);
    const task = await taskFor(runId);
    let calls = 0;
    const provider = async (_s: any, _i: any, _o: any, save: any) => {
      calls++;
      const page = compositionPage(index);
      if (calls === 1) page.blocks = [page.blocks[0]];
      const result = { output: { page }, tokens: 20 };
      await save(result);
      return result;
    };
    assert.equal(
      (await tenant(() => processSiteAgent(task, provider))).status,
      "pending",
    );
    const failed = await tenant(() => m.AgentRun.findById(runId));
    assert(
      failed.steps[0].validationFeedback.some((v: any) =>
        /^CONTENT_/.test(v.qualityCode ?? ""),
      ),
    );
    assert.equal(
      await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
      0,
    );
    const result = await tenant(() => processSiteAgent(task, provider));
    assert.equal(result.status, "done", JSON.stringify(result));
    assert.equal(calls, 2);
    const pages = (
      await a.client.request("GET", "/sites/" + site.id + "/pages")
    ).body.data.items;
    assert.equal(pages.length, 1);
    assert.deepEqual(
      pages[0].presentation.composition,
      compositionPage(index).presentation!.composition,
    );
    assert(!pages[0].issues.some((v: any) => /^CONTENT_/.test(v.code)));
    const preview = await a.client.request(
      "GET",
      "/pages/" + pages[0].id + "/preview",
    );
    assert.equal(preview.status, 200);
    assert.match(
      preview.body.data.html,
      new RegExp("products-" + scenario.productLayout),
    );
    assert.match(
      preview.body.data.html,
      new RegExp("composition-hero-" + scenario.hero),
    );
    assert.equal(
      (await b.client.request("GET", "/pages/" + pages[0].id)).status,
      404,
    );
  }
});

test("new B2B design rejects palette-only alternatives and requires a shared rendering contract", async () => {
  const site = await planSite(
    await newSite({
      buyerProfile: {
        businessModel: "private_label",
        audiences: ["Brand teams"],
        buyerNeeds: [],
        primaryAction: "quote",
        referenceUrls: [],
      },
    }),
  );
  const response = await queue(site, "design");
  assert.equal(response.status, 202);
  const id = response.body.data.id,
    task = await taskFor(id);
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  let calls = 0;
  const provider = async (_s: any, _i: any, _o: any, save: any) => {
    calls++;
    const primary = compositionPage(0),
      alternate = compositionPage(calls === 1 ? 0 : 3);
    if (calls === 1) alternate.presentation!.composition!.palette = "clay";
    const output = {
      directions: [
        {
          key: "primary",
          label: "Engineering index",
          rationale: "Make selection requirements visible.",
          page: primary,
        },
        {
          key: "alternate",
          label: "Material publication",
          rationale: "Use editorial structure and product photography.",
          page: alternate,
        },
      ],
    };
    const result = { output, tokens: 20 };
    await save(result);
    return result;
  };
  assert.equal(
    (await tenant(() => processSiteAgent(task, provider))).status,
    "pending",
  );
  const failed = await tenant(() => m.AgentRun.findById(id));
  assert(
    failed.steps[0].validationFeedback.some(
      (v: any) => v.qualityCode === "CONTENT_DIRECTIONS_REQUIRED",
    ),
  );
  assert.equal(
    (await tenant(() => processSiteAgent(task, provider))).status,
    "done",
  );
  const fresh = (await a.client.request("GET", "/sites/" + site.id)).body.data;
  const chosen = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    { revision: fresh.revision, runId: id, key: "primary" },
  );
  assert.equal(chosen.status, 200);
  const pages = (await a.client.request("GET", "/sites/" + site.id + "/pages"))
    .body.data.items;
  const edited = compositionPage(0);
  delete edited.presentation!.composition;
  const saved = await a.client.request("PATCH", "/pages/" + pages[0].id, {
    revision: pages[0].revision,
    data: edited,
  });
  assert.equal(saved.status, 200);
  assert(
    saved.body.data.issues.some(
      (v: any) => v.code === "CONTENT_DESIGN_REQUIRED",
    ),
  );
});

test("business strategy pairs home/detail atomically, isolates previews and blocks expansion until pilot review", async () => {
  const strategy = {
    version: "v1",
    offering: "Artwork selection for interior projects",
    buyingJourney: "visual-selection",
    decisionFactors: ["Composition", "Placement"],
    navigation: [
      { label: "Art for Interiors", nodeKeys: ["interiors"] },
      { label: "Contact", nodeKeys: ["contact"] },
    ],
    productSections: ["specs"],
    visualPriorities: ["Artwork shape", "Room context"],
    questions: ["Which dimensions are confirmed?"],
  };
  let site = await newSite({ templateId: "adaptive" });
  const response = await a.client.request(
    "PUT",
    "/sites/" + site.id + "/plan",
    {
      revision: site.planRevision,
      strategy,
      nodes: [
        home,
        {
          ...home,
          key: "interiors",
          path: "/interiors",
          title: "Art for Interiors",
          type: "solution",
        },
        {
          ...home,
          key: "contact",
          path: "/contact",
          title: "Contact",
          type: "contact",
        },
      ],
      keywords: [],
      clusters: [],
    },
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  site = (
    await a.client.request("POST", "/sites/" + site.id + "/plan/confirm", {
      revision: response.body.data.planRevision,
    })
  ).body.data;
  assert.equal(site.plan.strategy.buyingJourney, "visual-selection");
  let queued = await queue(site, "design");
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  const data: any = proposals();
  for (const [i, d] of data.directions.entries()) {
    for (const b of d.page.blocks)
      b.design = {
        purpose: "selection",
        frame:
          b.type === "product-grid"
            ? i
              ? "gallery"
              : "index"
            : b.type === "process"
              ? "steps"
              : "band",
        ratio: "natural",
        fit: "contain",
        focus: "center",
        density: "compact",
      };
    d.detail = { nodeKey: "interiors", page: structuredClone(d.page) };
  }
  const task = await taskFor(queued.body.data.id);
  data.directions[0].page.blocks.find(
    (b: any) => b.type === "features",
  ).design.frame = "gallery";
  const invalid = structuredClone(data);
  // FAQ and claim repair remove unsupported sentences from bodies, items and
  // tables. Headings are never rewritten, so an unsupported number there must
  // still fail validation and preserve the encrypted candidate.
  const unsupportedClaim = "Processing capacity of 18 units";
  invalid.directions[0].page.blocks.push({
    ...invalid.directions[0].page.blocks[0],
    key: "capacity",
    type: "text",
    heading: unsupportedClaim,
    body: "Ask our team about processing options for your project.",
    items: [],
    faq: [],
    design: {
      purpose: "context",
      frame: "band",
      ratio: "natural",
      fit: "contain",
      focus: "center",
      density: "compact",
    },
  });
  const directionProvider =
    (data: any) =>
    async (_system: any, input: any, _operation: any, save: any) => {
      const result = {
        output: input.designPageKind
          ? (() => {
              const d = data.directions.find(
                (d: any) => d.key === input.proposalKey,
              );
              return {
                label: d.label,
                rationale: d.rationale,
                page: input.designPageKind === "home" ? d.page : d.detail.page,
              };
            })()
          : {
              proposal: data.directions.find(
                (d: any) => d.key === input.proposalKey,
              ),
            },
        tokens: 25,
      };
      await save(result);
      return result;
    };
  assert.equal(
    (
      await tenant(async () =>
        processSiteAgent(task, directionProvider(invalid)),
      )
    ).status,
    "pending",
  );
  const rejected = await tenant(() => m.AgentRun.findById(queued.body.data.id));
  assert.equal(typeof rejected!.steps[0].candidateCipher, "object");
  assert(
    !JSON.stringify(rejected!.steps[0].candidateCipher).includes(unsupportedClaim),
  );
  assert(
    !JSON.stringify(
      (await a.client.request("GET", "/agent-runs/" + queued.body.data.id))
        .body,
    ).includes(unsupportedClaim),
  );

  assert(
    rejected!.steps[0].validationFeedback.some(
      (f: any) => f.qualityCode === "CONTENT_UNSOURCED_NUMBER",
    ),
  );

  const { AppError } = await import("../src/errors");
  let primaryCalls = 0,
    alternateCalls = 0;
  const resumableProvider = async (
    system: any,
    input: any,
    operation: any,
    save: any,
  ) => {
    if (input.candidateToRepair) {
      const stored = await m.AgentRun.findById(queued.body.data.id);
      assert(!stored!.steps.some((u: any) => u.draftCandidate));
      assert(!JSON.stringify(stored).includes(unsupportedClaim));
    }
    if (input.proposalKey === "primary") primaryCalls++;
    else if (++alternateCalls === 1) throw new AppError(502, "AI_TRANSIENT");
    return directionProvider(data)(system, input, operation, save);
  };
  assert.equal(
    (await tenant(() => processSiteAgent(task, resumableProvider))).status,
    "pending",
  );
  const partial = await tenant(() => m.AgentRun.findById(queued.body.data.id));
  assert.equal(partial!.steps[0].status, "succeeded");
  // Exhaust only the failed direction, then explicitly create a new design task
  // that reuses the paid, completed primary result without rewriting old history.
  for (const expected of ["pending", "dead"]) {
    assert.equal(
      (
        await tenant(async () =>
          processSiteAgent(task, await providerFor({ proposal: null })),
        )
      ).status,
      expected,
    );
  }
  const sourceId = queued.body.data.id;
  const exhausted = await tenant(() => m.AgentRun.findById(sourceId));
  assert.equal(exhausted!.status, "failed");
  assert.equal(
    exhausted!.steps.find((u: any) => u.key === "alternate-home").attempts,
    3,
  );
  queued = await queue(site, "design", randomUUID(), { reuseRunId: sourceId });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  assert.equal(queued.body.data.steps[0].status, "succeeded");
  const remainingTask = await taskFor(queued.body.data.id);
  assert.equal(
    (
      await tenant(() =>
        processSiteAgent(
          remainingTask,
          async (system, input: any, operation, save) => {
            assert.equal(input.proposalKey, "alternate");
            alternateCalls++;
            return directionProvider(data)(system, input, operation, save);
          },
        ),
      )
    ).status,
    "done",
  );
  assert.equal(primaryCalls, 2);
  assert.equal(alternateCalls, 3);
  assert.equal(
    (await tenant(() => m.AgentRun.findById(sourceId)))!.steps.find(
      (u: any) => u.key === "alternate-home",
    ).attempts,
    3,
  );
  const complete = (
    await a.client.request("GET", "/agent-runs/" + queued.body.data.id)
  ).body.data;
  assert.equal(complete.steps[0].output.directions.length, 2);
  assert.equal(
    complete.steps[0].output.directions[0].page.blocks.find(
      (b: any) => b.type === "features",
    ).design.frame,
    "index",
  );

  const preview =
    "/sites/" +
    site.id +
    "/design-proposals/" +
    queued.body.data.id +
    "/primary/preview?page=detail";
  assert.equal((await a.client.request("GET", preview)).status, 200);
  assert.equal((await b.client.request("GET", preview)).status, 404);
  const selected = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    { revision: site.revision, runId: queued.body.data.id, key: "primary" },
  );
  assert.equal(selected.status, 200, JSON.stringify(selected.body));
  assert.equal(selected.body.data.designDirection.detailNodeKey, "interiors");
  assert.ok(selected.body.data.designDirection.artDirection?.visualMovement);
  const pages = (await a.client.request("GET", "/sites/" + site.id + "/pages"))
    .body.data.items;
  assert.equal(pages.length, 2);
  assert(pages.every((p: any) => p.status === "draft"));
  assert(pages.every((p: any) => p.blocks.every((b: any) => b.design)));
  for (const p of pages) assert.deepEqual(p.presentation.artDirection, selected.body.data.designDirection.artDirection);
  assert.equal(
    (await queue(selected.body.data, "content")).body.error.code,
    "PILOT_REVIEW_REQUIRED",
  );
  // Exact selection replay never saves another pair.
  assert.equal(
    (
      await a.client.request(
        "POST",
        "/sites/" + site.id + "/design-direction",
        { revision: site.revision, runId: queued.body.data.id, key: "primary" },
      )
    ).status,
    200,
  );
  assert.equal(
    await tenant(() => m.SitePage.countDocuments({ siteId: site.id })),
    2,
  );
  const switched = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    {
      revision: selected.body.data.revision,
      runId: queued.body.data.id,
      key: "alternate",
    },
  );
  assert.equal(switched.status, 200, JSON.stringify(switched.body));
  const switchedBack = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    {
      revision: switched.body.data.revision,
      runId: queued.body.data.id,
      key: "primary",
    },
  );
  assert.equal(switchedBack.status, 200, JSON.stringify(switchedBack.body));
  selected.body.data = switchedBack.body.data;
  for (const p of pages)
    Object.assign(
      p,
      (await a.client.request("GET", "/pages/" + p.id)).body.data,
    );
  await tenant(() =>
    m.AgentAiProvider.updateMany(
      { name: "default" },
      { $set: { supportsVision: false, enabled: false } },
    ),
  );
  const metrics = [375, 768, 1440].map((width) => ({
    width,
    overflow: false,
    brokenImages: 0,
    height: 900,
    words: 300,
    headings: ["Pilot"],
    blankSections: 0,
  }));
  for (const page of pages) {
    const review = await queue(selected.body.data, "review", randomUUID(), {
      pageKey: page.nodeKey,
    });
    assert.equal(review.status, 202);
    const report = await tenant(async () =>
      processSiteAgent(
        await taskFor(review.body.data.id),
        await providerFor({
          summary: "Inspect the pilot screenshots and buying path.",
          findings: [],
        }),
        async () => ({ artifactKey: randomUUID(), metrics }),
      ),
    );
    assert.equal(report.status, "done");
    assert.equal(
      (
        await a.client.request(
          "POST",
          "/agent-runs/" + review.body.data.id + "/accept-review",
          {},
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await a.client.request("POST", "/pages/" + page.id + "/approve", {
          revision: page.revision,
        })
      ).status,
      200,
    );
  }
  const expansion = await queue(selected.body.data, "content");
  assert.equal(expansion.status, 202, JSON.stringify(expansion.body));
  assert.deepEqual(
    expansion.body.data.steps.map((s: any) => s.key),
    ["contact"],
  );
  await a.client.request(
    "POST",
    "/agent-runs/" + expansion.body.data.id + "/cancel",
    {},
  );
  const current = (await a.client.request("GET", "/pages/" + pages[0].id)).body
    .data;
  const {
    id: _id,
    status: _status,
    revision: _revision,
    siteId: _siteId,
    nodeKey: _nodeKey,
    path: _path,
    type: _type,
    productId: _productId,
    issues: _issues,
    hash: _hash,
    reviewStatus: _reviewStatus,
    ...rest
  } = current;
  const edited = {
    title: rest.title,
    metaDescription: rest.metaDescription,
    presentation: rest.presentation,
    refs: rest.refs,
    blocks: rest.blocks.map((b: any, i: number) =>
      i === 0 ? { ...b, heading: "Revised selection" } : b,
    ),
  };
  assert.equal(
    (
      await a.client.request("PATCH", "/pages/" + current.id, {
        revision: current.revision,
        data: edited,
      })
    ).status,
    200,
  );
  assert.equal(
    (await queue(selected.body.data, "content")).body.error.code,
    "PILOT_REVIEW_REQUIRED",
  );
  assert.equal(
    (
      await a.client.request(
        "POST",
        "/sites/" + site.id + "/design-direction",
        {
          revision: selected.body.data.revision,
          runId: queued.body.data.id,
          key: "alternate",
        },
      )
    ).status,
    409,
  );
});

test("stale representative detail prevents the entire paired selection transaction", async () => {
  const site = await planSite(await newSite(), [
    home,
    {
      ...home,
      key: "details",
      path: "/details",
      title: "Details",
      type: "solution",
    },
  ]);
  const queued = await queue(site, "design");
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  const data: any = proposals();
  for (const d of data.directions)
    d.detail = { nodeKey: "details", page: d.page };
  assert.equal(
    (
      await tenant(async () =>
        processSiteAgent(
          await taskFor(queued.body.data.id),
          await providerFor(data),
        ),
      )
    ).status,
    "done",
  );
  await a.client.request("POST", "/sites/" + site.id + "/pages", {
    nodeKey: "details",
  });
  const select = await a.client.request(
    "POST",
    "/sites/" + site.id + "/design-direction",
    { revision: site.revision, runId: queued.body.data.id, key: "primary" },
  );
  assert.equal(select.status, 409);
  assert.equal(select.body.error.code, "SOURCE_CHANGED");
  assert.equal(
    await tenant(() =>
      m.SitePage.countDocuments({ siteId: site.id, nodeKey: "home" }),
    ),
    0,
  );
});

test("visual-led planning rejects irrelevant manufacturing requirements with metered feedback", async () => {
  const site = await newSite({ templateId: "adaptive" });
  const strategy = {
    version: "v1",
    offering: "Artwork selection",
    buyingJourney: "visual-selection",
    decisionFactors: ["Subject", "Placement"],
    navigation: [{ label: "Contact", nodeKeys: ["contact"] }],
    productSections: ["specs", "moq"],
    visualPriorities: ["Artwork", "Room context"],
    questions: [],
  };
  const plan = {
    nodes: [
      home,
      {
        ...home,
        key: "contact",
        path: "/contact",
        title: "Contact",
        type: "contact",
      },
    ],
    keywords: [],
    clusters: [],
    strategy,
  };
  const q = await queue(site, "research");
  const { processSiteAgent, unitPrompt } = await import(
    "../src/services/site-agents.service"
  );
  const task = await taskFor(q.body.data.id);
  assert.equal(
    (await tenant(async () => processSiteAgent(task, await providerFor(plan))))
      .status,
    "pending",
  );
  const failed = await tenant(() => m.AgentRun.findById(q.body.data.id));
  assert.equal(
    failed!.steps[0].validationFeedback[0].qualityCode,
    "CONTENT_BUSINESS_REQUIREMENTS",
  );
  assert.equal(failed!.tokens, 21);
  const prompt = unitPrompt(failed, failed!.steps[0]);
  assert.equal(prompt.input.businessStrategy, null);
  assert.equal(prompt.input.requiredProductSections, null);
  plan.strategy.productSections = ["specs", "material"];
  assert.equal(
    (await tenant(async () => processSiteAgent(task, await providerFor(plan))))
      .status,
    "done",
  );
});
