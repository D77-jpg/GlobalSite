import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, before, after, mock } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import supertest from "supertest";
import {
  fixtureProducts,
  catalogInput,
  siteFlags,
} from "../src/scripts/s38-demo-data";
import type { SuggestionInput } from "../src/services/fact-suggest.service";
import { assertResponse } from "./contract";

const origin = "http://localhost:5173";
const mockBase = "https://simulated-s38.example.com/v1";
process.env.NODE_ENV = "test";
process.env.PUBLIC_URL = origin;
process.env.STORAGE_DRIVER = "local";
process.env.AI_ALLOWED_HOSTS = "simulated-s38.example.com";
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.MONGOMS_VERSION ??= "7.0.14";
for (const key of [
  "PLATFORM_AI_BASE_URL",
  "PLATFORM_AI_MODEL",
  "PLATFORM_AI_API_KEY",
  "SMTP_HOST",
])
  process.env[key] = "";

let mongo: MongoMemoryReplSet | undefined;
let storage: string | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let m: typeof import("../src/models");
let auth: typeof import("../src/services/auth.service");
let tenant: typeof import("../src/models/tenant-context");
let worker: typeof import("../src/background/runtime");
let suggestion: typeof import("../src/services/fact-suggest.service");

before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s38-enrichment-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION },
  });
  await (await import("../src/db")).connectDatabase(mongo.getUri("globalsite"));
  m = await import("../src/models");
  tenant = await import("../src/models/tenant-context");
  worker = await import("../src/background/runtime");
  suggestion = await import("../src/services/fact-suggest.service");
  auth = await import("../src/services/auth.service");
  app = (await import("../src/app")).createApp();
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.ok(path.basename(storage).startsWith("gs-s38-enrichment-"));
    await fs.rm(storage, { recursive: true, force: true });
  }
});

async function identity(seed: boolean, role: "admin" | "viewer" = "admin") {
  const org = new mongoose.Types.ObjectId().toHexString();
  const actor = new mongoose.Types.ObjectId().toHexString();
  await tenant.runIdentity(async () => {
    await m.User.create({
      _id: actor,
      name: "Synthetic operator",
      emailNormalized: `${randomUUID()}@example.invalid`,
      passwordHash: randomUUID(),
      emailVerifiedAt: new Date(),
    });
    await m.Organization.create({
      _id: org,
      name: "Synthetic organisation",
      slug: seed ? `s38-verona-fixture-${org}` : "test-" + org,
      ownerUserId: actor,
      plan: "growth",
    });
  });
  const as = <T>(fn: () => T) => tenant.runWithTenant(org, fn);
  await as(() =>
    m.Membership.create({ userId: actor, role, status: "active" }),
  );
  const session = await auth.createSession(actor, org);
  const cookie = `gs_access=${session.access}; gs_csrf=${session.csrf}`;
  const client = (method: "get" | "post" | "patch", route: string) => {
    const requests = supertest(app);
    return requests[method]("/api/v1" + route)
      .set("Cookie", cookie)
      .set("Origin", origin)
      .set("X-CSRF-Token", session.csrf);
  };
  return { org, actor, as, client };
}

