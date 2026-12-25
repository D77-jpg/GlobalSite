import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import supertest from "supertest";
import { compileBespokePage } from "../src/services/bespoke-compiler.service";
import { bespokeUnitPrompt } from "../src/services/agents/bespoke-prompts";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

const ASSET_RAW = "68c000000000000000000001";
const ASSET_PURIFIED = "68c000000000000000000002";
const origin = "http://127.0.0.1:5188";
const password = `S68c-${randomBytes(16).toString("hex")}`;

let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let SiteModel: typeof import("../src/models").Site;
let AgentRunModel: typeof import("../src/models").AgentRun;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let draftPreviewCreativeCss: typeof import("../src/services/sites.service").draftPreviewCreativeCss;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fsp.mkdtemp(path.join(os.tmpdir(), "gs-s68c-preview-"));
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
  const sitesSvc = await import("../src/services/sites.service");
  SiteModel = models.Site;
  AgentRunModel = models.AgentRun;
  runWithTenant = tc.runWithTenant;
  draftPreviewCreativeCss = sitesSvc.draftPreviewCreativeCss;
  app = createApp();
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fsp.rm(storage, { recursive: true, force: true });
});

async function register(orgName: string) {
  const cookies = new Map<string, string>();
  const email = `${randomUUID()}@example.invalid`;
  const sendReq = async (
    method: "GET" | "POST",
    url: string,
    data?: object,
  ) => {
    let r = supertest(app)[method.toLowerCase() as "get" | "post"]("/api/v1" + url)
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

function makeSnapshot(pageHtml: string) {
  return {
    site: {
      id: "68c000000000000000000010",
      name: "Valkyrie Foundry",
      language: "en",
      renderMode: "bespoke" as const,
      bespokeDesignSystem: {
        version: "bespoke-v1" as const,
        designManifesto: "Dark foundry flagship",
        brandCss:
          ":root{--ink:#0B0E11;--accent:#D97706}body{background:#0B0E11;color:#fff}h1{font-family:'Archivo',sans-serif}",
        headerHtml:
          '<header class="gs-header"><a class="brand" href="/"><span class="brand-word">Valkyrie Foundry</span></a><nav><a href="/contact">Contact</a></nav></header>',
        footerHtml:
          '<footer class="gs-footer"><p>Valkyrie Foundry</p></footer>',
      },
      plan: {
        nodes: [
          { key: "home", path: "/", title: "Home", type: "home" },
          { key: "contact", path: "/contact", title: "Contact", type: "contact" },
        ],
      },
    },
    pages: [
      {
        id: "design-preview:run:primary:home",
        nodeKey: "home",
        type: "home",
        path: "/",
        title: "Valkyrie Foundry",
        metaDescription: "OEM free weights",
        blocks: [],
        bespokeSource: {
          version: "bespoke-v1" as const,
          html: pageHtml,
          css: ".hero{min-height:90svh;padding-block:80px}",
          sections: [{ id: "hero", label: "Hero", editableKeys: [], factRefs: [] }],
        },
      },
    ],
    products: [],
    facts: [],
    assets: {
      [ASSET_PURIFIED]: {
        path: `/api/v1/assets/${ASSET_PURIFIED}`,
        width: 1200,
        height: 800,
        mime: "image/png",
      },
    },
    settings: { canonicalBaseUrl: "https://valkyrie.invalid" },
    createdAt: "2026-12-25T00:00:00Z",
  };
}

test("S68-C: OpenAPI contract declares /sites/{id}/design-proposals/{runId}/{key}/creative.css", () => {
  const spec = fs.readFileSync(
    path.resolve(__dirname, "../../docs/api/foundation.openapi.yaml"),
    "utf8",
  );
  assert.match(
    spec,
    /\/sites\/\{id\}\/design-proposals\/\{runId\}\/\{key\}\/creative\.css:/,
  );
  assert.match(spec, /operationId:\s*previewSiteDesignDirectionCreativeCss/);
  assert.match(spec, /text\/css:/);
});

test("S68-C: compileBespokePage unwraps redundant outer <main> authored by LLM", () => {
  const snapshot = makeSnapshot(
    `<main><section data-section-id="hero" class="hero"><h1>Built Strong</h1></section></main>`,
  );
  const compiled = compileBespokePage(snapshot as any, snapshot.pages[0] as any, {
    preview: true,
    includeFontFaces: true,
  });
  assert.equal((compiled.html.match(/<main\b/gi) ?? []).length, 1);
  assert.equal((compiled.html.match(/<\/main>/gi) ?? []).length, 1);
  assert.match(compiled.html, /<main id="main"><section data-section-id="hero"/);
});

test("S68-C: draftPreviewCreativeCss compiles bespoke proposal sheet without DB SitePage lookup", async () => {
  const snapshot = makeSnapshot(
    `<section data-section-id="hero" class="hero"><h1>Built Strong</h1></section>`,
  );
  const draftSite = {
    _id: snapshot.site.id,
    ...snapshot.site,
    productIds: [],
    targetMarkets: ["United States"],
  };
  const css = await draftPreviewCreativeCss(
    "design-preview:68c000000000000000000099:primary:home",
    {
      site: draftSite,
      node: snapshot.site.plan.nodes[0],
      data: snapshot.pages[0] as any,
    },
  );
  assert.match(css, /Archivo/);
  assert.match(css, /\.hero/);
  assert.match(css, /padding-block:\s*80px/);
});

test("S68-C: bespokeUnitPrompt prioritizes purified assets over raw captures and guards .wrap mobile padding", () => {
  const run = {
    _id: "68c000000000000000000099" as any,
    organizationId: "68c000000000000000000088" as any,
    kind: "site.agent",
    siteId: "68c000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "68c000000000000000000066" as any,
    requestKey: "req-s68c",
    requestHash: "hash-s68c",
    inputSummary: { siteName: "Valkyrie Foundry", pages: 2, products: 1, confirmedFacts: 1 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "68c000000000000000000077",
        name: "Valkyrie Foundry",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["United States"],
        language: "en",
        brandColor: "#D97706",
        productIds: ["68c000000000000000000021"],
        businessBrief: "Commercial OEM free-weights foundry.",
        plan: {
          nodes: [
            { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
            { key: "contact", path: "/contact", title: "Contact", type: "contact", parentKey: "home", productId: null, keywords: [], intent: "source" },
          ],
          keywords: [],
          clusters: [],
        },
        revision: 1,
        planRevision: 1,
      },
      products: [
        {
          id: "68c000000000000000000021",
          name: "Calibrated Bumper Plate",
          category: "Bumper Plates",
          assetIds: [ASSET_RAW, ASSET_PURIFIED],
          revision: 1,
        },
      ],
      facts: [],
      pendingTypes: [],
    },
    steps: [],
    tokens: 0,
    elapsedMs: 0,
    errorCode: null,
    createdAt: new Date("2026-12-25T00:00:00Z"),
    updatedAt: new Date("2026-12-25T00:00:00Z"),
  } as unknown as AgentRunDoc;

  const unit: AgentStepUnit = {
    key: "primary-home",
    directionKey: "primary",
    pageKind: "home",
    status: "running",
    attempts: 1,
    node: run.inputSnapshot.site.plan!.nodes[0] as any,
    mediaPhotometry: [
      {
        assetId: ASSET_RAW,
        width: 1200,
        height: 1200,
        aspectRatio: 1,
        orientation: "square",
        visualTone: "bright-clean",
        leftSideTone: "bright-left",
        avgLuminance: 210,
        purifyStatus: "raw",
      },
      {
        assetId: ASSET_PURIFIED,
        width: 1200,
        height: 1200,
        aspectRatio: 1,
        orientation: "square",
        visualTone: "bright-clean",
        leftSideTone: "bright-left",
        avgLuminance: 215,
        purifyStatus: "purified",
      },
    ],
  };

  const built = bespokeUnitPrompt(run, unit);
  assert.equal((built.input as any).availableAssetIds[0], ASSET_PURIFIED);
  assert.match(built.system, /CLEAN-ASSET PRIORITY/i);
  assert.match(built.system, /padding-block/i);
});

test("S68-C HTTP + RBAC/Tenant: design proposal preview injects scoped creative.css and blocks unauthenticated / cross-tenant access", async () => {
  const orgA = await register("OrgA Foundry");
  const orgB = await register("OrgB Intruder");

  const { siteId, runId } = await runWithTenant(orgA.orgId, async () => {
      const site = await SiteModel.create({
        organizationId: orgA.orgId,
        name: "Valkyrie Foundry",
        language: "en",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["United States"],
        productIds: [],
        revision: 1,
        planRevision: 1,
        planConfirmedAt: new Date(),
        planConfirmedRevision: 1,
        plan: {
          nodes: [
            { key: "home", path: "/", title: "Home", type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
            { key: "contact", path: "/contact", title: "Contact", type: "contact", parentKey: "home", productId: null, keywords: [], intent: "source" },
          ],
          keywords: [],
          clusters: [],
        },
        createdBy: orgA.userId,
        updatedBy: orgA.userId,
      });

      const run = await AgentRunModel.create({
        organizationId: orgA.orgId,
        kind: "site.agent",
        siteId: site._id,
        step: "design",
        lockKey: "content",
        active: false,
        status: "succeeded",
        actorId: orgA.userId,
        requestKey: randomUUID(),
        requestHash: randomBytes(16).toString("hex"),
        inputSummary: { siteName: "Valkyrie Foundry", pages: 2, products: 0, confirmedFacts: 0 },
        inputSnapshot: {
          site: {
            id: String(site._id),
            name: "Valkyrie Foundry",
            language: "en",
            templateId: "adaptive",
            renderMode: "bespoke",
            targetMarkets: ["United States"],
            productIds: [],
            revision: 1,
            planRevision: 1,
            plan: site.plan,
          },
          pages: [],
          products: [],
          facts: [],
          pendingTypes: [],
        },
        steps: [
          {
            key: "primary-home",
            status: "succeeded",
            attempts: 1,
            output: {
              directions: [
                {
                  key: "primary",
                  label: "Dark Foundry",
                  rationale: "Flagship dark hardware aesthetic",
                  bespokeDesignSystem: {
                    version: "bespoke-v1",
                    designManifesto: "Dark architectural iron",
                    brandCss:
                      ":root{--ink:#0B0E11;--accent:#D97706}body{background:#0B0E11;color:#E9EBED}h1{font-family:'Archivo',sans-serif;font-weight:800}",
                    headerHtml:
                      '<header class="gs-header"><a class="brand" href="/"><span class="brand-word">Valkyrie Foundry</span></a><nav><a href="/contact">Contact</a></nav></header>',
                    footerHtml: '<footer class="gs-footer"><p>Valkyrie Foundry</p></footer>',
                  },
                  page: {
                    title: "Valkyrie Foundry",
                    metaDescription: "OEM free weights",
                    presentation: {
                      navigationLabel: "Home",
                      headline: "Valkyrie Foundry",
                      summary: "OEM free weights",
                      primaryActionLabel: "Request Quotation",
                      visualStyle: "minimal",
                      heroLayout: "editorial",
                      designNotes: "Flagship dark hardware aesthetic",
                    },
                    blocks: [],
                    refs: [],
                    bespokeSource: {
                      version: "bespoke-v1",
                      html: '<section data-section-id="hero" class="hero"><h1>Built Strong</h1></section>',
                      css: ".hero{min-height:92svh;background:#06080B}",
                      sections: [{ id: "hero", label: "Hero", editableKeys: [], factRefs: [] }],
                    },
                  },
                },
                {
                  key: "alternate",
                  label: "Clinical Daylight",
                  rationale: "Bright daylight gallery polarity",
                  bespokeDesignSystem: {
                    version: "bespoke-v1",
                    designManifesto: "Bright gallery contrast",
                    brandCss:
                      ":root{--ink:#111;--accent:#0F172A}body{background:#FFFFFF;color:#111}h1{font-family:'Syne',sans-serif;font-weight:700}",
                    headerHtml:
                      '<header class="gs-header"><a class="brand" href="/"><span class="brand-word">Valkyrie Foundry</span></a><nav><a href="/contact">Contact</a></nav></header>',
                    footerHtml: '<footer class="gs-footer"><p>Valkyrie Foundry</p></footer>',
                  },
                  page: {
                    title: "Valkyrie Foundry",
                    metaDescription: "OEM free weights",
                    presentation: {
                      navigationLabel: "Home",
                      headline: "Valkyrie Foundry",
                      summary: "OEM free weights",
                      primaryActionLabel: "Request Quotation",
                      visualStyle: "minimal",
                      heroLayout: "editorial",
                      designNotes: "Bright daylight gallery polarity",
                    },
                    blocks: [],
                    refs: [],
                    bespokeSource: {
                      version: "bespoke-v1",
                      html: '<section data-section-id="hero" class="hero"><h1>Precision Cast</h1></section>',
                      css: ".hero{min-height:88svh;background:#FFFFFF}",
                      sections: [{ id: "hero", label: "Hero", editableKeys: [], factRefs: [] }],
                    },
                  },
                },
              ],
            },
          },
        ],
      });
      return { siteId: String(site._id), runId: String(run._id) };
    },
  );

  // 1. Preview returns HTML referencing the scoped design-proposals creative.css endpoint (NEVER /pages/design-preview/creative.css)
  const previewRes = await orgA.sendReq(
    "GET",
    `/sites/${siteId}/design-proposals/${runId}/primary/preview?page=home`,
  );
  assert.equal(previewRes.status, 200, previewRes.text);
  const html: string = previewRes.body.data.html;
  const hrefMatch = html.match(/href="(\/api\/v1\/sites\/[^"]+\/creative\.css\?[^"]+)"/);
  assert.ok(hrefMatch, `Expected scoped creative.css href in preview HTML, got: ${html.slice(0, 500)}`);
  assert.doesNotMatch(html, /\/pages\/design-preview\/creative\.css/);

  // 2. Same tenant fetches creative.css -> 200 text/css with compiled brand + page styles
  const cssPath = hrefMatch[1].replace(/^\/api\/v1/, "");
  const cssRes = await orgA.sendReq("GET", cssPath);
  assert.equal(cssRes.status, 200, cssRes.text);
  assert.match(cssRes.headers["content-type"], /^text\/css/);
  assert.equal(cssRes.headers["cache-control"], "private, no-store");
  assert.match(cssRes.text, /Archivo/);
  assert.match(cssRes.text, /\.hero\s*\{[^}]*min-height:\s*92svh/i);
  assert.match(cssRes.text, /#06080B/i);

  // 3. Unauthenticated request -> 401
  const unauthRes = await supertest(app).get(hrefMatch[1]);
  assert.equal(unauthRes.status, 401);

  // 4. Cross-tenant authenticated request -> 404 (strict tenant isolation)
  const crossRes = await orgB.sendReq("GET", cssPath);
  assert.equal(crossRes.status, 404);

  // 5. Alternate direction returns its own distinct daylight stylesheet
  const altPreview = await orgA.sendReq(
    "GET",
    `/sites/${siteId}/design-proposals/${runId}/alternate/preview?page=home`,
  );
  assert.equal(altPreview.status, 200, altPreview.text);
  const altHref = (altPreview.body.data.html as string).match(
    /href="(\/api\/v1\/sites\/[^"]+\/creative\.css\?[^"]+)"/,
  );
  assert.ok(altHref);
  const altCss = await orgA.sendReq("GET", altHref[1].replace(/^\/api\/v1/, ""));
  assert.equal(altCss.status, 200, altCss.text);
  assert.match(altCss.text, /Syne/);
  assert.match(altCss.text, /background:\s*#FFFFFF/i);
});
