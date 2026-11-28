import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import sharp from "sharp";
import supertest, { type Response, type Test } from "supertest";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const providerBase = "https://s38-extractor.example.com/v1";
const capabilitiesPath = "/facts/extraction-capabilities";
const consent = { consent: true } as const;
const extractPath = (id: string) => `/assets/${id}/canvas-extraction`;
const runPath = (id: string) => `/facts/extractions/${id}`;
const password = "Fixture-" + randomBytes(20).toString("hex");
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let contexts: typeof import("../src/models/tenant-context");
let runtime: typeof import("../src/background/runtime");
let catalog: typeof import("../src/services/catalog-run.service");
let owner: Awaited<ReturnType<typeof account>>;
let stranger: Awaited<ReturnType<typeof account>>;
let fakeRequests: Array<{
  model: string;
  messages: Array<{
    content: string | Array<{ type: string; image_url?: { url: string } }>;
  }>;
}> = [];
let mockOutcome: "ok" | "unknown" = "ok";
const quote = "Fixture alloy verified in the sample";
const value = "Fixture alloy";

before(async (t) => {
  // Use only an ephemeral replica and generated local storage; never load the
  // workspace .env or forward a request to a real provider.
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  for (const key of Object.keys(process.env))
    if (/^PLATFORM_(AI|IMAGE)_/.test(key)) delete process.env[key];
  t.mock.method(dns, "lookup", async (hostname: string) => {
    assert.equal(hostname, new URL(providerBase).hostname);
    return [{ address: "8.8.8.8", family: 4 }];
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), `${providerBase}/chat/completions`);
    assert.equal(options?.redirect, "error");
    fakeRequests.push(JSON.parse(String(options?.body)));
    if (mockOutcome === "unknown") return ResponseJson({ choices: [] });
    return ResponseJson({
      usage: { total_tokens: 37 },
      choices: [
        {
          message: {
            content: JSON.stringify({
              facts: [
                { type: "company.material", value, quote },
                {
                  type: "company.claim",
                  value: "Invented value",
                  quote: "Unrelated image or document text",
                },
              ],
            }),
          },
        },
      ],
    });
  });
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "globalsite-s38-extract-"));
  Object.assign(process.env, {
    NODE_ENV: "test",
    PUBLIC_URL: origin,
    STORAGE_ROOT: storage,
    STORAGE_DRIVER: "local",
    CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    SMTP_HOST: "",
    AI_LOCAL_BASE_URL: "",
    AI_ALLOWED_HOSTS: new URL(providerBase).hostname,
    AI_UNKNOWN_ABSORB_LIMIT: "5",
  });
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" },
  });
  process.env.MONGODB_URI = mongo.getUri("globalsite");
  await (await import("../src/db")).connectDatabase(process.env.MONGODB_URI);
  models = await import("../src/models");
  contexts = await import("../src/models/tenant-context");
  runtime = await import("../src/background/runtime");
  catalog = await import("../src/services/catalog-run.service");
  app = (await import("../src/app")).createApp();
  owner = await account("Owner");
  stranger = await account("Other tenant");
});
after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.match(path.basename(storage), /^globalsite-s38-extract-/);
    await fs.rm(storage, { recursive: true, force: true });
  }
});

function ResponseJson(data: unknown) {
  return new globalThis.Response(JSON.stringify(data), { status: 200 });
}

class Client {
  readonly cookies = new Map<string, string>();
  make(method: "GET" | "POST" | "PUT" | "DELETE", url: string) {
    const api = supertest(app);
    const methods = {
      GET: api.get,
      POST: api.post,
      PUT: api.put,
      DELETE: api.delete,
    };
    return methods[method]("/api/v1" + url)
      .set("Origin", origin)
      .set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "))
      .set("X-CSRF-Token", this.cookies.get("gs_csrf") ?? "");
  }
  async check(result: Response, method: string, url: string, status: number) {
    assert.equal(
      result.status,
      status,
      `${method} ${url.replace(/\/dev\/mail\/.*/, "/dev/mail/<receipt>")}: ${result.body.error?.code ?? "unexpected response"}`,
    );
    assertResponse(method, url, status, result.body, result.type);
    for (const line of (result.headers["set-cookie"] ?? []) as string[]) {
      const [key, val] = line.split(";")[0].split("=");
      this.cookies.set(key, val);
    }
    return result.body;
  }
  async json(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    status: number,
    data?: object,
  ) {
    let req = this.make(method, url);
    if (data) req = req.send(data);
    const response = await req;
    if (response.ok && data) assertRequest(method, url, data);
    return this.check(response, method, url, status);
  }
  async extract(
    id: string,
    key: string | null,
    status: number,
    data = consent as object,
    customize?: (req: Test) => Test,
  ) {
    const url = extractPath(id);
    let req = this.make("POST", url).send(data);
    if (key !== null) req = req.set("Idempotency-Key", key);
    if (customize) req = customize(req);
    const response = await req;
    if (response.ok) assertRequest("POST", url, data);
    return this.check(response, "POST", url, status);
  }
  async upload(bytes: Buffer, mime: string, name: string) {
    const r = await this.make("POST", "/assets").attach("file", bytes, {
      filename: name,
      contentType: mime,
    });
    return (await this.check(r, "POST", "/assets", 201)).data as { id: string };
  }
}