async function demoFixture(options?: {
  count?: number;
  omit?: string;
  unmarkedProduct?: boolean;
  seedOrg?: boolean;
}) {
  const account = await identity(options?.seedOrg !== false);
  const { encrypt } = await import("../src/services/credential-crypto");
  const { site, productIds, manual } = await account.as(async () => {
    const productIds: string[] = [];
    for (const [index, p] of fixtureProducts.entries()) {
      const product = await m.Product.create(catalogInput(p, []));
      productIds.push(String(product._id));
      if (index !== 0 || !options?.unmarkedProduct)
        await m.FactSheet.create({
          subjectType: "product",
          subjectId: product._id,
          type: "product.material",
          originKey: `s38:verona-catalogue-v1:${p.sku}:material`,
          value: p.specs.find((p) => p.code === "material")?.value,
          source: { kind: "demo-fixture", quote: "Synthetic seed" },
          status: "candidate",
          demoOnly: true,
        });
    }
    await m.FactSheet.create({
      subjectType: "organization",
      type: "company.name",
      originKey: "s38:verona-catalogue-v1:name",
      value: "Private coffee fixture",
      source: { kind: "demo-fixture", quote: "Synthetic seed" },
      status: "candidate",
      demoOnly: true,
    });
    const manual = await m.FactSheet.create({
      subjectType: "product",
      subjectId: productIds[0],
      type: "product.packaging",
      value: "Operator-supplied packing instructions",
      status: "candidate",
      source: {
        kind: "manual",
        quote: "Operator-supplied packing instructions",
      },
    });
    if (options?.omit)
      await m.FactSheet.create({
        subjectType: "product",
        subjectId: productIds[0],
        type: options.omit,
        value: "Previously rejected",
        status: "rejected",
        source: { kind: "manual", quote: "Previously rejected" },
      });
    const count = await m.FactSheet.countDocuments({ status: "candidate" });
    if ((options?.count ?? 0) > count)
      await m.FactSheet.create(
        Array.from({ length: options!.count! - count }, (_, index) => ({
          subjectType: "organization",
          type: `company.unrelated${index}`,
          value: "Existing placeholder",
          source: { kind: "manual", quote: "Existing placeholder" },
          status: "candidate",
        })),
      );
    const site = await m.Site.create({
      name: "Untrusted name from editable site",
      language: "en",
      status: "draft",
      productIds,
      businessBrief: "PRIVACY-MARKER must not reach provider",
      ...siteFlags,
    });
    await m.AgentAiProvider.create({
      name: "default",
      enabled: true,
      baseUrl: mockBase,
      modelName: "synthetic-s38",
      secret: encrypt(randomUUID(), "ai:" + account.org),
    });
    return { site, productIds, manual };
  });
  const id = String(site._id);
  return {
    ...account,
    id,
    productIds,
    manual,
    queue: (body: unknown = { consent: true }) =>
      account
        .client("post", `/sites/${id}/fact-suggestions`)
        .send(body as object),
  };
}

type DemoSlot = NonNullable<SuggestionInput["enrichment"]>["slots"][number];
const pick = (s: DemoSlot) => ({
  type: s.type,
  subjectId: s.subjectId,
  ...s.choices[0],
});
const runBody = (items: unknown[]) =>
  Response.json({
    usage: { total_tokens: 31 },
    choices: [
      {
        finish_reason: "stop",
        message: { content: JSON.stringify({ facts: items }) },
      },
    ],
  });

function fakeProvider(
  response: (input: SuggestionInput) => Promise<Response> | Response,
) {
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    assert.equal(String(url), mockBase + "/chat/completions");
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.max_tokens, 4096);
    assert.match(payload.messages[0].content, /permanently private, imaginary/);
    return response(JSON.parse(payload.messages[1].content) as SuggestionInput);
  });
}

async function tickComplete(
  f: Awaited<ReturnType<typeof demoFixture>>,
  runId: string,
  expected = "complete",
) {
  assert.equal(await worker.tick("heavy"), true);
  const row = await f.client("get", `/fact-suggestions/${runId}`);
  assert.equal(row.status, 200);
  assertResponse("GET", `/fact-suggestions/${runId}`, 200, row.body, row.type);
  assert.equal(row.body.data.status, expected);
  return row.body.data as {
    status: string;
    errorCode: string | null;
    resultIds: string[];
    rejectedCount: number;
  };
}

