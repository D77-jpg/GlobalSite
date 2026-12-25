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
import { compileBespokeCss } from "../src/services/creative-compiler.service";
import { compileBespokePage } from "../src/services/bespoke-compiler.service";
import {
  bespokeUnitPrompt,
  loadBespokeDesignRules,
} from "../src/services/agents/bespoke-prompts";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";

const origin = "http://127.0.0.1:5188";
const password = `S69-${randomBytes(16).toString("hex")}`;

let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let SiteModel: typeof import("../src/models").Site;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let readTrustedInteractRuntime: typeof import("../src/services/bespoke-edit.service").readTrustedInteractRuntime;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fsp.mkdtemp(path.join(os.tmpdir(), "gs-s69-kinetic-"));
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
  const editSvc = await import("../src/services/bespoke-edit.service");
  SiteModel = models.Site;
  runWithTenant = tc.runWithTenant;
  readTrustedInteractRuntime = editSvc.readTrustedInteractRuntime;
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
  const sendReq = async (method: "GET" | "POST", url: string, data?: object) => {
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

test("S69-A: compileBespokeCss allows safe kinetic & fusion CSS primitives while strictly blocking url() and injection", () => {
  const safeCss = `
    .scroll-progress { position: fixed; top: 0; left: 0; right: 0; height: 2px; }
    .tray img { mix-blend-mode: multiply; }
    .tilt-card { perspective: 900px; transform-style: preserve-3d; backface-visibility: hidden; }
    .marquee { mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent); -webkit-mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent); }
    .marquee:hover .track { animation-play-state: paused; }
    .slider { touch-action: pan-y; }
    .after { clip-path: inset(0 calc((1 - var(--gs-split, 0.5)) * 100%) 0 0); }
    .bad-mask { mask-image: url("https://evil.invalid/mask.svg"); }
    .bad-blend { mix-blend-mode: expression(alert(1)); }
    .bad-clip { clip-path: url(#evil); }
  `;
  const compiled = compileBespokeCss(safeCss);
  assert.match(compiled.css, /mix-blend-mode:\s*multiply/i);
  assert.match(compiled.css, /transform-style:\s*preserve-3d/i);
  assert.match(compiled.css, /mask-image:\s*linear-gradient/i);
  assert.match(compiled.css, /animation-play-state:\s*paused/i);
  assert.match(compiled.css, /touch-action:\s*pan-y/i);
  assert.match(compiled.css, /clip-path:\s*inset\(0 calc\(\(1 - var\(--gs-split, 0\.5\)\) \* 100%\) 0 0\)/i);
  assert.doesNotMatch(compiled.css, /evil\.invalid|expression\(|url\(/i);
});

test("S69-A: storefront-interact.js ships all 16 zero-tracking declarative kinetic & interactive primitives", () => {
  const js = readTrustedInteractRuntime();
  const requiredHooks = [
    "data-gs-scroll-progress",
    "data-gs-parallax",
    "data-gs-scale-scroll",
    "data-gs-stagger",
    "data-gs-countup",
    "data-gs-spotlight",
    "data-gs-tilt",
    "data-gs-sticky-story",
    "data-gs-hotspots",
    "data-gs-pin",
    "data-gs-swatch-group",
    "data-gs-compare-slider",
    "data-gs-marquee",
    "data-gs-rail",
    "data-gs-estimator",
    "data-gs-tab-indicator",
  ];
  for (const hook of requiredHooks) {
    assert.ok(js.includes(hook), `Expected runtime hook ${hook}`);
  }
  assert.doesNotMatch(js, /\beval\b|\bnew Function\b|innerHTML|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie/);
});

test("S69-A/B: compileBespokePage compiles kinetic HTML primitives cleanly and emits baseline kinetic styles", () => {
  const assetA = "690000000000000000000001";
  const assetB = "690000000000000000000002";
  const snapshot = {
    site: {
      id: "690000000000000000000010",
      name: "Korsholm Atelier",
      language: "en",
      renderMode: "bespoke" as const,
      bespokeDesignSystem: {
        version: "bespoke-v1" as const,
        designManifesto: "Living architectural showcase",
        brandCss: "body{background:#0B0E11;color:#fff}",
        headerHtml:
          '<div data-gs-scroll-progress aria-hidden="true"></div><header data-gs-header="overlay"><a class="brand" href="/">Korsholm Atelier</a><nav><a href="/contact">Contact</a></nav></header>',
        footerHtml: "<footer><p>Korsholm Atelier</p></footer>",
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
        id: "690000000000000000000011",
        nodeKey: "home",
        type: "home",
        path: "/",
        title: "Korsholm Atelier",
        metaDescription: "Architectural furniture",
        blocks: [],
        bespokeSource: {
          version: "bespoke-v1" as const,
          html: `
            <section data-section-id="hero" class="hero">
              <img src="asset://${assetA}" data-gs-parallax="-48" fetchpriority="high" alt="Hero">
              <h1 data-gs-reveal>Sculpted Steel</h1>
            </section>
            <section data-section-id="anatomy" data-gs-hotspots>
              <img src="asset://${assetA}" alt="Anatomy">
              <button type="button" data-gs-pin="0" data-gs-x="35" data-gs-y="48">1</button>
              <div data-gs-pin-card="0"><p>Precision welded frame</p></div>
            </section>
            <section data-section-id="compare" data-gs-compare-slider data-gs-split="0.5">
              <div data-gs-compare-before><img src="asset://${assetA}" alt="Before"></div>
              <div data-gs-compare-after><img src="asset://${assetB}" alt="After"></div>
              <button type="button" data-gs-compare-handle aria-label="Drag to compare"></button>
            </section>
          `,
          css: ".hero{min-height:92svh}",
          sections: [
            { id: "hero", label: "Hero", editableKeys: [], factRefs: [] },
            { id: "anatomy", label: "Anatomy", editableKeys: [], factRefs: [] },
            { id: "compare", label: "Compare", editableKeys: [], factRefs: [] },
          ],
        },
      },
    ],
    products: [],
    facts: [],
    assets: {
      [assetA]: { path: `/api/v1/assets/${assetA}`, width: 1536, height: 1024, mime: "image/png" },
      [assetB]: { path: `/api/v1/assets/${assetB}`, width: 1536, height: 1024, mime: "image/png" },
    },
    settings: { canonicalBaseUrl: "https://korsholm.invalid" },
    createdAt: "2026-12-25T00:00:00Z",
  };

  const compiled = compileBespokePage(snapshot as any, snapshot.pages[0] as any, {
    preview: true,
    includeFontFaces: false,
  });
  assert.equal(compiled.errors.length, 0, JSON.stringify(compiled.errors));
  assert.match(compiled.html, /data-gs-parallax="-48"/);
  assert.match(compiled.html, /data-gs-pin="0" data-gs-x="35" data-gs-y="48"/);
  assert.match(compiled.html, /data-gs-compare-slider/);
  assert.match(compiled.brandCss, /\[data-gs-scroll-progress\]/);
  assert.match(compiled.brandCss, /@keyframes gs-pin-pulse/);
  assert.match(compiled.brandCss, /@keyframes gs-marquee/);
});

test("S69-B: bespoke constitution & prompts enforce kinetic architecture, zero white-bricks-on-dark, and dedicated hero priority", () => {
  const rules = loadBespokeDesignRules();
  assert.match(rules, /ZERO-SEAM PHOTO-TO-SURFACE FUSION/i);
  assert.match(rules, /mix-blend-mode:\s*multiply/i);
  assert.match(rules, /LIVING KINETIC MOTION/i);
  assert.match(rules, /data-gs-sticky-story/);
  assert.match(rules, /data-gs-hotspots/);
  assert.match(rules, /data-gs-compare-slider/);

  const heroAsset = "6900000000000000000000aa";
  const prodAsset = "6900000000000000000000bb";
  const run = {
    _id: "690000000000000000000099" as any,
    organizationId: "690000000000000000000088" as any,
    kind: "site.agent",
    siteId: "690000000000000000000077" as any,
    step: "design",
    lockKey: "content",
    active: true,
    status: "running",
    cancelRequested: false,
    retryGeneration: 0,
    actorId: "690000000000000000000066" as any,
    requestKey: "req-s69",
    requestHash: "hash-s69",
    inputSummary: { siteName: "Apex Foundry", pages: 2, products: 1, confirmedFacts: 0 },
    inputSnapshot: {
      pages: [],
      site: {
        id: "690000000000000000000077",
        name: "Apex Foundry",
        templateId: "adaptive",
        renderMode: "bespoke",
        targetMarkets: ["United States"],
        language: "en",
        brandColor: "#D97706",
        productIds: ["690000000000000000000021"],
        businessBrief: "Commercial OEM industrial equipment.",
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
          id: "690000000000000000000021",
          name: "Industrial Module",
          category: "Hardware",
          assetIds: [prodAsset],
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
    generatedImages: { "bespoke-hero-primary": heroAsset },
  };
  const prompt = bespokeUnitPrompt(run, unit);
  assert.equal((prompt.input as any).availableAssetIds[0], heroAsset);
  assert.match(prompt.system, new RegExp(`DEDICATED ARCHITECTURAL HERO PHOTOGRAPH.*asset://${heroAsset}`));
});

test("S69-C HTTP + OpenAPI: GET /sites/{id}/interact.js serves runtime with strict auth and tenant isolation", async () => {
  const spec = fs.readFileSync(
    path.resolve(__dirname, "../../docs/api/foundation.openapi.yaml"),
    "utf8",
  );
  assert.match(spec, /\/sites\/\{id\}\/interact\.js:/);

  const orgA = await register("S69 Org A");
  const orgB = await register("S69 Org B");
  const siteId = await runWithTenant(orgA.orgId, async () => {
    const s = await SiteModel.create({
      organizationId: orgA.orgId,
      name: "S69 Site",
      language: "en",
      templateId: "adaptive",
      renderMode: "bespoke",
      targetMarkets: ["Germany"],
      productIds: [],
      revision: 1,
      planRevision: 1,
      createdBy: orgA.userId,
      updatedBy: orgA.userId,
    });
    return String(s._id);
  });

  const okRes = await orgA.sendReq("GET", `/sites/${siteId}/interact.js`);
  assert.equal(okRes.status, 200);
  assert.match(okRes.headers["content-type"], /^application\/javascript/);
  assert.match(okRes.text, /data-gs-hotspots/);

  const unauthRes = await supertest(app).get(`/api/v1/sites/${siteId}/interact.js`);
  assert.equal(unauthRes.status, 401);

  const crossRes = await orgB.sendReq("GET", `/sites/${siteId}/interact.js`);
  assert.equal(crossRes.status, 404);
});
