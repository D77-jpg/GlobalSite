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
import type { PublicFetcher } from "../src/services/asset-harvest.service";

const origin = "http://127.0.0.1:5188";
const password = `Harvest-${randomBytes(16).toString("hex")}`;

async function makeComplexJpeg(
  width: number,
  height: number,
  variant: "diagonal" | "radial" | "checker",
  quality = 92,
): Promise<Buffer> {
  // Macro-structured lighting + subtle film grain so JPEG exceeds 18KB while preserving stable dHash
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const i = (y * width + x) * 3;
      const grain = (((x * 37 + y * 91) ^ (x * 13)) & 15) - 7;
      let r = 128;
      let g = 128;
      let b = 128;
      if (variant === "diagonal") {
        // Bright top-left sunlit studio sweep fading to dark bronze bottom-right + dark object block
        const sweep = 235 - (nx * 110 + ny * 95);
        const inObj = nx > 0.25 && nx < 0.72 && ny > 0.28 && ny < 0.8;
        r = inObj ? 58 + nx * 60 : sweep;
        g = inObj ? 48 + ny * 40 : sweep * 0.92;
        b = inObj ? 42 : sweep * 0.84;
      } else if (variant === "radial") {
        // Bright center spotlight on dark charcoal studio background
        const d = Math.hypot(nx - 0.5, ny - 0.5);
        const glow = Math.max(18, 240 - d * 360);
        r = glow;
        g = glow * 0.96;
        b = glow * 0.88;
      } else {
        // High-contrast 4-quadrant architectural light/dark split
        const left = nx < 0.48;
        const top = ny < 0.52;
        const lum = left === top ? 225 - nx * 40 : 32 + ny * 45;
        r = lum;
        g = lum * (left ? 0.95 : 1.02);
        b = lum * (top ? 0.86 : 1.05);
      }
      raw[i] = Math.max(0, Math.min(255, Math.round(r + grain)));
      raw[i + 1] = Math.max(0, Math.min(255, Math.round(g + grain)));
      raw[i + 2] = Math.max(0, Math.min(255, Math.round(b + grain)));
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality })
    .toBuffer();
}

let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let AssetModel: typeof import("../src/models").Asset;
let ProductModel: typeof import("../src/models").Product;
let TaskModel: typeof import("../src/models").Task;
let MembershipModel: typeof import("../src/models").Membership;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let claimTask: typeof import("../src/background/runtime").claimTask;
let computeImageDhash: typeof import("../src/services/asset-harvest.service").computeImageDhash;
let hammingDistance: typeof import("../src/services/asset-harvest.service").hammingDistance;
let matchesBlacklist: typeof import("../src/services/asset-harvest.service").matchesBlacklist;
let parseBlacklist: typeof import("../src/services/asset-harvest.service").parseBlacklist;
let safePublicHarvestUrl: typeof import("../src/services/asset-harvest.service").safePublicHarvestUrl;
let processAssetHarvest: typeof import("../src/services/asset-harvest.service").processAssetHarvest;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s67a-harvest-"));
  Object.assign(process.env, {
    NODE_ENV: "test",
    PUBLIC_URL: origin,
    STORAGE_ROOT: storage,
    STORAGE_DRIVER: "local",
    SMTP_HOST: "",
    CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  });
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" },
  });
  process.env.MONGODB_URI = mongo.getUri();
  await mongoose.connect(mongo.getUri());

  const { createApp } = await import("../src/app");
  const models = await import("../src/models");
  const tc = await import("../src/models/tenant-context");
  const rt = await import("../src/background/runtime");
  const svc = await import("../src/services/asset-harvest.service");
  AssetModel = models.Asset;
  ProductModel = models.Product;
  TaskModel = models.Task;
  MembershipModel = models.Membership;
  runWithTenant = tc.runWithTenant;
  claimTask = rt.claimTask;
  computeImageDhash = svc.computeImageDhash;
  hammingDistance = svc.hammingDistance;
  matchesBlacklist = svc.matchesBlacklist;
  parseBlacklist = svc.parseBlacklist;
  safePublicHarvestUrl = svc.safePublicHarvestUrl;
  processAssetHarvest = svc.processAssetHarvest;
  app = createApp();
});