test("consented HTTP enrichment executes in the real scheduler + mock provider and stores only permanent fixture choices", async () => {
  const f = await demoFixture({ omit: "product.moq" });
  const outsider = await identity(false);
  const viewer = await identity(false, "viewer");
  assert.equal((await f.queue({ consent: false })).status, 400);
  assert.equal(
    (
      await outsider
        .client("post", `/sites/${f.id}/fact-suggestions`)
        .send({ consent: true })
    ).status,
    404,
  );
  assert.equal(
    (
      await viewer
        .client("post", `/sites/${f.id}/fact-suggestions`)
        .send({ consent: true })
    ).status,
    403,
  );
  const queued = await f.queue();
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  assertResponse(
    "POST",
    `/sites/${f.id}/fact-suggestions`,
    202,
    queued.body,
    queued.type,
  );
  assert.equal((await f.queue()).status, 409, "serialized active run");
  const id: string = queued.body.data.id;
  assert.equal(
    (await outsider.client("get", `/fact-suggestions/${id}`)).status,
    404,
  );
  let requested: DemoSlot[] = [];
  let calls = 0;
  try {
    fakeProvider((input) => {
      calls++;
      assert.equal(input.enrichment?.version, "s38-coffee-enrichment-v1");
      assert.equal(input.products.length, 7);
      assert.doesNotMatch(
        JSON.stringify(input),
        /PRIVACY-MARKER|Untrusted name|Operator-supplied|source|https:/,
      );
      const slots = input.enrichment!.slots;
      assert.equal(slots.length, 24);
      assert.ok(slots.every((s) => f.productIds.includes(s.subjectId)));
      assert.ok(
        !slots.some(
          (s) =>
            s.subjectId === f.productIds[0] &&
            ["product.packaging", "product.moq"].includes(s.type),
        ),
      );
      requested = slots.slice(0, 3);
      const exact = requested.map(pick);
      return runBody([
        ...exact,
        exact[0],
        { ...exact[0], subjectId: String(new mongoose.Types.ObjectId()) },
        { ...exact[0], type: "company.certifications", value: "ISO 9001" },
        {
          ...pick(slots[4]),
          value: "Best factory in the region; contact alice@example.com",
        },
        { ...pick(slots[5]), unit: "unlisted" },
        {
          ...pick(slots[6]),
          value: "Verified review by Acme. Visit https://example.com.",
        },
      ]);
    });
    const run = await tickComplete(f, id);
    assert.equal(run.resultIds.length, 3);
    assert.equal(run.rejectedCount, 6);
    assert.equal(await worker.tick("heavy"), false);
    assert.equal(calls, 1);
    await f.as(async () => {
      const all = await m.FactSheet.find({ _id: { $in: run.resultIds } });
      assert.deepEqual(
        all.map((row) => [String(row.subjectId), row.value]).sort(),
        requested.map((s) => [s.subjectId, s.choices[0].value]).sort(),
      );
      for (const row of all) {
        assert.equal(row.demoOnly, true);
        assert.equal(row.status, "candidate");
        assert.equal(row.source.kind, "ai-suggested");
        assert.equal(row.source.runId, id);
        assert.equal(row.source.quote, row.value);
        assert.equal(
          await m.FactRevision.countDocuments({ factId: row._id, revision: 1 }),
          1,
        );
      }
      const usage = await m.UsageRecord.find({ operationId: "suggest:" + id });
      assert.deepEqual(
        usage.map((row) => [row.state, row.actual]),
        [["settled", 31]],
      );
      const manual = await m.FactSheet.findById(f.manual._id).orFail();
      assert.equal(manual.value, f.manual.value);
      assert.equal(manual.revision, 1);
      assert.equal(
        await m.SitePage.countDocuments({ siteId: f.id }),
        0,
        "Enrichment does not generate pages",
      );
    });
    const approve = await f
      .client("post", `/facts/${run.resultIds[0]}/confirm`)
      .send({ revision: 1 });
    assert.equal(approve.status, 409);
    assert.equal(approve.body.error.code, "DEMO_ONLY");
    const edit = await f.client("patch", `/facts/${run.resultIds[0]}`).send({
      revision: 1,
      data: {
        subjectType: "product",
        subjectId: f.productIds[0],
        type: "product.serviceContext",
        value: "Replacement text",
        source: { kind: "manual", quote: "Replacement text" },
      },
    });
    assert.equal(edit.status, 409);
    assert.equal(edit.body.error.code, "DEMO_ONLY");
  } finally {
    mock.restoreAll();
  }
});

test("fixture-only branch, 100 candidate ceiling, and repeat without billable work", async () => {
  const ordinary = await demoFixture({ seedOrg: false });
  const denied = await ordinary.queue();
  assert.equal(denied.status, 409);
  assert.equal(denied.body.error.code, "S38_DEMO_ISOLATION_REQUIRED");
  const marker = await demoFixture({ unmarkedProduct: true });
  assert.equal((await marker.queue()).status, 409);
  const f = await demoFixture({ count: 99 });
  const queued = await f.queue();
  assert.equal(queued.status, 202);
  let calls = 0;
  try {
    fakeProvider((input) => {
      calls++;
      assert.equal(input.enrichment?.slots.length, 1);
      return runBody(input.enrichment!.slots.map(pick));
    });
    assert.equal(
      (await tickComplete(f, queued.body.data.id)).resultIds.length,
      1,
    );
    assert.equal(
      await f.as(() => m.FactSheet.countDocuments({ status: "candidate" })),
      100,
    );
    const replay = await f.queue();
    assert.equal(replay.status, 202);
    assert.equal(
      (await tickComplete(f, replay.body.data.id)).resultIds.length,
      0,
    );
    assert.equal(calls, 1);
    assert.equal(
      await f.as(() =>
        m.UsageRecord.countDocuments({
          operationId: "suggest:" + replay.body.data.id,
        }),
      ),
      0,
    );
  } finally {
    mock.restoreAll();
  }
});

