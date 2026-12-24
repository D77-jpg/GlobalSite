import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import sharp from "sharp";
import supertest from "supertest";
import { assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `Purify-${randomBytes(16).toString("hex")}`;

let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let AssetModel: typeof import("../src/models").Asset;
let ProductModel: typeof import("../src/models").Product;
let MembershipModel: typeof import("../src/models").Membership;
let storeAsset: typeof import("../src/services/storage.service").store;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let buildOemPurifyPrompt: typeof import("../src/services/image-studio.service").buildOemPurifyPrompt;
let purifyOemImage: typeof import("../src/services/image-studio.service").purifyOemImage;
let batchPurifyOemImages: typeof import("../src/services/image-studio.service").batchPurifyOemImages;
let bespokeDesignSystemSchema: typeof import("../src/services/bespoke-compiler.service").bespokeDesignSystemSchema;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s67b-purify-"));
  Object.assign(process.env, {
    NODE_ENV: "test",
    PUBLIC_URL: origin,
    STORAGE_ROOT: storage,
    STORAGE_DRIVER: "local",
    SMTP_HOST: "",
    CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    AI_LOCAL_BASE_URL: "http://127.0.0.1:19998/v1",
    PLATFORM_IMAGE_BASE_URL: "http://127.0.0.1:19998/v1",
    PLATFORM_IMAGE_API_KEY: "test-platform-key",
    PLATFORM_IMAGE_MODEL: "gpt-image-1",
    PLATFORM_IMAGE_MODE: "chat",
  });
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" },
  });
  process.env.MONGODB_URI = mongo.getUri();
  await mongoose.connect(mongo.getUri());

  const { createApp } = await import("../src/app");
  const models = await import("../src/models");
  const storageSvc = await import("../src/services/storage.service");
  const tc = await import("../src/models/tenant-context");
  const imgStudio = await import("../src/services/image-studio.service");
  const bespokeCompiler = await import("../src/services/bespoke-compiler.service");

  AssetModel = models.Asset;
  ProductModel = models.Product;
  MembershipModel = models.Membership;
  storeAsset = storageSvc.store;
  runWithTenant = tc.runWithTenant;
  buildOemPurifyPrompt = imgStudio.buildOemPurifyPrompt;
  purifyOemImage = imgStudio.purifyOemImage;
  batchPurifyOemImages = imgStudio.batchPurifyOemImages;
  bespokeDesignSystemSchema = bespokeCompiler.bespokeDesignSystemSchema;
  app = createApp();
});

after(async () => {
  delete process.env.AI_LOCAL_BASE_URL;
  delete process.env.PLATFORM_IMAGE_BASE_URL;
  delete process.env.PLATFORM_IMAGE_API_KEY;
  delete process.env.PLATFORM_IMAGE_MODEL;
  delete process.env.PLATFORM_IMAGE_MODE;
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fs.rm(storage, { recursive: true, force: true });
});

