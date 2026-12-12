import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import supertest from "supertest";
import {
  renderStaticPage,
  type Snapshot,
} from "../src/services/static-template.service";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `S53Test-${randomBytes(16).toString("hex")}`;
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let buildProductDatasheetPdf: typeof import("../src/services/pdf-datasheet.service").buildProductDatasheetPdf;
let buildLlmsTxt: typeof import("../src/services/geo-growth.service").buildLlmsTxt;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s53-step4-"));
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
  process.env.MONGODB_URI = mongo.getUri("globalsite");
  await (await import("../src/db")).connectDatabase(process.env.MONGODB_URI);

  models = await import("../src/models");
  ({ runWithTenant } = await import("../src/models/tenant-context"));
  ({ buildProductDatasheetPdf } = await import(
    "../src/services/pdf-datasheet.service"
  ));
  ({ buildLlmsTxt } = await import("../src/services/geo-growth.service"));
  app = (await import("../src/app")).createApp();
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fs.rm(storage, { recursive: true, force: true });
});

async function registerOrg(orgName: string) {
  const cookies = new Map<string, string>();
  const email = `${randomUUID()}@example.invalid`;
  const req = async (
    method: "GET" | "POST" | "PUT" | "PATCH",
    url: string,
    body?: object,
    key?: string,
  ) => {
    const api = supertest(app);
    const fn = {
      GET: api.get,
      POST: api.post,
      PUT: api.put,
      PATCH: api.patch,
    }[method];
    let r = fn("/api/v1" + url)
      .set("Origin", origin)
      .set(
        "Cookie",
        [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
      );
    if (method !== "GET" && cookies.get("gs_csrf")) {
      r = r.set("X-CSRF-Token", cookies.get("gs_csrf")!);
    }
    if (key) r = r.set("Idempotency-Key", key);
    if (body !== undefined) r = r.send(body);
    const res = await r;
    for (const line of (res.headers["set-cookie"] ?? []) as string[]) {
      const [k, v] = line.split(";")[0].split("=");
      cookies.set(k, v);
    }
    return res;
  };

  const reg = await req("POST", "/auth/register", {
    email,
    password,
    name: orgName,
    organizationName: orgName,
    locale: "en",
  });
  assert.equal(reg.status, 202, reg.text);
  const mail = await req("GET", `/dev/mail/${reg.body.data.devReceipt}`);
  const token = new URL(mail.body.data.text).searchParams.get("token");
  assert.equal((await req("POST", "/auth/verify-email", { token })).status, 200);
  assert.equal((await req("POST", "/auth/login", { email, password })).status, 200);
  const me = await req("GET", "/auth/me");
  return {
    req,
    userId: String(me.body.data.user.id),
    orgId: String(me.body.data.organizationId),
  };
}

test("S53 Step 4: rich GEO JSON-LD, hreflang + locale switcher, context-aware WhatsApp, PDF datasheet CTA & llms.txt", () => {
  const pdfId = "6b3000000000000000000099";
  const prodId = "6b3000000000000000000010";
  const snap: Snapshot = {
    site: {
      name: "Vespera Diagnostics",
      language: "en",
      businessBrief: "ISO 13485 clinical analyzers for global hospital distributors.",
      brandChannels: {
        whatsapp: "+8613800138000",
        email: "sales@vespera.example",
        phone: "+86 512 6600 8888",
        linkedin: "https://www.linkedin.com/company/vespera-diagnostics",
      },
      buyerProfile: { audiences: ["hospital distributors"] },
    },
    settings: {
      canonicalBaseUrl: "https://www.vespera.example",
      alternateSites: [
        { language: "en", canonicalBaseUrl: "https://www.vespera.example", name: "Vespera EN" },
        { language: "de", canonicalBaseUrl: "https://de.vespera.example", name: "Vespera DE" },
      ],
    },
    facts: [
      {
        id: "6b3000000000000000000001",
        revision: 1,
        type: "company.certifications",
        value: "ISO 13485:2016 & CE-IVDR",
        subjectType: "organization",
        subjectId: null,
      },
    ],
    products: [
      {
        id: prodId,
        name: "VX-420 Benchtop Analyzer",
        sku: "VX-420",
        category: "Diagnostics",
        summary: "Compact optical benchtop analyzer.",
        assetIds: [pdfId],
      },
    ],
    pages: [
      {
        nodeKey: "home",
        path: "/",
        type: "home",
        productId: null,
        title: "Vespera Diagnostics",
        metaDescription: "Clinical diagnostic analyzers for hospital labs.",
        refs: [],
        blocks: [
          {
            key: "intro",
            type: "text",
            heading: "Clinical Analyzers",
            body: "ISO 13485 manufacturing.",
            table: null,
            faq: [],
            assetId: null,
            alt: "",
            refs: [],
          },
        ],
      },
      {
        nodeKey: "vx-420",
        path: "/products/vx-420",
        type: "product",
        productId: prodId,
        title: "VX-420 Benchtop Analyzer",
        metaDescription: "High-throughput benchtop analyzer with modular optics.",
        refs: [],
        blocks: [
          {
            key: "specs",
            type: "specs",
            heading: "Technical Specifications",
            body: "Verified test throughput and optics.",
            table: {
              columns: ["Parameter", "Specification"],
              rows: [
                ["Throughput", "420 tests/hour"],
                ["Footprint", "580 x 460 mm"],
              ],
            },
            faq: [],
            assetId: null,
            alt: "",
            refs: [],
          },
        ],
      },
    ],
    assets: {
      [pdfId]: {
        path: "/assets/vx-420-datasheet.pdf",
        width: 0,
        height: 0,
        mime: "application/pdf",
      },
    },
    createdAt: new Date().toISOString(),
  };

  // Home page checks: WebSite JSON-LD + hreflang + locale switcher
  const homeHtml = renderStaticPage(snap, snap.pages[0]);
  assert.match(homeHtml, /"@type":"WebSite"/);
  assert.match(homeHtml, /"sameAs":\["https:\/\/www\.linkedin\.com\/company\/vespera-diagnostics"\]/);
  assert.match(homeHtml, /<link rel="alternate" hreflang="de" href="https:\/\/de\.vespera\.example\/">/);
  assert.match(homeHtml, /<link rel="alternate" hreflang="x-default" href="https:\/\/www\.vespera\.example\/">/);
  assert.match(homeHtml, /class="locale-switcher"/);

  // Product page checks: rich Product JSON-LD (SKU + additionalProperty) + PDF Datasheet CTA + context-aware WhatsApp
  const prodHtml = renderStaticPage(snap, snap.pages[1]);
  assert.match(prodHtml, /"sku":"VX-420"/);
  assert.match(prodHtml, /"additionalProperty":\[/);
  assert.match(prodHtml, /420 tests\/hour/);
  assert.match(prodHtml, /class="datasheet-download-btn" href="\/assets\/vx-420-datasheet\.pdf"/);
  assert.match(prodHtml, /https:\/\/wa\.me\/8613800138000\?text=[^"]*VX-420/);
  assert.match(prodHtml, /mailto:sales@vespera\.example\?subject=[^"]*VX-420/);

  // Rich llms.txt check
  const llms = buildLlmsTxt(snap);
  assert.match(llms, /^# Vespera Diagnostics/m);
  assert.match(llms, /## Verified Company Facts/);
  assert.match(llms, /ISO 13485:2016 & CE-IVDR/);
  assert.match(llms, /## Product Catalog/);
  assert.match(llms, /VX-420 Benchtop Analyzer \(SKU: VX-420\)/);
  assert.match(llms, /## Multilingual Editions/);
  assert.match(llms, /DE: https:\/\/de\.vespera\.example/);

  // Pure PDF 1.4 Datasheet output check
  const pdf = buildProductDatasheetPdf({
    brandName: "Vespera Diagnostics",
    brandHex: "#14242b",
    productName: "VX-420 Benchtop Analyzer",
    sku: "VX-420",
    category: "Diagnostics",
    description: "Benchtop optical analyzer for clinical laboratories.",
    specs: [{ label: "Throughput", value: "420 tests/hour" }],
    facts: [{ label: "Certifications", value: "ISO 13485:2016" }],
    contactLine: "sales@vespera.example",
    websiteUrl: "https://www.vespera.example",
  });
  const pdfStr = pdf.toString("latin1");
  assert.ok(pdfStr.startsWith("%PDF-1.4\n"));
  assert.match(pdfStr, /VX-420 Benchtop Analyzer/);
  assert.match(pdfStr, /xref\n0 7\n/);
  assert.match(pdfStr, /%%EOF\n$/);
});

test("S53 Step 4 HTTP: PDF datasheet generation, llms-preview, GEO landing page expansion, 1-click locale clone, RBAC & tenant isolation", async () => {
  const orgA = await registerOrg("Vespera S53 A");
  const orgB = await registerOrg("Competitor S53 B");

  // Create Product
  const prodRes = await orgA.req("POST", "/products", {
    name: "VX-420 Benchtop Analyzer",
    sku: "VX-420",
    category: "Diagnostics",
    moq: "5 units",
    leadTime: "14 days",
    status: "active",
    specs: [{ code: "throughput", name: "Throughput", value: "420", unit: "tests/hour" }],
    certifications: ["ISO 13485"],
    assetIds: [],
  });
  assert.equal(prodRes.status, 201, prodRes.text);
  const productId = String(prodRes.body.data.id);

  // Create Site + Plan + Home page
  const siteRes = await orgA.req("POST", "/sites", {
    name: "Vespera Diagnostics",
    templateId: "machinery",
    targetMarkets: ["Germany"],
    language: "en",
    brandColor: "#14242b",
    logoId: null,
    productIds: [productId],
  });
  assert.equal(siteRes.status, 201, siteRes.text);
  const siteId = String(siteRes.body.data.id);

  const planRes = await orgA.req("PUT", `/sites/${siteId}/plan`, {
    revision: siteRes.body.data.planRevision,
    nodes: [
      {
        key: "home",
        type: "home",
        path: "/",
        title: "Vespera Diagnostics",
        parentKey: null,
        productId: null,
        keywords: ["clinical analyzer"],
        intent: "source",
      },
    ],
    keywords: [],
    clusters: [],
  });
  assert.equal(planRes.status, 200, planRes.text);
  assert.equal(
    (await orgA.req("POST", `/sites/${siteId}/pages`, { nodeKey: "home" })).status,
    201,
  );

  // 1. Generate PDF Datasheet & verify attachment to product + OpenAPI contract
  const dsRes = await orgA.req("POST", `/products/${productId}/datasheet`, {
    siteId,
  });
  assert.equal(dsRes.status, 201, dsRes.text);
  assertResponse("POST", `/products/${productId}/datasheet`, 201, dsRes.body, dsRes.type);
  assert.match(dsRes.body.data.fileName, /vx-420-datasheet\.pdf/);
  assert.ok(dsRes.body.data.bytes > 500);
  const prodCheck = await orgA.req("GET", `/products/${productId}`);
  assert.ok(prodCheck.body.data.assetIds.includes(dsRes.body.data.assetId));

  // 2. Expand GEO long-tail landing pages + OpenAPI contract
  const geoRes = await orgA.req("POST", `/sites/${siteId}/geo-landing-pages`, {
    topics: [
      {
        title: "ISO 13485 OEM Benchtop Analyzers for Germany",
        keyword: "OEM benchtop IVD analyzer Germany",
        targetMarket: "Germany",
        productId,
      },
    ],
  });
  assert.equal(geoRes.status, 201, geoRes.text);
  assertResponse("POST", `/sites/${siteId}/geo-landing-pages`, 201, geoRes.body, geoRes.type);
  assert.equal(geoRes.body.data.createdPages.length, 1);
  assert.match(geoRes.body.data.createdPages[0].path, /^\/solutions\//);

  // 3. Preview llms.txt + OpenAPI contract
  const llmsRes = await orgA.req("GET", `/sites/${siteId}/llms-preview`);
  assert.equal(llmsRes.status, 200, llmsRes.text);
  assertResponse("GET", `/sites/${siteId}/llms-preview`, 200, llmsRes.body, llmsRes.type);
  assert.match(llmsRes.body.data.llmsTxt, /Vespera Diagnostics/);
  assert.match(llmsRes.body.data.llmsTxt, /VX-420/);
  assert.equal(llmsRes.body.data.pageCount, 2);

  // 4. 1-Click Clone Multilingual Site (EN -> DE) + duplicate guard + OpenAPI contract
  const cloneRes = await orgA.req("POST", `/sites/${siteId}/clone-locale`, {
    targetLanguage: "de",
  });
  assert.equal(cloneRes.status, 201, cloneRes.text);
  assertResponse("POST", `/sites/${siteId}/clone-locale`, 201, cloneRes.body, cloneRes.type);
  assert.equal(cloneRes.body.data.site.language, "de");
  assert.equal(cloneRes.body.data.clonedPages, 2);
  assert.equal(cloneRes.body.data.site.isLocaleClone, true);
  assert.ok(cloneRes.body.data.localeGroupId);

  // Duplicate clone to same target language -> 409 LOCALE_ALREADY_EXISTS
  const dupClone = await orgA.req("POST", `/sites/${siteId}/clone-locale`, {
    targetLanguage: "de",
  });
  assert.equal(dupClone.status, 409);

  // Cross-tenant isolation -> 404
  assert.equal(
    (await orgB.req("POST", `/products/${productId}/datasheet`, {})).status,
    404,
  );
  assert.equal(
    (await orgB.req("POST", `/sites/${siteId}/clone-locale`, { targetLanguage: "es" }))
      .status,
    404,
  );
  assert.equal((await orgB.req("GET", `/sites/${siteId}/llms-preview`)).status, 404);

  // S62 only the clone may queue translated drafts. Check the deployed HTTP schema.
  const cloneId = String(cloneRes.body.data.site.id);
  const url = "/sites/" + cloneId + "/translate-drafts";
  const key = randomUUID();
  const consent = { consent: true };
  const linked = await orgA.req("GET", "/sites");
  assertResponse("GET", "/sites", 200, linked.body, linked.type);
  assert.equal(
    linked.body.data.items.find((x: { id: string }) => x.id === siteId)
      .isLocaleClone,
    false,
  );
  assert.equal(
    linked.body.data.items.find((x: { id: string }) => x.id === cloneId)
      .isLocaleClone,
    true,
  );
  for (const body of [
    {},
    { consent: false },
    { ...consent, targetLanguage: "de" },
  ]) {
    const invalid = await orgA.req("POST", url, body, key);
    assert.equal(invalid.status, 400);
    assertResponse("POST", url, 400, invalid.body, invalid.type);
  }
  assert.equal((await orgA.req("POST", url, consent)).status, 400);
  assert.equal(
    (
      await orgA.req(
        "POST",
        "/sites/" + siteId + "/translate-drafts",
        consent,
        key,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await orgA.req(
        "POST",
        "/sites/" + cloneId + "/agent-runs",
        { step: "translate", consent: true },
        key,
      )
    ).status,
    400,
  );
  assert.equal((await orgB.req("POST", url, consent, key)).status, 404);
  assertRequest("POST", url, consent);
  const queued = await orgA.req("POST", url, consent, key);
  assert.equal(queued.status, 202, queued.body.error?.code);
  assertResponse("POST", url, 202, queued.body, queued.type);
  const run = queued.body.data;
  assert.equal(run.step, "translate");
  assert.equal(run.steps.length, 2);
  assert.equal(
    (await orgA.req("POST", url, consent, key)).body.data.id,
    run.id,
  );
  const { processSiteAgent } = await import(
    "../src/services/site-agents.service"
  );
  const { reserve, settle } = await import("../src/services/usage.service");
  await runWithTenant(orgA.orgId, async () => {
    const claim = async (id: string) => {
      const task = await models.Task.findOneAndUpdate(
        { kind: "site.agent", "payload.runId": id },
        {
          $set: {
            status: "running",
            owner: "test",
            leaseUntil: new Date(Date.now() + 60000),
          },
          $inc: { fencingToken: 1, attempts: 1 },
        },
        { new: true },
      );
      assert.ok(task);
      return task;
    };
    const task = await claim(run.id);
    const ops = new Set<string>();
    const stale = { ...task.toObject(), fencingToken: task.fencingToken - 1 };
    assert.equal(
      (
        await processSiteAgent(stale, async () => {
          throw Error("unexpected call");
        })
      ).error,
      "LEASE_LOST",
    );
    const outcome = await processSiteAgent(
      task,
      async (_system, raw, op, save) => {
        const input = raw as { segments: string[]; targetLanguage: string };
        assert.equal(input.targetLanguage, "de");
        assert.ok(await reserve("ai_tokens", 500, op));
        ops.add(op);
        const result = {
          output: {
            translations: input.segments.map((x) =>
              x.replace("Vespera", "Marke").replace("Overview", "Überblick"),
            ),
          },
          tokens: 35,
        };
        await save(result);
        await settle("ai_tokens", op, result.tokens);
        return result;
      },
    );
    assert.equal(outcome.status, "done", outcome.error);
    assert.equal(ops.size, 2);
    assert.equal(
      await models.UsageRecord.countDocuments({
        operationId: { $in: [...ops] },
        state: "settled",
      }),
      2,
    );
    assert.equal(
      await models.SitePage.countDocuments({
        siteId: cloneId,
        reviewStatus: "draft",
        revision: 2,
      }),
      2,
    );
    assert.equal(
      (await models.SitePage.findOne({ siteId: cloneId, nodeKey: "home" }))
        ?.title,
      "Marke Diagnostics",
    );
    assert.equal(
      (await models.SitePage.findOne({ siteId, nodeKey: "home" }))?.title,
      "Vespera Diagnostics",
    );
    await models.SitePage.updateOne(
      { siteId: cloneId, nodeKey: "home" },
      { $set: { reviewStatus: "approved" } },
    );
    // A known, unsafe response is metered once, never applied. Only an explicit
    // retry may dispatch again. Unknown outcomes are absorbed by the platform.
    const unsafe = await orgA.req("POST", url, consent, randomUUID());
    const unsafeId = unsafe.body.data.id;
    let unsafeOp = "";
    const rejected = await processSiteAgent(
      await claim(unsafeId),
      async (_s, raw, op, save) => {
        unsafeOp = op;
        assert.ok(await reserve("ai_tokens", 500, op));
        const result = {
          output: {
            translations: (raw as { segments: string[] }).segments.map(
              (s) => s + " 9000",
            ),
          },
          tokens: 21,
        };
        await save(result);
        await settle("ai_tokens", op, result.tokens);
        return result;
      },
    );
    assert.equal(rejected.error, "TRANSLATION_UNSAFE");
    assert.equal(
      (await models.UsageRecord.findOne({ operationId: unsafeOp }))?.state,
      "settled",
    );
    assert.equal(
      await models.SitePage.countDocuments({ siteId: cloneId, revision: 2 }),
      2,
    );
    const retryUrl = "/agent-runs/" + unsafeId + "/retry";
    assert.equal((await orgA.req("POST", retryUrl, {})).status, 400);
    const retry = await orgA.req("POST", retryUrl, consent);
    assert.equal(retry.status, 202);
    assertResponse("POST", retryUrl, 202, retry.body, retry.type);
    const { AiUsageUnknownError } = await import(
      "../src/services/ai-usage-unknown"
    );
    let lostOp = "";
    const retryTask = await models.Task.findOneAndUpdate(
      { operationId: "site-agent:" + unsafeId + ":1" },
      {
        $set: {
          status: "running",
          owner: "test",
          leaseUntil: new Date(Date.now() + 60000),
        },
        $inc: { fencingToken: 1, attempts: 1 },
      },
      { new: true },
    );
    assert.ok(retryTask);
    const lost = await processSiteAgent(retryTask, async (_s, _i, op) => {
      lostOp = op;
      assert.ok(await reserve("ai_tokens", 500, op));
      throw new AiUsageUnknownError("timeout");
    });
    assert.equal(lost.status, "pending");
    assert.notEqual(lostOp, unsafeOp);
    const record = await models.UsageRecord.findOne({ operationId: lostOp });
    assert.equal(record?.state, "released");
    assert.equal(record?.absorbed, true);
    assert.equal(
      (await orgA.req("POST", "/agent-runs/" + unsafeId + "/cancel", {}))
        .status,
      202,
    );
    const second = await orgA.req("POST", url, consent, randomUUID());
    assert.equal(second.body.data.steps.length, 1);
    await models.SitePage.updateMany(
      { siteId: cloneId },
      { $set: { reviewStatus: "approved" } },
    );
    const blocked = await processSiteAgent(
      await claim(second.body.data.id),
      async () => {
        throw Error("unexpected call");
      },
    );
    assert.equal(blocked.error, "SOURCE_CHANGED");
    assert.equal(
      await models.SitePage.countDocuments({
        siteId: cloneId,
        reviewStatus: "approved",
        revision: 2,
      }),
      2,
    );
  });
  assert.equal(
    (await orgA.req("POST", url, consent, key)).body.data.id,
    run.id,
  );
  assert.equal(
    (await orgA.req("POST", url, consent, randomUUID())).status,
    409,
  );

  const { demoId, oldId } = await runWithTenant(orgA.orgId, async () => {
    const demo = await models.Site.create({
      name: "Demo",
      demoOnly: true,
      isLocaleClone: true,
      localeGroupId: randomUUID(),
    });
    const legacy = await models.Site.create({
      name: "Older edition",
      language: "pt",
      localeGroupId: randomUUID(),
    });
    await models.AuditLog.create({
      action: "site.locale_cloned",
      targetId: String(legacy._id),
      actorId: orgA.userId,
    });
    return { demoId: String(demo._id), oldId: String(legacy._id) };
  });
  const legacyList = await orgA.req("GET", "/sites");
  assert.equal(
    legacyList.body.data.items.find((x: { id: string }) => x.id === oldId)
      .isLocaleClone,
    true,
  );
  const demo = await orgA.req(
    "POST",
    "/sites/" + demoId + "/translate-drafts",
    consent,
    randomUUID(),
  );
  assert.equal(demo.status, 409);
  assert.equal(demo.body.error.code, "DEMO_ONLY");

  // Viewer RBAC -> 403
  await runWithTenant(orgA.orgId, async () => {
    await models.Membership.updateOne(
      { userId: orgA.userId, organizationId: orgA.orgId },
      { $set: { role: "viewer" } },
    );
  });
  assert.equal(
    (await orgA.req("POST", url, consent, randomUUID())).status,
    403,
  );
  assert.equal(
    (await orgA.req("POST", `/products/${productId}/datasheet`, {})).status,
    403,
  );
  assert.equal(
    (
      await orgA.req("POST", `/sites/${siteId}/clone-locale`, {
        targetLanguage: "fr",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await orgA.req("POST", `/sites/${siteId}/geo-landing-pages`, {
        topics: [{ title: "Test Topic", keyword: "test kw" }],
      })
    ).status,
    403,
  );
});
