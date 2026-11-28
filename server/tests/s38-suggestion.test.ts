import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import supertest from "supertest";
import type { SuggestionInput } from "../src/services/canvas-suggestion-source";
import type { PageInput } from "../src/validators/sites.validator";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://localhost:5173";
const password = "Fixture-" + randomBytes(20).toString("hex");
const providerKey = randomBytes(32).toString("hex");
const modelName = "canvas-fixture-model";
const candidate = "Equipment for adaptable brew counters";
const note = "Do not send this private page design note";
const ask = "Very short, focused on counter setup";
process.env.NODE_ENV = "test";
process.env.PUBLIC_URL = origin;
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.STORAGE_DRIVER = "local";
process.env.SMTP_HOST = "";
process.env.MONGOMS_VERSION ??= "7.0.14";
process.env.AI_UNKNOWN_ABSORB_LIMIT = "5";

let mongo: MongoMemoryReplSet | undefined;
let storage: string | undefined;
let mockAi: http.Server | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let tenant: typeof import("../src/models/tenant-context").runWithTenant;
let tick: typeof import("../src/background/runtime").tick;
let reserve: typeof import("../src/services/usage.service").reserve;
let encrypt: typeof import("../src/services/credential-crypto").encrypt;
type Reply = {
  output?: unknown;
  usage?: number;
  unknown?: boolean;
  beforeReply?: () => Promise<unknown>;
};
const calls: Array<{ pathname: string; body: unknown }> = [];
let queuedReplies: Reply[] = [];

