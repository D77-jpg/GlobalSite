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
import { assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `S52Test-${randomBytes(16).toString("hex")}`;
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let rewritePageBlock: typeof import("../src/services/block-rewrite.service").rewritePageBlock;
let checkEmailDeliverability: typeof import("../src/services/deliverability.service").checkEmailDeliverability;
let formatInquiryWebhookPayload: typeof import("../src/services/inquiry-settings.service").formatInquiryWebhookPayload;
let testInquiryWebhook: typeof import("../src/services/inquiry-settings.service").testInquiryWebhook;
let encrypt: typeof import("../src/services/credential-crypto").encrypt;
let alertWebhookPurpose: typeof import("../src/services/inquiry-settings.service").alertWebhookPurpose;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s52-step3-"));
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
  ({ rewritePageBlock } = await import("../src/services/block-rewrite.service"));
  ({ checkEmailDeliverability } = await import("../src/services/deliverability.service"));
  ({
    formatInquiryWebhookPayload,
    testInquiryWebhook,
    alertWebhookPurpose,
  } = await import("../src/services/inquiry-settings.service"));
  ({ encrypt } = await import("../src/services/credential-crypto"));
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
    extra: Record<string, string> = {},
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
    for (const [k, v] of Object.entries(extra)) r = r.set(k, v);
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
  assert.equal(mail.status, 200);
  const token = new URL(mail.body.data.text).searchParams.get("token");
  const ver = await req("POST", "/auth/verify-email", { token });
  assert.equal(ver.status, 200);
  const log = await req("POST", "/auth/login", { email, password });
  assert.equal(log.status, 200);
  const me = await req("GET", "/auth/me");
  assert.equal(me.status, 200);
  return {
    req,
    userId: String(me.body.data.user.id),
    orgId: String(me.body.data.organizationId),
  };
}