test("S67-A pure: computeImageDhash deduplicates re-compressed variants and separates distinct compositions", async () => {
  const imgA1 = await makeComplexJpeg(1200, 900, "diagonal", 95);
  const imgA2 = await makeComplexJpeg(1200, 900, "diagonal", 78);
  const imgB = await makeComplexJpeg(1200, 900, "checker", 92);

  const hA1 = await computeImageDhash(imgA1);
  const hA2 = await computeImageDhash(imgA2);
  const hB = await computeImageDhash(imgB);

  assert.match(hA1, /^[a-f0-9]{16}$/);
  assert.ok(
    hammingDistance(hA1, hA2) <= 5,
    `Expected similar dHash <= 5, got ${hammingDistance(hA1, hA2)}`,
  );
  assert.ok(
    hammingDistance(hA1, hB) > 5,
    `Expected distinct dHash > 5, got ${hammingDistance(hA1, hB)}`,
  );
});

test("S67-A pure: safePublicHarvestUrl blocks SSRF private/loopback/metadata/credential/port URLs and preserves safe query strings", () => {
  const blocked = [
    "http://127.0.0.1/secret.jpg",
    "http://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/internal.png",
    "https://localhost/image.jpg",
    "https://printer.local/a.jpg",
    "https://api.internal/products.json",
    "https://user:pass@public-store.com/products.json",
    "https://public-store.com:8443/products.json",
    "ftp://public-store.com/a.jpg",
  ];
  for (const url of blocked) {
    assert.throws(
      () => safePublicHarvestUrl(url),
      /URL_UNSAFE/,
      `Expected SSRF URL to be blocked: ${url}`,
    );
  }

  const ok = safePublicHarvestUrl(
    "https://cdn.shopify.com/s/files/1/hero.jpg?v=1734001&width=1600#frag",
  );
  assert.equal(
    ok.href,
    "https://cdn.shopify.com/s/files/1/hero.jpg?v=1734001&width=1600",
  );

  const bl = parseBlacklist("treadmill, 跑步机；used\nbanner");
  assert.equal(matchesBlacklist("Commercial Treadmill Pro", bl), "treadmill");
  assert.equal(matchesBlacklist("Precision CNC Valve", bl), null);
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fs.rm(storage, { recursive: true, force: true });
});