before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s38-suggestion-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  process.env.MONGODB_URI = mongo.getUri("globalsite");
  mockAi = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on(
      "end",
      () =>
        void (async () => {
          if (
            req.headers.authorization !== `Bearer ${providerKey}` ||
            req.url !== "/v1/chat/completions"
          ) {
            res.writeHead(400).end();
            return;
          }
          calls.push({
            pathname: req.url,
            body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
          });
          const mock = queuedReplies.shift();
          if (!mock) {
            res.writeHead(500).end();
            return;
          }
          await mock.beforeReply?.();
          res.writeHead(200, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content: JSON.stringify(
                      mock.output ?? { text: candidate, refs: [] },
                    ),
                  },
                },
              ],
              ...(mock.unknown
                ? {}
                : { usage: { total_tokens: mock.usage ?? 25 } }),
            }),
          );
        })().catch(() => res.writeHead(500).end()),
    );
  });
  await new Promise<void>((resolve) => mockAi!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(mockAi.address() as AddressInfo).port}/v1`;
  // Only a hermetic loopback provider; override any real environment defaults.
  process.env.AI_LOCAL_BASE_URL = process.env.PLATFORM_AI_BASE_URL = base;
  process.env.PLATFORM_AI_MODEL = modelName;
  process.env.PLATFORM_AI_API_KEY = providerKey;
  process.env.PLATFORM_AI_OUTPUT_MODE = "json_object";
  process.env.PLATFORM_AI_VISION_MODEL = "";
  await (await import("../src/db")).connectDatabase();
  app = (await import("../src/app")).createApp();
  models = await import("../src/models");
  tenant = (await import("../src/models/tenant-context")).runWithTenant;
  tick = (await import("../src/background/runtime")).tick;
  reserve = (await import("../src/services/usage.service")).reserve;
  encrypt = (await import("../src/services/credential-crypto")).encrypt;
});
after(async () => {
  if (mockAi)
    await new Promise<void>((resolve) => mockAi!.close(() => resolve()));
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fs.rm(storage, { recursive: true, force: true });
});

class Client {
  readonly cookies = new Map<string, string>();
  async request(
    method: "GET" | "POST" | "PUT" | "PATCH",
    route: string,
    code: number,
    body?: unknown,
    options: { key?: string; origin?: string } = {},
  ) {
    const api = supertest(app);
    const send = {
      GET: api.get,
      POST: api.post,
      PUT: api.put,
      PATCH: api.patch,
    };
    let request = send[method]("/api/v1" + route).set(
      "Cookie",
      [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    );
    if (method !== "GET")
      request = request
        .set("Origin", options.origin ?? origin)
        .set("X-CSRF-Token", this.cookies.get("gs_csrf") ?? "");
    if (options.key) request = request.set("Idempotency-Key", options.key);
    if (body !== undefined) request = request.send(body as object);
    const r = await request;
    assert.equal(
      r.status,
      code,
      `${method} ${route} ${r.body?.error?.code ?? "unexpected status"}`,
    );
    assertResponse(method, route, r.status, r.body, r.type);
    if (r.ok && body !== undefined) assertRequest(method, route, body);
    for (const cookie of (r.headers["set-cookie"] ?? []) as string[]) {
      const [k, v] = cookie.split(";")[0].split("=");
      this.cookies.set(k, v);
    }
    return r;
  }
}

async function token(c: Client, receipt: string) {
  return new URL(
    (await c.request("GET", `/dev/mail/${receipt}`, 200)).body.data.text,
  ).searchParams.get("token");
}
async function account(name: string) {
  const email = `${name}-${randomBytes(6).toString("hex")}@example.invalid`;
  const c = new Client();
  const { devReceipt } = (
    await c.request("POST", "/auth/register", 202, {
      email,
      password,
      name,
      organizationName: `${name} Fixture`,
      locale: "en",
    })
  ).body.data;
  await c.request("POST", "/auth/verify-email", 200, {
    token: await token(c, devReceipt),
  });
  await c.request("POST", "/auth/login", 200, { email, password });
  const me = (await c.request("GET", "/auth/me", 200)).body.data;
  return { c, email, orgId: String(me.organizationId) };
}
function block(
  key: string,
  heading: string,
  body: string,
  refs: PageInput["refs"] = [],
): PageInput["blocks"][number] {
  return {
    key,
    type: "text",
    heading,
    body,
    refs,
    assetId: null,
    alt: "",
    table: null,
    faq: [],
  };
}
const workingPage = (refs: PageInput["refs"] = []): PageInput => ({
  title: "Fixture Equipment",
  metaDescription: "Guide for brew counter buyers.",
  refs: [],
  presentation: {
    headline: "Equipment for your brew counter",
    summary: "Choose a suitable layout for your service.",
    primaryActionLabel: "Discuss your layout",
    navigationLabel: "Equipment",
    heroLayout: "stacked",
    visualStyle: "industrial",
    designNotes: note,
  },
  blocks: [
    block(
      "overview",
      "Selection notes",
      "Plan your layout for a calm counter.",
      refs,
    ),
  ],
});
async function pageFixture(c: Client, source = workingPage()) {
  const site = (
    await c.request("POST", "/sites", 201, {
      name: "Fixture Equipment",
      templateId: "machinery",
      targetMarkets: ["France"],
      language: "en",
      brandColor: "#142d59",
      logoId: null,
      productIds: [],
      businessBrief: note,
    })
  ).body.data;
  await c.request("PUT", `/sites/${site.id}/plan`, 200, {
    revision: site.planRevision,
    keywords: [],
    clusters: [],
    nodes: [
      {
        key: "home",
        path: "/",
        title: site.name,
        type: "home",
        parentKey: null,
        productId: null,
        keywords: [],
        intent: "source",
      },
    ],
  });
  const { id, revision } = (
    await c.request("POST", `/sites/${site.id}/pages`, 201, { nodeKey: "home" })
  ).body.data;
  const page = (
    await c.request("PATCH", `/pages/${id}`, 200, { revision, data: source })
  ).body.data;
  const body: SuggestionInput = {
    pageId: id,
    expectedSiteRevision: site.revision,
    expectedPageRevision: page.revision,
    target: "headline",
    intent: "concise",
    consent: true,
  };
  return {
    site,
    page,
    body,
    create: `/sites/${site.id}/canvas-suggestions`,
    pageRoute: `/pages/${id}`,
  };
}
const kind = "site.canvas-suggestion";
const statusPath = (id: string) => `/canvas-suggestions/${id}`;
const records = (org: string, id: string) =>
  tenant(org, async () =>
    models.UsageRecord.find({
      metric: "ai_tokens",
      operationId: new RegExp(`^canvas-suggestion:${id}:`),
    })
      .sort("operationId")
      .lean(),
  );
const makeReady = (org: string, id: string) =>
  tenant(org, () =>
    models.Task.updateOne(
      { kind, "payload.runId": id, status: "pending" },
      { $set: { nextAttemptAt: new Date(0) } },
    ),
  );

let owner: Awaited<ReturnType<typeof account>>;
let editor: Awaited<ReturnType<typeof account>>;
let memberId: string;
let fixture: Awaited<ReturnType<typeof pageFixture>>;

test("canvas suggestion uses server consent, bounded input, requester/tenant isolation, CSRF and idempotency", async () => {
  owner = await account("owner");
  fixture = await pageFixture(owner.c);
  const c = owner.c;
  const other = await account("other");
  const key = randomUUID();
  const body = { ...fixture.body, intent: "custom", instructions: ask };
  const noRole = { ...body, consent: false };
  const beforeCalls = calls.length;
  await c.request("POST", fixture.create, 403, body, {
    key,
    origin: "https://wrong.invalid",
  });
  await c.request("POST", fixture.create, 400, noRole, { key });
  await c.request(
    "POST",
    fixture.create,
    400,
    { ...body, instructions: "Include https://fixture.invalid/" },
    { key },
  );
  await c.request("POST", fixture.create, 400, body);
  await c.request(
    "POST",
    fixture.create,
    400,
    { ...body, instructions: " " },
    { key },
  );
  await c.request(
    "POST",
    fixture.create,
    409,
    { ...body, expectedPageRevision: body.expectedPageRevision + 1 },
    { key },
  );
  await c.request(
    "POST",
    fixture.create,
    409,
    { ...body, target: "block:missing:heading" },
    { key },
  );
  await other.c.request("POST", fixture.create, 404, body, { key });
  const [a, b] = await Promise.all([
    c.request("POST", fixture.create, 202, body, { key }),
    c.request("POST", fixture.create, 202, body, { key }),
  ]);
  const id = a.body.data.id;
  assert.equal(a.body.data.status, "queued");
  assert.deepEqual(a.body.data, b.body.data);
  assert.equal(
    calls.length,
    beforeCalls,
    "HTTP queue must not call the provider",
  );
  await c.request(
    "POST",
    fixture.create,
    409,
    { ...body, instructions: "Different" },
    { key },
  );
  await c.request("POST", fixture.create, 409, body, { key: randomUUID() });
  await new Client().request("GET", statusPath(id), 401);
  await other.c.request("GET", statusPath(id), 404);
  const invitation = (
    await c.request("POST", "/invitations", 201, {
      email: other.email,
      role: "viewer",
    })
  ).body.data;
  await other.c.request("POST", "/invitations/accept", 200, {
    token: await token(other.c, invitation.devReceipt),
  });
  await other.c.request("POST", `/organizations/${owner.orgId}/select`, 200);
  await other.c.request("POST", fixture.create, 403, body, { key });
  await other.c.request("GET", statusPath(id), 403);
  await c.request("PATCH", `/members/${invitation.id}`, 200, {
    role: "editor",
  });
  editor = other;
  memberId = invitation.id;
  await other.c.request("GET", statusPath(id), 404); // still not the requester

  queuedReplies = [{ usage: 25 }];
  assert.equal(await tick("heavy"), true);
  assert.equal(calls.length, beforeCalls + 1);
  const sent = JSON.stringify(calls.at(-1)?.body);
  assert.ok(
    sent.includes(ask) && sent.includes("Equipment for your brew counter"),
  );
  assert.ok(sent.includes('"max_tokens":4096'));
  for (const secret of [note, providerKey, password, other.email])
    assert.ok(!sent.includes(secret));
  const successful = await c.request("GET", statusPath(id), 200);
  assert.equal(successful.headers["cache-control"], "private, no-store");
  assert.deepEqual(successful.body.data, {
    ...a.body.data,
    status: "succeeded",
    result: { text: candidate, refs: [] },
  });
  assert.equal(
    (await c.request("POST", fixture.create, 202, body, { key })).body.data.id,
    id,
  );
  for (const privateValue of [
    ask,
    note,
    modelName,
    providerKey,
    "tokens",
    "operationId",
  ])
    assert.ok(!successful.text.includes(privateValue));
  assert.deepEqual(
    (await c.request("GET", fixture.pageRoute, 200)).body.data,
    fixture.page,
  );
  const usage = await records(owner.orgId, id);
  assert.equal(usage.length, 1);
  assert.equal(usage[0].state, "settled");
  assert.equal(usage[0].actual, 25);
  const run = await tenant(owner.orgId, () =>
    models.AgentRun.findById(id).lean(),
  );
  assert.ok(!JSON.stringify(run).includes(candidate));
  assert.ok(!JSON.stringify(run).includes(ask));

  fixture.page = (
    await c.request("PATCH", fixture.pageRoute, 200, {
      revision: fixture.page.revision,
      data: {
        ...workingPage(),
        presentation: { ...workingPage().presentation, headline: candidate },
      },
    })
  ).body.data;
  fixture.body.expectedPageRevision = fixture.page.revision;
  const stale = (await c.request("GET", statusPath(id), 200)).body.data;
  assert.equal(stale.status, "failed");
  assert.equal(stale.errorCode, "SOURCE_CHANGED");
  assert.equal(stale.result, undefined);
});

test("worker retries bounded unknown and invalid outputs, preserving no-charge accounting", async () => {
  const c = owner.c;
  const from = calls.length;
  const id = (
    await c.request("POST", fixture.create, 202, fixture.body, {
      key: randomUUID(),
    })
  ).body.data.id;
  queuedReplies = [
    { unknown: true },
    { output: { text: "Certified for 87 machines", refs: [] }, usage: 31 },
    {
      output: { text: "Make room for a smoother brew setup", refs: [] },
      usage: 37,
    },
  ];
  assert.equal(await tick("heavy"), true);
  assert.equal(
    (await c.request("GET", statusPath(id), 200)).body.data.status,
    "queued",
  );
  await makeReady(owner.orgId, id);
  assert.equal(await tick("heavy"), true);
  const invalid = (await c.request("GET", statusPath(id), 200)).body.data;
  assert.equal(invalid.errorCode, "AI_OUTPUT_INVALID");
  assert.ok(!invalid.result);
  await makeReady(owner.orgId, id);
  assert.equal(await tick("heavy"), true);
  assert.equal(
    (await c.request("GET", statusPath(id), 200)).body.data.status,
    "succeeded",
  );
  assert.equal(calls.length, from + 3);
  assert.deepEqual(
    (await records(owner.orgId, id)).map((r) => [
      r.state,
      r.actual,
      !!r.absorbed,
    ]),
    [
      ["released", 0, true],
      ["settled", 31, false],
      ["settled", 37, false],
    ],
  );
  assert.equal(await tick("heavy"), false);
});

test("worker reuses a durably received candidate after interruption without calling the provider again", async () => {
  const c = owner.c;
  const id = (
    await c.request("POST", fixture.create, 202, fixture.body, {
      key: randomUUID(),
    })
  ).body.data.id;
  const operationId = `canvas-suggestion:${id}:1`;
  const restored = { text: "Equipment for flexible counters", refs: [] };
  const from = calls.length;
  await tenant(owner.orgId, async () => {
    await reserve("ai_tokens", 150, operationId);
    await models.AgentRun.updateOne(
      { _id: id },
      {
        $set: {
          status: "running",
          "inputSummary.attempts": 1,
          "inputSummary.operationId": operationId,
          pendingResult: {
            tokens: 23,
            result: encrypt(
              JSON.stringify(restored),
              `site.canvas-suggestion:${owner.orgId}:${id}:candidate`,
            ),
          },
        },
      },
    );
    await models.Task.updateOne(
      { kind, "payload.runId": id },
      {
        $set: {
          status: "running",
          owner: "old-claim",
          leaseUntil: new Date(0),
          nextAttemptAt: new Date(0),
        },
      },
    );
  });
  assert.equal(await tick("heavy"), true);
  assert.equal(calls.length, from);
  assert.deepEqual(
    (await c.request("GET", statusPath(id), 200)).body.data.result,
    restored,
  );
  assert.deepEqual(
    (await records(owner.orgId, id)).map((r) => [r.state, r.actual]),
    [["settled", 23]],
  );
});

test("unknown allowance exhaustion pauses with no customer consumption and no replay", async () => {
  process.env.AI_UNKNOWN_ABSORB_LIMIT = "0";
  try {
    const c = owner.c;
    const key = randomUUID();
    const id = (
      await c.request("POST", fixture.create, 202, fixture.body, { key })
    ).body.data.id;
    const from = calls.length;
    queuedReplies = [{ unknown: true }];
    assert.equal(await tick("heavy"), true);
    assert.equal(await tick("heavy"), false);
    const paused = (await c.request("GET", statusPath(id), 200)).body.data;
    assert.equal(paused.status, "paused");
    assert.equal(paused.errorCode, "AI_USAGE_UNKNOWN");
    assert.equal(
      (await c.request("POST", fixture.create, 202, fixture.body, { key })).body
        .data.status,
      "paused",
    );
    const bypass = await c.request("POST", fixture.create, 409, fixture.body, {
      key: randomUUID(),
    });
    assert.equal(bypass.body.error.code, "AI_USAGE_PAUSED");
    assert.equal(calls.length, from + 1);
    assert.deepEqual(
      (await records(owner.orgId, id)).map((r) => [r.state, r.actual ?? 0]),
      [["reserved", 0]],
    );
    // Operator reconciliation is outside M2's private HTTP API.
    const usage = await import("../src/services/usage.service");
    await tenant(owner.orgId, () =>
      mongoose.connection.transaction(async (session) => {
        assert.equal(
          await usage.absorbUnknownUsage(
            "ai_tokens",
            `canvas-suggestion:${id}:1`,
            "usage_missing",
            session,
            { force: true },
          ),
          "absorbed",
        );
      }),
    );
  } finally {
    process.env.AI_UNKNOWN_ABSORB_LIMIT = "5";
  }
});

test("fact revision and in-flight page changes invalidate candidate instead of applying it", async () => {
  const c = owner.c;
  const fact = (
    await c.request("POST", "/facts", 201, {
      subjectType: "organization",
      type: "company.founded",
      value: "2012",
      source: { kind: "manual", quote: note },
    })
  ).body.data;
  const confirmed = (
    await c.request("POST", `/facts/${fact.id}/confirm`, 200, {
      revision: fact.revision,
    })
  ).body.data;
  const input = workingPage([
    { factId: fact.id, revision: confirmed.revision },
  ]);
  fixture.page = (
    await c.request("PATCH", fixture.pageRoute, 200, {
      revision: fixture.page.revision,
      data: input,
    })
  ).body.data;
  const body = {
    ...fixture.body,
    expectedPageRevision: fixture.page.revision,
    target: "block:overview:body",
  };
  const valid = (
    await c.request("POST", fixture.create, 202, body, { key: randomUUID() })
  ).body.data.id;
  const sourced = {
    text: "The company was founded in 2012.",
    refs: [{ factId: fact.id, revision: confirmed.revision }],
  };
  queuedReplies = [{ output: sourced }];
  assert.equal(await tick("heavy"), true);
  assert.deepEqual(
    (await c.request("GET", statusPath(valid), 200)).body.data.result,
    sourced,
  );
  assert.ok(!JSON.stringify(calls.at(-1)?.body).includes(note));
  const id = (
    await c.request("POST", fixture.create, 202, body, { key: randomUUID() })
  ).body.data.id;
  const from = calls.length;
  await c.request("POST", `/facts/${fact.id}/reject`, 200, {
    revision: confirmed.revision,
  });
  assert.equal(
    (await c.request("GET", statusPath(valid), 200)).body.data.result,
    undefined,
  );
  assert.equal(await tick("heavy"), true);
  const stale = (await c.request("GET", statusPath(id), 200)).body.data;
  assert.equal(stale.errorCode, "SOURCE_CHANGED");
  assert.equal(calls.length, from);

  const current = workingPage();
  const saved = (
    await c.request("PATCH", fixture.pageRoute, 200, {
      revision: fixture.page.revision,
      data: current,
    })
  ).body.data;
  const inFlight = (
    await c.request(
      "POST",
      fixture.create,
      202,
      { ...body, expectedPageRevision: saved.revision },
      { key: randomUUID() },
    )
  ).body.data.id;
  const externallyEdited = {
    ...current,
    blocks: [
      block("overview", "Selection", "A newer draft has a different layout."),
    ],
  };
  queuedReplies = [
    {
      output: { text: "Plan a counter with a clear service path.", refs: [] },
      beforeReply: async () => {
        fixture.page = (
          await c.request("PATCH", fixture.pageRoute, 200, {
            revision: saved.revision,
            data: externallyEdited,
          })
        ).body.data;
      },
    },
  ];
  assert.equal(await tick("heavy"), true);
  const after = (await c.request("GET", statusPath(inFlight), 200)).body.data;
  assert.equal(after.status, "failed");
  assert.equal(after.errorCode, "SOURCE_CHANGED");
  assert.equal(after.result, undefined);
  assert.equal((await records(owner.orgId, inFlight))[0].state, "settled");
  assert.deepEqual(
    (await c.request("GET", fixture.pageRoute, 200)).body.data,
    fixture.page,
  );
});

test("role revoked after queue never causes a provider call", async () => {
  const id = (
    await editor.c.request(
      "POST",
      fixture.create,
      202,
      {
        ...fixture.body,
        expectedPageRevision: fixture.page.revision,
      },
      { key: randomUUID() },
    )
  ).body.data.id;
  const from = calls.length;
  await owner.c.request("PATCH", `/members/${memberId}`, 200, {
    status: "revoked",
  });
  assert.equal(await tick("heavy"), true);
  assert.equal(calls.length, from);
  assert.deepEqual(await records(owner.orgId, id), []);
  await editor.c.request("GET", statusPath(id), 401);
  const run = await tenant(owner.orgId, () =>
    models.AgentRun.findById(id).lean(),
  );
  assert.equal(run.errorCode, "ACTOR_REVOKED");
  assert.equal(run.status, "failed");
});