async function account(name: string) {
  const client = new Client();
  const email = `${randomUUID()}@example.invalid`;
  const reg = await client.json("POST", "/auth/register", 202, {
    email,
    password,
    name,
    organizationName: `${name} Extraction Fixture`,
    locale: "en",
  });
  const mail = await client.json(
    "GET",
    `/dev/mail/${reg.data.devReceipt}`,
    200,
  );
  await client.json("POST", "/auth/verify-email", 200, {
    token: new URL(mail.data.text).searchParams.get("token"),
  });
  await client.json("POST", "/auth/login", 200, { email, password });
  const { user, organizationId } = (await client.json("GET", "/auth/me", 200))
    .data;
  return {
    client,
    organizationId: String(organizationId),
    actorId: String(user.id),
  };
}

const inOwner = <T>(fn: () => Promise<T>) =>
  contexts.runWithTenant(owner.organizationId, fn);
const setRole = (role: "admin" | "editor" | "viewer") =>
  inOwner(() =>
    models.Membership.updateOne({ userId: owner.actorId }, { $set: { role } }),
  );
const requestsFor = (id: string) =>
  inOwner(() =>
    models.UsageRecord.find({
      metric: "ai_tokens",
      operationId: `extract:${id}`,
    }),
  );
const setVision = (supportsVision: boolean) =>
  inOwner(() =>
    models.AgentAiProvider.updateOne(
      { name: "default" },
      { $set: { supportsVision } },
    ),
  );
async function setupProvider(supportsVision: boolean) {
  await owner.client.json("PUT", "/ai/provider", 200, {
    baseUrl: providerBase,
    modelName: "fictional-text",
    visionModelName: "fictional-vision",
    enabled: true,
    supportsVision,
    apiKey: "Fixture-" + randomBytes(12).toString("hex"),
  });
}

function pdf(text = "") {
  const stream = text ? `BT /F1 12 Tf 50 700 Td (${text}) Tj ET` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let result = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = Buffer.byteLength(result);
    result += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  return Buffer.from(
    result +
      `xref\n0 6\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${Buffer.byteLength(result)}\n%%EOF`,
  );
}
const uploadPdf = (text = quote) =>
  owner.client.upload(pdf(text), "application/pdf", "fixture.pdf");
async function uploadImage() {
  const bytes = await sharp({
    create: { width: 64, height: 48, channels: 3, background: "#283e4e" },
  })
    .png()
    .toBuffer();
  return owner.client.upload(bytes, "image/png", "fixture.png");
}

async function runWorker() {
  assert.equal(await runtime.tick("heavy"), true);
}

async function candidates(id: string, textVerified: boolean) {
  const { data: run } = await owner.client.json("GET", runPath(id), 200);
  assert.equal(run.status, "complete");
  assert.equal(run.resultIds.length, 1);
  assert.equal(run.tokens, 37);
  assert.equal(run.rejectedCount, 1);
  assert.equal("requestKey" in run, false);
  await stranger.client.json("GET", runPath(id), 404);
  const { items } = (
    await owner.client.json("GET", "/facts?status=candidate", 200)
  ).data;
  const candidate = items.find(
    (row: { id: string }) => row.id === run.resultIds[0],
  );
  assert.equal(candidate.status, "candidate");
  assert.equal(candidate.value, value);
  assert.equal(candidate.source.refId, run.source.id);
  assert.equal(candidate.source.textVerified, textVerified);
  assert.equal(
    (await owner.client.json("GET", "/facts?status=confirmed", 200)).data.items
      .length,
    0,
  );
  const records = await requestsFor(id);
  assert.equal(records.length, 1);
  assert.equal(records[0].state, "settled");
  assert.equal(records[0].actual, 37);
}