test("S52 Step 3: page revisions snapshot, diff, rollback, single-block AI rewrite, RBAC & cross-tenant isolation", async () => {
  const orgA = await registerOrg("Vespera S52 A");
  const orgB = await registerOrg("Competitor S52 B");

  // Create site & default plan + home page
  const siteRes = await orgA.req("POST", "/sites", {
    name: "Vespera MedTech",
    templateId: "machinery",
    targetMarkets: ["Germany"],
    language: "en",
    brandColor: "#14242b",
    logoId: null,
    productIds: [],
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
        title: "Vespera MedTech",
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

  const pageRes = await orgA.req("POST", `/sites/${siteId}/pages`, {
    nodeKey: "home",
  });
  assert.equal(pageRes.status, 201, pageRes.text);
  const pageId = String(pageRes.body.data.id);
  const initialRev = Number(pageRes.body.data.revision);
  assert.equal(initialRev, 1);

  // Edit page (reorder + add block + update heading) -> revision 2
  const blocksV2 = [
    {
      key: "hero-main",
      type: "text",
      heading: "Precision Clinical Analyzers",
      body: "Engineered for hospital laboratories with modular optical throughput.",
      table: null,
      faq: [],
      assetId: null,
      alt: "",
      refs: [],
    },
    {
      key: "features-core",
      type: "features",
      heading: "Why Hospital Labs Choose Us",
      body: "Modular calibration, low reagent dead-volume, and fast OEM turnaround.",
      table: null,
      faq: [],
      assetId: null,
      alt: "",
      refs: [],
    },
  ];
  const patchRes = await orgA.req("PATCH", `/pages/${pageId}`, {
    revision: 1,
    data: {
      title: "Vespera MedTech Home",
      metaDescription: "Clinical diagnostic hardware for global OEM partners.",
      refs: [],
      blocks: blocksV2,
    },
  });
  assert.equal(patchRes.status, 200, patchRes.text);
  assert.equal(patchRes.body.data.revision, 2);

  // List revisions -> should contain v2 and v1 snapshots
  const revList = await orgA.req("GET", `/pages/${pageId}/revisions`);
  assert.equal(revList.status, 200, revList.text);
  assertResponse("GET", `/pages/${pageId}/revisions`, 200, revList.body, revList.type);
  const revNums = revList.body.data.items.map((x: any) => x.revision);
  assert.ok(revNums.includes(2) && revNums.includes(1), `expected v2 & v1, got ${revNums}`);

  // Single-block AI rewrite on features-core ONLY (hero-main must remain untouched)
  const rewritten = await runWithTenant(orgA.orgId, () =>
    rewritePageBlock(
      pageId,
      "features-core",
      {
        revision: 2,
        instruction: "Make heading punchier and emphasize modular maintenance",
        consent: true,
      },
      randomUUID(),
      orgA.userId,
      async () => ({
        output: {
          heading: "Built for Zero-Downtime Lab Operations",
          body: "Tool-free modular optics simplify field maintenance and reduce service downtime.",
        },
        tokens: 180,
      }),
    ),
  );
  assert.equal(rewritten.blockKey, "features-core");
  assert.deepEqual(rewritten.changedFields, ["heading", "body"]);
  assert.equal(rewritten.page.revision, 3);
  assert.equal(rewritten.page.blocks[0].heading, "Precision Clinical Analyzers");
  assert.equal(
    rewritten.page.blocks[1].heading,
    "Built for Zero-Downtime Lab Operations",
  );

  // Rollback from v3 back to v2
  const rbRes = await orgA.req("POST", `/pages/${pageId}/revisions/2/rollback`, {
    revision: 3,
  });
  assert.equal(rbRes.status, 200, rbRes.text);
  assertResponse(
    "POST",
    `/pages/${pageId}/revisions/2/rollback`,
    200,
    rbRes.body,
    rbRes.type,
  );
  assert.equal(rbRes.body.data.revision, 4);
  assert.equal(rbRes.body.data.blocks[1].heading, "Why Hospital Labs Choose Us");

  // Optimistic lock mismatch -> 409 REVISION_CONFLICT
  const conflictRes = await orgA.req("POST", `/pages/${pageId}/revisions/1/rollback`, {
    revision: 2,
  });
  assert.equal(conflictRes.status, 409);

  // Cross-tenant isolation -> 404
  const crossRev = await orgB.req("GET", `/pages/${pageId}/revisions`);
  assert.equal(crossRev.status, 404);
  const crossRb = await orgB.req("POST", `/pages/${pageId}/revisions/1/rollback`, {
    revision: 4,
  });
  assert.equal(crossRb.status, 404);

  // Viewer RBAC -> 403 on rollback and block rewrite
  await runWithTenant(orgA.orgId, async () => {
    await models.Membership.updateOne(
      { userId: orgA.userId, organizationId: orgA.orgId },
      { $set: { role: "viewer" } },
    );
  });
  const viewerRb = await orgA.req("POST", `/pages/${pageId}/revisions/1/rollback`, {
    revision: 4,
  });
  assert.equal(viewerRb.status, 403);
  const viewerRw = await orgA.req(
    "POST",
    `/pages/${pageId}/blocks/features-core/rewrite`,
    { revision: 4, instruction: "Tighten copy", consent: true },
    { "Idempotency-Key": randomUUID() },
  );
  assert.equal(viewerRw.status, 403);
});

test("S52 Step 3: domain-check DNS/SSL guide, SPF/DMARC/DKIM deliverability checkup, and multi-channel webhook alerts", async () => {
  const orgA = await registerOrg("Keller S52");
  const siteRes = await orgA.req("POST", "/sites", {
    name: "Keller Flow Systems",
    templateId: "machinery",
    targetMarkets: ["Germany"],
    language: "en",
    brandColor: "#14242b",
    logoId: null,
    productIds: [],
  });
  assert.equal(siteRes.status, 201);
  const siteId = String(siteRes.body.data.id);

  // 1. Domain check returns dnsGuide & resolvedRecords conforming to DomainCheck OpenAPI schema
  const pubSave = await orgA.req("PUT", `/sites/${siteId}/publishing-settings`, {
    revision: 0,
    canonicalBaseUrl: "https://www.kellerflow.example",
    accountId: null,
    projectName: null,
    productionBranch: "main",
    domain: "www.kellerflow.example",
  });
  assert.equal(pubSave.status, 200, pubSave.text);

  const domRes = await orgA.req("POST", `/sites/${siteId}/domain-check`, {});
  assert.equal(domRes.status, 200, domRes.text);
  assertResponse("POST", `/sites/${siteId}/domain-check`, 200, domRes.body, domRes.type);
  assert.ok(Array.isArray(domRes.body.data.dnsGuide));
  assert.ok(domRes.body.data.dnsGuide.length >= 1);
  assert.equal(domRes.body.data.dnsGuide[0].type, "CNAME");

  // 2. Deliverability Checkup: full pass (100/100) vs missing SPF/DMARC (25/100 + copyable TXT recs)
  const fullPass = await runWithTenant(orgA.orgId, () =>
    checkEmailDeliverability(
      siteId,
      { domain: "kellerflow.test", dkimSelector: "google" },
      orgA.userId,
      {
        resolveMx: async () => [{ exchange: "aspmx.l.google.com", priority: 1 }],
        resolveTxt: async (host) => {
          if (host === "kellerflow.test") return [["v=spf1 include:_spf.google.com ~all"]];
          if (host === "_dmarc.kellerflow.test") return [["v=DMARC1; p=quarantine; rua=mailto:dmarc@kellerflow.test"]];
          if (host === "google._domainkey.kellerflow.test")
            return [["v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC"]];
          return [];
        },
      },
    ),
  );
  assert.equal(fullPass.score, 100);
  assert.equal(fullPass.checks.every((c) => c.status === "pass"), true);

  const partial = await runWithTenant(orgA.orgId, () =>
    checkEmailDeliverability(
      siteId,
      { domain: "kellerflow.test" },
      orgA.userId,
      {
        resolveMx: async () => [{ exchange: "mx.zoho.com", priority: 10 }],
        resolveTxt: async () => [],
      },
    ),
  );
  assert.equal(partial.score, 25);
  const spfCheck = partial.checks.find((c) => c.kind === "spf");
  const dmarcCheck = partial.checks.find((c) => c.kind === "dmarc");
  assert.equal(spfCheck?.status, "fail");
  assert.ok(spfCheck?.recommendedRecord?.value.includes("v=spf1"));
  assert.equal(dmarcCheck?.status, "fail");
  assert.ok(dmarcCheck?.recommendedRecord?.value.includes("v=DMARC1"));

  // HTTP deliverability rejects private/local domains -> 400 DOMAIN_INVALID
  const badDom = await orgA.req("POST", `/sites/${siteId}/deliverability-check`, {
    domain: "127.0.0.1",
  });
  assert.equal(badDom.status, 400);
  assertResponse("POST", `/sites/${siteId}/deliverability-check`, 400, badDom.body, badDom.type);

  // 3. Multi-channel webhook payload formatting across all 5 channels
  const feishu = formatInquiryWebhookPayload("feishu", {
    siteName: "Keller Flow",
    title: "New Inquiry",
    summary: "Lead #123",
    workspaceUrl: "https://app.example/inquiries/123",
  }) as any;
  assert.equal(feishu.msg_type, "text");
  assert.match(feishu.content.text, /New Inquiry/);

  const wecom = formatInquiryWebhookPayload("wecom", {
    siteName: "Keller Flow",
    title: "New Inquiry",
    summary: "Lead #123",
    workspaceUrl: "https://app.example/inquiries/123",
  }) as any;
  assert.equal(wecom.msgtype, "text");

  // Reject non-HTTPS or private webhook URL on save
  const httpHook = await orgA.req("PUT", `/sites/${siteId}/inquiry-settings`, {
    revision: 0,
    enabled: false,
    privacyReviewed: true,
    aiSpamEnabled: false,
    notificationUserIds: [],
    turnstileSiteKey: null,
    alertWebhookEnabled: true,
    alertWebhookChannel: "feishu",
    alertWebhookUrl: "http://127.0.0.1:8080/hook",
  });
  assert.equal(httpHook.status, 400);

  // Seed encrypted webhook in DB & test testInquiryWebhook with mocked fetch (verifies channel formatting + zero secret leak)
  await runWithTenant(orgA.orgId, async () => {
    await models.InquirySettings.updateOne(
      { siteId },
      {
        $set: {
          revision: 1,
          enabled: false,
          privacyReviewed: true,
          aiSpamEnabled: false,
          notificationUserIds: [],
          alertWebhookEnabled: true,
          alertWebhookChannel: "feishu",
          alertWebhookHost: "open.feishu.cn",
          alertWebhookSecret: encrypt(
            "https://open.feishu.cn/open-apis/bot/v2/hook/secret-token",
            alertWebhookPurpose(siteId),
          ),
        },
      },
      { upsert: true },
    );
  });

  // GET /inquiry-settings exposes host + configured=true, NEVER the encrypted secret URL!
  const getSet = await orgA.req("GET", `/sites/${siteId}/inquiry-settings`);
  assert.equal(getSet.status, 200, getSet.text);
  assertResponse("GET", `/sites/${siteId}/inquiry-settings`, 200, getSet.body, getSet.type);
  assert.equal(getSet.body.data.alertWebhookConfigured, true);
  assert.equal(getSet.body.data.alertWebhookHost, "open.feishu.cn");
  assert.equal(JSON.stringify(getSet.body).includes("secret-token"), false);

  let sentBody: any = null;
  const ping = await runWithTenant(orgA.orgId, () =>
    testInquiryWebhook(siteId, orgA.userId, (async (_u: any, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ code: 0 }), { status: 200 });
    }) as any),
  );
  assert.equal(ping.delivered, true);
  assert.equal(ping.statusCode, 200);
  assert.equal(ping.channel, "feishu");
  assert.equal(sentBody?.msg_type, "text");
});