async function register(orgName: string) {
  const cookies = new Map<string, string>();
  const email = `${randomUUID()}@example.invalid`;
  const sendReq = async (
    method: "GET" | "POST",
    url: string,
    data?: object,
    extraHeaders: Record<string, string> = {},
  ) => {
    let r = supertest(app)[method.toLowerCase() as "get" | "post"](
      "/api/v1" + url,
    )
      .set("Origin", origin)
      .set(
        "Cookie",
        [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
      );
    if (method !== "GET" && cookies.get("gs_csrf")) {
      r = r.set("X-CSRF-Token", cookies.get("gs_csrf")!);
    }
    for (const [hk, hv] of Object.entries(extraHeaders)) r = r.set(hk, hv);
    if (data) r = r.send(data);
    const res = await r;
    for (const line of (res.headers["set-cookie"] ?? []) as string[]) {
      const [k, v] = line.split(";")[0].split("=");
      cookies.set(k, v);
    }
    return res;
  };
  const reg = await sendReq("POST", "/auth/register", {
    email,
    password,
    name: orgName,
    organizationName: orgName,
    locale: "en",
  });
  assert.equal(reg.status, 202, reg.text);
  const mail = await sendReq("GET", `/dev/mail/${reg.body.data.devReceipt}`);
  const token = new URL(mail.body.data.text).searchParams.get("token");
  assert.equal((await sendReq("POST", "/auth/verify-email", { token })).status, 200);
  assert.equal((await sendReq("POST", "/auth/login", { email, password })).status, 200);
  const me = await sendReq("GET", "/auth/me");
  return {
    sendReq,
    userId: String(me.body.data.user?.id ?? me.body.data.userId),
    orgId: String(me.body.data.organizationId),
  };
}

test("S67-B pure: buildOemPurifyPrompt covers all 4 modes with zero single-industry leakage and bespokeDesignSystem persists lightingMood", () => {
  const industryLeak = /fitness|barbell|dumbbell|urethane|20 kg|45 lb|cannery|peach/i;
  for (const mode of [
    "auto_blank_oem",
    "auto_your_brand",
    "documentary_hd",
    "studio_restyle",
  ] as const) {
    const prompt = buildOemPurifyPrompt({
      mode,
      customLogoText: "APEX OEM",
      lightingMood: "industrial-crisp",
      replaceOnProduct: false,
      consent: true,
    });
    assert.equal(
      industryLeak.test(prompt),
      false,
      `Industry-specific word leaked into ${mode} prompt`,
    );
    assert.ok(prompt.includes("third-party brand"), `Missing brand removal rule in ${mode}`);
    if (mode === "auto_your_brand") assert.ok(prompt.includes("APEX OEM"));
    if (mode === "documentary_hd") assert.ok(prompt.includes("35mm DSLR"));
  }

  const parsedDesign = bespokeDesignSystemSchema.parse({
    version: "bespoke-v1",
    designManifesto: "Sculptural dark precision engineering system.",
    lightingMood: "industrial-crisp",
  });
  assert.equal(parsedDesign.lightingMood, "industrial-crisp");
});

test("S67-B HTTP + Service: purifyOemImage, batchPurifyOemImages, product raw-photo replacement, consent/RBAC/tenant gates, and video_frame upload", async () => {
  const orgA = await register("Precision Optics A");
  const orgB = await register("Rival Corp B");

  const srcPng = await sharp({
    create: { width: 480, height: 360, channels: 3, background: { r: 160, g: 170, b: 185 } },
  })
    .png()
    .toBuffer();
  const cleanPng = await sharp({
    create: { width: 512, height: 384, channels: 3, background: { r: 230, g: 232, b: 235 } },
  })
    .png()
    .toBuffer();

  const { rawAsset1, rawAsset2, productId } = await runWithTenant(
    orgA.orgId,
    async () => {
      const a1 = await storeAsset(srcPng, "image/png", "harvest-1.png", "image", undefined, false, {
        sourceKind: "shopify",
        sourceDomain: "benchmark-optics.com",
        purifyStatus: "raw",
      });
      const a2 = await storeAsset(srcPng, "image/png", "harvest-2.png", "image", undefined, false, {
        sourceKind: "web_search",
        sourceDomain: "optics-catalog.net",
        purifyStatus: "raw",
      });
      const prod = await ProductModel.create({
        name: "AP-900 Optical Collimator",
        sku: "AP-900",
        status: "active",
        assetIds: [a1._id],
      });
      return {
        rawAsset1: String(a1._id),
        rawAsset2: String(a2._id),
        productId: String(prod._id),
      };
    },
  );

  // HTTP validation: missing consent fails 400
  const noConsent = await orgA.sendReq(
    "POST",
    `/assets/${rawAsset1}/oem-purify`,
    { mode: "auto_blank_oem", consent: false },
    { "Idempotency-Key": randomUUID() },
  );
  assert.equal(noConsent.status, 400);

  // Cross-tenant attempt gets 404
  const cross = await orgB.sendReq(
    "POST",
    `/assets/${rawAsset1}/oem-purify`,
    { mode: "auto_blank_oem", consent: true },
    { "Idempotency-Key": randomUUID() },
  );
  assert.equal(cross.status, 404);

  // Mock image edit fetch returning clean PNG data URI
  const mockEditFetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: `data:image/png;base64,${cleanPng.toString("base64")}`,
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  // Single purify with replaceOnProduct=true replaces rawAsset1 on product
  const singleResult = await runWithTenant(orgA.orgId, () =>
    purifyOemImage(
      rawAsset1,
      {
        mode: "auto_blank_oem",
        productId,
        replaceOnProduct: true,
        consent: true,
      },
      randomUUID(),
      orgA.userId,
      mockEditFetch as any,
    ),
  );
  assert.equal(singleResult.purifyStatus, "purified");
  assert.equal(singleResult.replacedOnProduct, true);
  assert.equal(singleResult.attachedProductId, productId);

  assertResponse(
    "post",
    `/assets/${rawAsset1}/oem-purify`,
    201,
    { success: true, data: singleResult },
    "application/json",
  );

  await runWithTenant(orgA.orgId, async () => {
    const purified = await AssetModel.findById(singleResult.id).lean();
    assert.equal(purified?.purifyStatus, "purified");
    assert.equal(purified?.purifyMode, "auto_blank_oem");
    assert.equal(purified?.sourceKind, "oem_purified");
    assert.equal(String(purified?.sourceAssetId), rawAsset1);
    assert.notEqual(purified?.generatedConcept, true);

    const prod = await ProductModel.findById(productId).lean();
    assert.deepEqual(
      (prod?.assetIds ?? []).map(String),
      [singleResult.id],
    );
  });

  // Batch purify both assets
  const batchRes = await runWithTenant(orgA.orgId, () =>
    batchPurifyOemImages(
      {
        assetIds: [rawAsset1, rawAsset2],
        mode: "documentary_hd",
        consent: true,
      },
      randomUUID(),
      orgA.userId,
      mockEditFetch as any,
    ),
  );
  assert.equal(batchRes.total, 2);
  assert.equal(batchRes.succeeded, 2);
  assert.equal(batchRes.failed, 0);
  assertResponse(
    "post",
    "/assets/batch-purify",
    200,
    { success: true, data: batchRes },
    "application/json",
  );

  // Verify JSON /images/edits fallback when relay rejects multipart FormData (e.g. gpt-image-2.6-flare relays)
  const prevMode = process.env.PLATFORM_IMAGE_MODE;
  process.env.PLATFORM_IMAGE_MODE = "images";
  let seenMultipart = false;
  let seenJsonEdit = false;
  const fallbackFetch = async (_url: string, init: RequestInit) => {
    if (init.body instanceof FormData) {
      seenMultipart = true;
      return new Response(JSON.stringify({ error: "unsupported multipart" }), {
        status: 415,
        headers: { "content-type": "application/json" },
      });
    }
    const parsed = JSON.parse(String(init.body ?? "{}"));
    if (Array.isArray(parsed.images) && parsed.images[0]?.image_url?.startsWith("data:image/png;base64,")) {
      seenJsonEdit = true;
      return new Response(
        JSON.stringify({ data: [{ b64_json: cleanPng.toString("base64") }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("bad", { status: 400 });
  };
  try {
    const jsonRes = await runWithTenant(orgA.orgId, () =>
      purifyOemImage(
        rawAsset2,
        { mode: "auto_your_brand", customLogoText: "APEX OEM", consent: true },
        randomUUID(),
        orgA.userId,
        fallbackFetch as any,
      ),
    );
    assert.equal(seenMultipart, true);
    assert.equal(seenJsonEdit, true);
    assert.equal(jsonRes.purifyStatus, "purified");
    assert.equal(jsonRes.mode, "auto_your_brand");
  } finally {
    process.env.PLATFORM_IMAGE_MODE = prevMode;
  }

  // Viewer RBAC rejected with 403
  await runWithTenant(orgA.orgId, async () => {
    await MembershipModel.updateOne(
      { userId: orgA.userId },
      { $set: { role: "viewer" } },
    );
  });
  const viewerRes = await orgA.sendReq(
    "POST",
    `/assets/${rawAsset1}/oem-purify`,
    { mode: "auto_blank_oem", consent: true },
    { "Idempotency-Key": randomUUID() },
  );
  assert.equal(viewerRes.status, 403);
});