test("checks exact consent, idempotency header, session role/CSRF, ownership and capabilities without provider traffic", async () => {
  const { client } = owner;
  const { id: assetId } = await uploadImage();
  assert.deepEqual((await client.json("GET", capabilitiesPath, 200)).data, {
    pdf: false,
    image: false,
  });
  await new Client().json("GET", capabilitiesPath, 401);
  for (const invalid of [
    {},
    { consent: false },
    { consent: "true" },
    { consent: true, assetId },
  ])
    assert.equal(
      (await client.extract(assetId, randomUUID(), 400, invalid)).error.code,
      "VALIDATION_ERROR",
    );
  for (const invalidKey of [null, "not-a-uuid"])
    assert.equal(
      (await client.extract(assetId, invalidKey, 400)).error.code,
      "VALIDATION_ERROR",
    );
  assert.equal(
    (
      await client.extract(assetId, randomUUID(), 403, consent, (r) =>
        r.set("Origin", "http://outside.invalid"),
      )
    ).error.code,
    "CSRF_INVALID",
  );
  assert.equal(
    (
      await client.extract(assetId, randomUUID(), 403, consent, (r) =>
        r.set("X-CSRF-Token", "invalid"),
      )
    ).error.code,
    "CSRF_INVALID",
  );
  assert.equal(
    (await stranger.client.extract(assetId, randomUUID(), 404)).error.code,
    "NOT_FOUND",
  );
  await setRole("viewer");
  try {
    assert.equal(
      (await client.extract(assetId, randomUUID(), 403)).error.code,
      "FORBIDDEN",
    );
  } finally {
    await setRole("admin");
  }
  assert.equal(
    (await client.extract(assetId, randomUUID(), 409)).error.code,
    "AI_UNCONFIGURED",
  );
  await setupProvider(false);
  assert.deepEqual((await client.json("GET", capabilitiesPath, 200)).data, {
    pdf: true,
    image: false,
  });
  assert.deepEqual(
    (await stranger.client.json("GET", capabilitiesPath, 200)).data,
    { pdf: false, image: false },
  );
  assert.equal(
    (await client.extract(assetId, randomUUID(), 409)).error.code,
    "AI_VISION_REQUIRED",
  );
  await setupProvider(true);
  assert.deepEqual((await client.json("GET", capabilitiesPath, 200)).data, {
    pdf: true,
    image: true,
  });
  await inOwner(() =>
    models.Asset.updateOne(
      { _id: assetId },
      { $set: { generatedConcept: true } },
    ),
  );
  assert.equal(
    (await client.extract(assetId, randomUUID(), 400)).error.code,
    "CONCEPT_NOT_EVIDENCE",
  );
  await inOwner(() =>
    models.Asset.updateOne(
      { _id: assetId },
      { $set: { generatedConcept: false, mime: "image/svg+xml" } },
    ),
  );
  assert.equal(
    (await client.extract(assetId, randomUUID(), 400)).error.code,
    "FILE_INVALID",
  );
  assert.equal(
    await inOwner(() =>
      models.Task.countDocuments({ kind: "catalog.extract" }),
    ),
    0,
  );
  assert.equal(
    await inOwner(() =>
      models.UsageRecord.countDocuments({ metric: "ai_tokens" }),
    ),
    0,
  );
  assert.deepEqual(fakeRequests, []);
});

test("PDF runs are revision-independent, idempotent, literal and candidate-only over real HTTP and Worker", async () => {
  fakeRequests = [];
  await setVision(false);
  await setRole("editor");
  const { client } = owner;
  const pdfAsset = await uploadPdf();
  const another = await uploadPdf("Alternative fixture");
  const key = randomUUID();
  try {
    const [first, replay] = await Promise.all([
      client.extract(pdfAsset.id, key, 202),
      client.extract(pdfAsset.id, key, 202),
    ]);
    const id = first.data.id;
    assert.equal(replay.data.id, id);
    assert.equal(
      (await client.extract(another.id, key, 409)).error.code,
      "IDEMPOTENCY_CONFLICT",
    );
    assert.equal(
      (await client.json("DELETE", `/assets/${pdfAsset.id}`, 409)).error.code,
      "ASSET_IN_USE",
    );
    assert.equal(
      await inOwner(() =>
        models.Task.countDocuments({
          kind: "catalog.extract",
          operationId: `extract:${id}`,
        }),
      ),
      1,
    );
    assert.equal(fakeRequests.length, 0);
    await runWorker();
    assert.equal(fakeRequests.length, 1);
    assert.equal(fakeRequests[0].model, "fictional-text");
    assert.equal(typeof fakeRequests[0].messages[1].content, "string");
    assert.match(
      String(fakeRequests[0].messages[1].content),
      new RegExp(quote),
    );
    await candidates(id, true);
    assert.equal((await client.extract(pdfAsset.id, key, 202)).data.id, id);
    assert.equal(await runtime.tick("heavy"), false);
    assert.equal(fakeRequests.length, 1);
  } finally {
    await setRole("admin");
  }
});