async function register(orgName: string) {
  const cookies = new Map<string, string>();
  const email = `${randomUUID()}@example.invalid`;
  const sendReq = async (method: "GET" | "POST", url: string, data?: object) => {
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

test("S67-A HTTP + Worker: Shopify harvest enforces 4-stage quality/blacklist/dHash gates, binds product assets, and enforces RBAC & tenant isolation", async () => {
  const orgA = await register("Apex Precision A");
  const orgB = await register("Other Factory B");

  const productId = await runWithTenant(orgA.orgId, async () => {
    const prod = await ProductModel.create({
      name: "Titanium 5-Axis Manifold",
      sku: "TI-5AX-01",
      category: "CNC Parts",
      status: "active",
      assetIds: [],
    });
    return String(prod._id);
  });

  // SSRF URL rejected at HTTP boundary
  const badRes = await orgA.sendReq("POST", "/assets/harvest", {
    sourceMode: "direct_url",
    directUrls: ["http://127.0.0.1/leak.jpg"],
  });
  assert.equal(badRes.status, 400);
  assert.equal(badRes.body.error.code, "URL_UNSAFE");

  // Queue valid Shopify benchmark harvest attached to product
  const queued = await orgA.sendReq("POST", "/assets/harvest", {
    sourceMode: "shopify",
    domains: ["benchmark-machining.com"],
    keywords: "titanium manifold",
    exclusions: "plastic, toy",
    productId,
    limit: 6,
    minWidth: 1000,
  });
  assert.equal(queued.status, 202, queued.text);
  assertResponse("post", "/assets/harvest", 202, queued.body, queued.headers["content-type"]);
  const jobId = queued.body.data.id;

  // List & single read match OpenAPI contract; cross-tenant read gets 404
  const listRes = await orgA.sendReq("GET", "/assets/harvest-jobs");
  assert.equal(listRes.status, 200);
  assertResponse("get", "/assets/harvest-jobs", 200, listRes.body, listRes.headers["content-type"]);
  assert.equal(listRes.body.data.items.length, 1);

  const crossRead = await orgB.sendReq("GET", `/assets/harvest-jobs/${jobId}`);
  assert.equal(crossRead.status, 404);

  // Prepare deterministic image fixtures for all 4 filter stages
  const tinyBuf = Buffer.from("too-small-bytes");
  const lowResBuf = await makeComplexJpeg(640, 480, "diagonal", 92);
  const bannerBuf = await makeComplexJpeg(2200, 500, "radial", 92);
  const hdPrimary = await makeComplexJpeg(1200, 900, "diagonal", 94);
  const hdNearDup = await makeComplexJpeg(1200, 900, "diagonal", 76);
  const hdDistinct = await makeComplexJpeg(1280, 960, "checker", 92);

  const shopifyPayload = JSON.stringify({
    products: [
      {
        title: "Plastic Toy Model",
        product_type: "plastic",
        images: [{ src: "https://cdn.benchmark-machining.com/ignored.jpg" }],
      },
      {
        title: "Titanium Manifold 5-Axis",
        product_type: "CNC",
        images: [
          { src: "https://cdn.benchmark-machining.com/tiny.jpg" },
          { src: "https://cdn.benchmark-machining.com/lowres.jpg" },
          { src: "https://cdn.benchmark-machining.com/banner.jpg" },
        ],
      },
      {
        title: "Titanium Manifold Pro Series",
        product_type: "CNC",
        images: [
          { src: "https://cdn.benchmark-machining.com/hd-1.jpg" },
          { src: "https://cdn.benchmark-machining.com/hd-1-recomp.jpg" },
          { src: "https://cdn.benchmark-machining.com/hd-2.jpg" },
        ],
      },
    ],
  });

  const mockFetcher: PublicFetcher = async (url) => {
    if (url.includes("/products.json")) {
      return {
        status: 200,
        url,
        contentType: "application/json",
        body: Buffer.from(shopifyPayload),
      };
    }
    const map: Record<string, Buffer> = {
      "tiny.jpg": tinyBuf,
      "lowres.jpg": lowResBuf,
      "banner.jpg": bannerBuf,
      "hd-1.jpg": hdPrimary,
      "hd-1-recomp.jpg": hdNearDup,
      "hd-2.jpg": hdDistinct,
    };
    const key = Object.keys(map).find((k) => url.endsWith(k));
    assert.ok(key, `Unexpected URL requested: ${url}`);
    return { status: 200, url, contentType: "image/jpeg", body: map[key] };
  };

  // Claim queued heavy task and execute processAssetHarvest under tenant context
  const task = await claimTask(new Date(), "heavy");
  assert.ok(task && task.kind === "catalog.harvest");
  await runWithTenant(String(task.organizationId), async () => {
    await processAssetHarvest(task, { fetcher: mockFetcher });
  });

  const doneRes = await orgA.sendReq("GET", `/assets/harvest-jobs/${jobId}`);
  assert.equal(doneRes.status, 200);
  assertResponse("get", `/assets/harvest-jobs/${jobId}`, 200, doneRes.body, doneRes.headers["content-type"]);
  const job = doneRes.body.data;
  assert.equal(job.status, "complete");
  assert.equal(job.stage, "complete");
  assert.equal(job.stats.scanned, 3);
  assert.equal(job.stats.blockedBlacklist, 1);
  assert.equal(job.stats.skippedQualityOrDup, 4);
  assert.equal(job.stats.saved, 2);
  assert.equal(job.assetIds.length, 2);

  // Verify saved Assets metadata and Product auto-attachment
  await runWithTenant(orgA.orgId, async () => {
    const savedAssets = await AssetModel.find({ _id: { $in: job.assetIds } }).lean();
    assert.equal(savedAssets.length, 2);
    for (const a of savedAssets) {
      assert.equal(a.sourceKind, "shopify");
      assert.equal(a.sourceDomain, "benchmark-machining.com");
      assert.equal(a.purifyStatus, "raw");
      assert.ok(a.md5 && a.dhash);
      assert.notEqual(a.generatedConcept, true);
    }
    const prod = await ProductModel.findById(productId).lean();
    assert.equal(prod?.assetIds.length, 2);
  });

  // Clean up task queue & verify viewer RBAC gets 403
  await runWithTenant(orgA.orgId, async () => {
    await TaskModel.deleteMany({});
    await MembershipModel.updateOne(
      { userId: orgA.userId },
      { $set: { role: "viewer" } },
    );
  });
  const viewerRes = await orgA.sendReq("POST", "/assets/harvest", {
    sourceMode: "web_search",
    keywords: "cnc titanium",
  });
  assert.equal(viewerRes.status, 403);
});