test("post-queue source and role changes block before provider, and an invalid result still counts toward monthly cap", async () => {
  const f = await demoFixture();
  try {
    let calls = 0;
    fakeProvider(() => {
      calls++;
      return Response.json({
        usage: { total_tokens: 9 },
        choices: [
          {
            finish_reason: "stop",
            message: { content: '{"facts":[],"fake":true}' },
          },
        ],
      });
    });
    const stale = await f.queue();
    await f.as(() =>
      m.Product.updateOne({ _id: f.productIds[0] }, { $inc: { revision: 1 } }),
    );
    const first = await tickComplete(f, stale.body.data.id, "failed");
    assert.equal(first.errorCode, "SOURCE_CHANGED");
    const revoked = await f.queue();
    await f.as(() =>
      m.Membership.updateOne({ userId: f.actor }, { $set: { role: "viewer" } }),
    );
    const second = await tickComplete(f, revoked.body.data.id, "failed");
    assert.equal(second.errorCode, "ACTOR_REVOKED");
    assert.equal(calls, 0);
    await f.as(() =>
      m.Membership.updateOne({ userId: f.actor }, { $set: { role: "admin" } }),
    );
    for (let i = 0; i < 2; i++) {
      const queued = await f.queue();
      assert.equal(queued.status, 202);
      const r = await tickComplete(f, queued.body.data.id, "failed");
      assert.equal(r.errorCode, "AI_OUTPUT_INVALID");
    }
    assert.equal(calls, 2);
    const cap = await f.queue();
    assert.equal(cap.status, 409);
    assert.equal(cap.body.error.code, "DEMO_ENRICHMENT_LIMIT");
  } finally {
    mock.restoreAll();
  }
});

test("an abandoned reservation without a saved answer never repeats the provider request", async () => {
  const f = await demoFixture();
  const queued = await f.queue();
  const id: string = queued.body.data.id;
  const operationId = "suggest:" + id;
  const { reserve } = await import("../src/services/usage.service");
  await f.as(() => reserve("ai_tokens", 300, operationId));
  let calls = 0;
  try {
    fakeProvider(() => {
      calls++;
      return runBody([]);
    });
    const run = await tickComplete(f, id, "failed");
    assert.equal(run.errorCode, "AI_USAGE_UNKNOWN");
    assert.equal(calls, 0);
    const usage = await f.as(() =>
      m.UsageRecord.findOne({ operationId }).orFail(),
    );
    assert.deepEqual(
      [usage.state, usage.absorbed, usage.unknownReason, usage.actual],
      ["released", true, "interrupted", 0],
    );
  } finally {
    mock.restoreAll();
  }
});

test("saved result survives interruption without provider replay and manual source inserted in flight wins", async () => {
  const f = await demoFixture();
  const queued = await f.queue();
  const id: string = queued.body.data.id;
  const task = await worker.claimTask(new Date(), "heavy");
  assert.equal(task?.payload.runId, id);
  assert.ok(task);
  const { reserve } = await import("../src/services/usage.service");
  await f.as(async () => {
    const run = await m.AgentRun.findById(id).orFail();
    const slots = (run.inputSnapshot as { slots: DemoSlot[] }).slots;
    const [first, second] = slots;
    // The provider finished earlier and only its allowlisted, persisted receipts
    // remain. Simulate the concurrent arrival of a manual fact for its first slot.
    await m.FactSheet.create({
      subjectType: "product",
      subjectId: first.subjectId,
      type: first.type,
      value: "Private, human-supplied entry",
      status: "candidate",
      source: { kind: "manual", quote: "Synthetic entry" },
    });
    await reserve("ai_tokens", 300, task.operationId);
    await m.AgentRun.updateOne(
      { _id: id },
      {
        $set: {
          pendingResult: {
            items: [pick(first), pick(second)],
            tokens: 18,
            rejectedCount: 0,
          },
        },
      },
    );
    const result = await suggestion.processFactSuggestions(task, async () =>
      assert.fail("must not resend saved result"),
    );
    await worker.finishTask(task, "done");
    assert.equal(result.status, "complete");
    assert.equal(result.resultIds.length, 1);
    const kept = await m.FactSheet.findById(result.resultIds[0]).orFail();
    assert.equal(String(kept.subjectId), second.subjectId);
    assert.equal(kept.type, second.type);
    assert.equal(
      await m.FactSheet.countDocuments({
        type: first.type,
        subjectId: first.subjectId,
      }),
      1,
    );
    assert.equal(
      (await m.UsageRecord.findOne({ operationId: task.operationId }).orFail())
        .actual,
      18,
    );
    assert.deepEqual(
      (
        await suggestion.processFactSuggestions(task, async () =>
          assert.fail("completed operation must not be replayed"),
        )
      ).resultIds,
      result.resultIds,
    );
  });
});