test("a real image is sent only with vision enabled and produces explicitly unverified candidates", async () => {
  fakeRequests = [];
  await setVision(true);
  const { id: assetId } = await uploadImage();
  const id = (await owner.client.extract(assetId, randomUUID(), 202)).data.id;
  const stale = await runtime.claimTask(new Date(), "heavy");
  assert.ok(stale);
  await inOwner(() =>
    models.Task.updateOne(
      { _id: stale._id },
      { $set: { leaseUntil: new Date(0) } },
    ),
  );
  await assert.rejects(
    () => inOwner(() => catalog.processExtraction(stale)),
    /LEASE_LOST/,
  );
  assert.equal(fakeRequests.length, 0);
  await runWorker();
  assert.equal(fakeRequests.length, 1);
  const payload = fakeRequests[0];
  assert.equal(payload.model, "fictional-vision");
  assert.ok(Array.isArray(payload.messages[1].content));
  const image = payload.messages[1].content.find((p) => p.type === "image_url");
  assert.match(image?.image_url?.url ?? "", /^data:image\/webp;base64,/);
  await candidates(id, false);
});

test("Worker rechecks vision and role at execution; PDF without text never reaches AI", async () => {
  fakeRequests = [];
  const { client } = owner;
  await setVision(true);
  const { id: assetId } = await uploadImage();
  const run = (await client.extract(assetId, randomUUID(), 202)).data;
  await setVision(false);
  await runWorker();
  const withoutVision = (await client.json("GET", runPath(run.id), 200)).data;
  assert.equal(withoutVision.status, "failed");
  assert.equal(withoutVision.errorCode, "AI_VISION_REQUIRED");
  assert.equal((await requestsFor(run.id)).length, 0);
  const empty = (
    await client.extract((await uploadPdf("")).id, randomUUID(), 202)
  ).data;
  await runWorker();
  assert.equal(
    (await client.json("GET", runPath(empty.id), 200)).data.errorCode,
    "DOCUMENT_NO_TEXT",
  );
  assert.equal((await requestsFor(empty.id)).length, 0);
  const revoked = (
    await client.extract((await uploadPdf()).id, randomUUID(), 202)
  ).data;
  await setRole("viewer");
  try {
    await runWorker();
    const status = (await client.json("GET", runPath(revoked.id), 200)).data;
    assert.equal(status.status, "failed");
    assert.equal(status.errorCode, "ACTOR_REVOKED");
    assert.equal((await requestsFor(revoked.id)).length, 0);
    assert.deepEqual(fakeRequests, []);
  } finally {
    await setRole("admin");
  }
});

test("changed storage bytes never leave the Worker even if their asset row is unchanged", async () => {
  fakeRequests = [];
  const { id: asset } = await uploadPdf();
  const { id } = (await owner.client.extract(asset, randomUUID(), 202)).data;
  const original = await inOwner(() => models.Asset.findById(asset));
  assert.ok(storage && original?.key);
  assert.match(owner.organizationId, /^[a-f0-9]{24}$/);
  assert.match(original.key, /^[a-f0-9-]{36}$/);
  await fs.writeFile(
    path.join(storage, owner.organizationId, original.key),
    pdf("Different text"),
  );
  await runWorker();
  const { data: run } = await owner.client.json("GET", runPath(id), 200);
  assert.equal(run.status, "failed");
  assert.equal(run.errorCode, "SOURCE_CHANGED");
  assert.equal((await requestsFor(id)).length, 0);
  assert.deepEqual(fakeRequests, []);
});

test("an unknown provider result is absorbed by the existing billing path; replay never sends a second request", async () => {
  fakeRequests = [];
  const { client } = owner;
  const pdfAsset = await uploadPdf();
  const key = randomUUID();
  const { id } = (await client.extract(pdfAsset.id, key, 202)).data;
  mockOutcome = "unknown";
  try {
    await runWorker();
  } finally {
    mockOutcome = "ok";
  }
  const { data: run } = await client.json("GET", runPath(id), 200);
  assert.equal(run.status, "failed");
  assert.equal(run.errorCode, "AI_USAGE_UNKNOWN");
  assert.deepEqual(run.resultIds, []);
  const records = await requestsFor(id);
  assert.equal(records.length, 1);
  assert.equal(records[0].state, "released");
  assert.equal(records[0].absorbed, true);
  assert.equal(records[0].actual, 0);
  assert.equal((await client.extract(pdfAsset.id, key, 202)).data.id, id);
  assert.equal(await runtime.tick("heavy"), false);
  assert.equal(fakeRequests.length, 1);
});
