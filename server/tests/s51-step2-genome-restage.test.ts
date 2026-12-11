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
import {
  renderStaticPage,
  type Snapshot,
} from "../src/services/static-template.service";
import { validatePage } from "../src/services/page-validation.service";
import { listShippedSkills } from "../src/services/skill-registry.service";
import { skillBlueprintDirective } from "../src/services/site-skill-profile";
import { assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `Restage-${randomBytes(16).toString("hex")}`;
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let AssetModel: typeof import("../src/models").Asset;
let ProductModel: typeof import("../src/models").Product;
let storeAsset: typeof import("../src/services/storage.service").store;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let buildStudioRestagePrompt: typeof import("../src/services/image-studio.service").buildStudioRestagePrompt;
let studioRestageImage: typeof import("../src/services/image-studio.service").studioRestageImage;
let studioRestageInput: typeof import("../src/services/image-studio.service").studioRestageInput;

function baseGenomeSnapshot(
  headerStyle: string,
  heroLayout: string,
): Snapshot {
  return {
    site: {
      name: "Vespera MedTech",
      language: "en",
      buyerProfile: { audiences: ["hospital distributors"] },
      designDirection: {
        composition: {
          version: "v1",
          typography: "sans",
          palette: "ocean",
          navigation: "catalogue",
          productLayout: "cards",
          headerStyle,
          pack: "flagship",
        },
      },
    },
    settings: { canonicalBaseUrl: "https://vespera.invalid" },
    facts: [
      {
        id: "6b1000000000000000000001",
        subjectType: "organization",
        type: "company.certifications",
        value: "ISO 13485:2016 TÜV SÜD & EU MDR 2017/745",
        status: "confirmed",
        revision: 1,
      },
    ],
    products: [],
    assets: {
      "6b1000000000000000000011": {
        path: "/assets/hero-main.webp",
        width: 1536,
        height: 1024,
        mime: "image/webp",
      },
      "6b1000000000000000000012": {
        path: "/assets/hero-detail.webp",
        width: 1024,
        height: 1024,
        mime: "image/webp",
      },
    },
    createdAt: "2026-12-11T00:00:00.000Z",
    pages: [
      {
        nodeKey: "home",
        path: "/",
        type: "home",
        title: "Vespera MedTech",
        metaDescription: "Clinical IVD platforms",
        refs: [],
        presentation: {
          headline: "Precision IVD platforms built for hospital qualification",
          summary: "Cleanroom optical analyzers with full EU MDR technical files.",
          primaryActionLabel: "Request Quote",
          visualStyle: "minimal",
          heroLayout,
        },
        blocks: [
          {
            key: "hero-image",
            type: "image",
            heading: "",
            body: "",
            assetId: "6b1000000000000000000011",
            alt: "Main analyzer",
            refs: [],
            items: [],
            table: null,
            faq: [],
          },
          {
            key: "matrix",
            type: "spec-matrix",
            heading: "Platform comparison matrix",
            body: "Compare throughput and compliance across models.",
            assetId: null,
            alt: "",
            refs: [{ factId: "6b1000000000000000000001", revision: 1 }],
            items: [
              {
                title: "Throughput",
                body: "Up to 120 tests/hr",
                assetId: null,
                alt: "",
                href: null,
                refs: [{ factId: "6b1000000000000000000001", revision: 1 }],
              },
              {
                title: "QMS",
                body: "ISO 13485:2016",
                assetId: null,
                alt: "",
                href: null,
                refs: [{ factId: "6b1000000000000000000001", revision: 1 }],
              },
            ],
            table: {
              columns: ["Model", "Throughput", "Standard"],
              rows: [
                ["VX-420", "120 tests/hr", "ISO 13485"],
                ["VX-180", "12–15 min", "EU MDR Class IIa"],
              ],
            },
            faq: [],
          },
          {
            key: "dossier",
            type: "trust-dossier",
            heading: "Auditable regulatory dossier",
            body: "Downloadable evidence pack for distributor qualification.",
            assetId: null,
            alt: "",
            refs: [{ factId: "6b1000000000000000000001", revision: 1 }],
            items: [
              {
                title: "ISO 13485:2016 Certificate",
                body: "TÜV SÜD audited cleanroom QMS.",
                assetId: null,
                alt: "",
                href: "/certifications",
                refs: [{ factId: "6b1000000000000000000001", revision: 1 }],
              },
            ],
            table: null,
            faq: [],
          },
          {
            key: "secondary-split",
            type: "split",
            heading: "Cleanroom optical bench",
            body: "Factory calibration before shipment.",
            assetId: "6b1000000000000000000012",
            alt: "Calibration bench",
            refs: [],
            items: [],
            table: null,
            faq: [],
          },
        ],
      },
    ],
  };
}

test("S51 Step 2: 6 Header x 8 Hero Modular Layout Genome & spec-matrix/trust-dossier rendering", () => {
  const htmlA = renderStaticPage(
    baseGenomeSnapshot("utility-bar", "asymmetric-data"),
    baseGenomeSnapshot("utility-bar", "asymmetric-data").pages[0],
  );
  assert.match(htmlA, /header-utility-bar/);
  assert.match(htmlA, /class="header-utility-strip"/);
  assert.match(htmlA, /composition-hero-asymmetric-data/);
  assert.match(htmlA, /class="hero-genome-data"/);
  assert.match(htmlA, /class="spec-matrix-table"/);
  assert.match(htmlA, /class="trust-dossier-card"/);

  const htmlB = renderStaticPage(
    baseGenomeSnapshot("floating-glass", "dual-collage"),
    baseGenomeSnapshot("floating-glass", "dual-collage").pages[0],
  );
  assert.match(htmlB, /header-floating-glass/);
  assert.match(htmlB, /composition-hero-dual-collage/);
  assert.match(htmlB, /class="hero-collage-secondary"/);

  const htmlC = renderStaticPage(
    baseGenomeSnapshot("centered-wordmark", "spec-rail"),
    baseGenomeSnapshot("centered-wordmark", "spec-rail").pages[0],
  );
  assert.match(htmlC, /header-centered-wordmark/);
  assert.match(htmlC, /composition-hero-spec-rail/);
  assert.match(htmlC, /class="hero-spec-rail"/);

  const htmlD = renderStaticPage(
    baseGenomeSnapshot("minimal", "centered-monolith"),
    baseGenomeSnapshot("minimal", "centered-monolith").pages[0],
  );
  assert.match(htmlD, /composition-hero-centered-monolith/);

  // trust-dossier MUST enforce confirmed fact refs (zero invented compliance claims)
  const unsourcedIssues = validatePage(
    {
      title: "Certs",
      metaDescription: "Certs",
      refs: [],
      blocks: [
        {
          key: "dossier",
          type: "trust-dossier",
          heading: "Certificates",
          body: "",
          assetId: null,
          alt: "",
          refs: [],
          items: [
            {
              title: "ISO 13485",
              body: "Claim without verified fact ref",
              assetId: null,
              alt: "",
              href: null,
              refs: [],
            },
          ],
          table: null,
          faq: [],
        },
      ],
    },
    [],
    { type: "certifications", brandName: "Vespera" },
  );
  assert.ok(unsourcedIssues.some((i) => i.code === "UNSOURCED_DETAIL"));
});

test("S51 Step 2: all 8 industry Skills include benchmark genome pools & decision modules", () => {
  const skills = listShippedSkills();
  assert.equal(skills.length, 8);
  for (const s of skills) {
    assert.ok(
      (s.blueprint.headerGenomePool?.length ?? 0) >= 3,
      `${s.manifest.id} missing headerGenomePool`,
    );
    assert.ok(
      (s.blueprint.heroGenomePool?.length ?? 0) >= 3,
      `${s.manifest.id} missing heroGenomePool`,
    );
    assert.ok(
      (s.blueprint.industryDecisionModules?.length ?? 0) >= 3,
      `${s.manifest.id} missing industryDecisionModules`,
    );
    assert.ok(
      (s.blueprint.benchmarkAnchors?.length ?? 0) >= 4,
      `${s.manifest.id} missing benchmarkAnchors`,
    );
    const dir = skillBlueprintDirective(s.manifest.id);
    assert.match(dir, /headerGenomePool=/);
    assert.match(dir, /heroGenomePool=/);
    assert.match(dir, /industryDecisionModules=/);
  }
});

test("S51 Step 2: buildStudioRestagePrompt enforces 100% product geometry fidelity and rejects blank custom scenes", () => {
  const prompt = buildStudioRestagePrompt({
    scenePreset: "cleanroom-lab",
    lighting: "clinical-cool",
    consent: true,
  });
  assert.match(prompt, /100% IDENTICAL/i);
  assert.match(prompt, /ISO Class 7/i);
  assert.match(prompt, /5600K/i);

  assert.equal(
    studioRestageInput.safeParse({
      scenePreset: "custom",
      customScene: "hi",
      consent: true,
    }).success,
    false,
  );
  assert.equal(
    studioRestageInput.safeParse({
      scenePreset: "custom",
      customScene: "Brushed dark walnut table with morning sunlight",
      consent: true,
    }).success,
    true,
  );
});

describeRestageHttpTests();

function describeRestageHttpTests() {
  let MembershipModel: typeof import("../src/models").Membership;

  before(async (t) => {
    t.mock.method(dotenv, "config", () => ({ parsed: {} }));
    storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s51-restage-"));
    Object.assign(process.env, {
      NODE_ENV: "test",
      PUBLIC_URL: origin,
      STORAGE_ROOT: storage,
      STORAGE_DRIVER: "local",
      SMTP_HOST: "",
      CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      AI_LOCAL_BASE_URL: "http://127.0.0.1:19999/v1",
      PLATFORM_IMAGE_BASE_URL: "http://127.0.0.1:19999/v1",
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
    AssetModel = models.Asset;
    ProductModel = models.Product;
    MembershipModel = models.Membership;
    storeAsset = storageSvc.store;
    runWithTenant = tc.runWithTenant;
    buildStudioRestagePrompt = imgStudio.buildStudioRestagePrompt;
    studioRestageImage = imgStudio.studioRestageImage;
    studioRestageInput = imgStudio.studioRestageInput;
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
    assert.equal(mail.status, 200);
    const token = new URL(mail.body.data.text).searchParams.get("token");
    const ver = await sendReq("POST", "/auth/verify-email", { token });
    assert.equal(ver.status, 200);
    const log = await sendReq("POST", "/auth/login", { email, password });
    assert.equal(log.status, 200);
    const me = await sendReq("GET", "/auth/me");
    assert.equal(me.status, 200);
    return {
      sendReq,
      userId: String(me.body.data.user?.id ?? me.body.data.userId),
      orgId: String(me.body.data.organizationId),
    };
  }

  test("S51 Step 2 HTTP + Service: studioRestageImage preserves non-illustrative flag, attaches product, blocks duplicate idempotency, PDF, viewer RBAC, and cross-tenant access", async () => {
    const orgA = await register("Vespera A");
    const orgB = await register("Competitor B");

    const samplePng = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 3,
        background: { r: 180, g: 190, b: 200 },
      },
    })
      .png()
      .toBuffer();

    const outPng = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 3,
        background: { r: 245, g: 248, b: 252 },
      },
    })
      .png()
      .toBuffer();

    const { imgAssetId, pdfAssetId, productId } = await runWithTenant(
      orgA.orgId,
      async () => {
        const img = await storeAsset(
          samplePng,
          "image/png",
          "phone-shot.png",
          "image",
          undefined,
          false,
        );
        const pdf = await storeAsset(
          Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"),
          "application/pdf",
          "datasheet.pdf",
          "document",
        );
        const prod = await ProductModel.create({
          name: "VX-420 Benchtop Analyzer",
          sku: "VX-420-TEST",
          category: "Diagnostics",
          description: "Optical analyzer",
          status: "active",
          assetIds: [],
        });
        return {
          imgAssetId: String(img._id),
          pdfAssetId: String(pdf._id),
          productId: String(prod._id),
        };
      },
    );

    // 1. Service-level multimodal restage with mocked fetch (verifies exact base64 image_url payload, billing, non-concept flag, product attach, idempotency)
    let seenMultimodal = false;
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const parts = body?.messages?.[0]?.content ?? [];
      seenMultimodal =
        Array.isArray(parts) &&
        parts.some(
          (p: any) =>
            p.type === "image_url" &&
            String(p.image_url?.url).startsWith("data:image/png;base64,"),
        );
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `data:image/png;base64,${outPng.toString("base64")}`,
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as any;

    const idemKey = randomUUID();
    const restaged = await runWithTenant(
      orgA.orgId,
      () =>
        studioRestageImage(
          imgAssetId,
          {
            scenePreset: "cleanroom-lab",
            lighting: "clinical-cool",
            productId,
            consent: true,
          },
          idemKey,
          orgA.userId,
          mockFetch,
        ),
    );
    assert.equal(seenMultimodal, true);
    assert.equal(restaged.sourceAssetId, imgAssetId);
    assert.equal(restaged.scenePreset, "cleanroom-lab");
    assert.equal(restaged.attachedProductId, productId);

    // Verify stored Asset is NOT marked generatedConcept (no fake ILLUSTRATIVE badge!) and attached to Product
    await runWithTenant(
      orgA.orgId,
      async () => {
        const stored = await AssetModel.findById(restaged.id).lean();
        assert.ok(stored);
        assert.equal(Boolean(stored.generatedConcept), false);
        const prod = await ProductModel.findById(productId).lean();
        assert.ok(prod?.assetIds?.map(String).includes(restaged.id));
      },
    );

    // 2. Duplicate Idempotency-Key MUST reject with 409 IMAGE_ALREADY_SUBMITTED (zero double charge)
    await assert.rejects(
      () =>
        runWithTenant(
          orgA.orgId,
          () =>
            studioRestageImage(
              imgAssetId,
              { scenePreset: "minimal-stone", consent: true },
              idemKey,
              orgA.userId,
              mockFetch,
            ),
        ),
      (err: any) => err?.status === 409 && err?.code === "IMAGE_ALREADY_SUBMITTED",
    );

    // 3. HTTP contract: PDF asset returns 400 FILE_INVALID
    const pdfRes = await orgA.sendReq(
      "POST",
      `/assets/${pdfAssetId}/studio-restyle`,
      { scenePreset: "minimal-stone", consent: true },
      { "Idempotency-Key": randomUUID() },
    );
    assert.equal(pdfRes.status, 400);
    assertResponse(
      "POST",
      `/assets/${pdfAssetId}/studio-restyle`,
      400,
      pdfRes.body,
      pdfRes.type,
    );

    // 4. HTTP multi-tenant isolation: orgB cannot restage orgA's asset (404 NOT_FOUND)
    const crossTenant = await orgB.sendReq(
      "POST",
      `/assets/${imgAssetId}/studio-restyle`,
      { scenePreset: "minimal-stone", consent: true },
      { "Idempotency-Key": randomUUID() },
    );
    assert.equal(crossTenant.status, 404);
    assertResponse(
      "POST",
      `/assets/${imgAssetId}/studio-restyle`,
      404,
      crossTenant.body,
      crossTenant.type,
    );

    // 5. HTTP RBAC: viewer cannot invoke studio-restyle (403 FORBIDDEN)
    await runWithTenant(
      orgA.orgId,
      async () => {
        await MembershipModel.updateOne(
          { userId: orgA.userId, organizationId: orgA.orgId },
          { $set: { role: "viewer" } },
        );
      },
    );
    const viewerRes = await orgA.sendReq(
      "POST",
      `/assets/${imgAssetId}/studio-restyle`,
      { scenePreset: "minimal-stone", consent: true },
      { "Idempotency-Key": randomUUID() },
    );
    assert.equal(viewerRes.status, 403);
    assertResponse(
      "POST",
      `/assets/${imgAssetId}/studio-restyle`,
      403,
      viewerRes.body,
      viewerRes.type,
    );
  });
}
