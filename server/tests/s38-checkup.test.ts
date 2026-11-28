import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import sharp from "sharp";
import supertest from "supertest";
import type { PageInput } from "../src/validators/sites.validator";
import type { CanvasCheckup } from "../src/services/canvas-checkup.service";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `Fixture-${randomBytes(20).toString("hex")}`;
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let tenant: <T>(fn: () => Promise<T>) => Promise<T>;
let runWithTenant: typeof import("../src/models/tenant-context").runWithTenant;
let owner: Awaited<ReturnType<typeof account>>;
let other: Awaited<ReturnType<typeof account>>;
let processSiteAgent: typeof import("../src/services/site-agents.service").processSiteAgent;
let claimTask: typeof import("../src/background/runtime").claimTask;
let finishTask: typeof import("../src/background/runtime").finishTask;
let calls = 0;

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    assert.fail("Checkup must not fetch or call a provider");
  });
  for (const key of Object.keys(process.env))
    if (/^PLATFORM_(AI|IMAGE)_/.test(key)) delete process.env[key];
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "globalsite-s38-checkup-"));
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
  app = (await import("../src/app")).createApp();
  ({ claimTask, finishTask } = await import("../src/background/runtime"));
  ({ processSiteAgent } = await import("../src/services/site-agents.service"));
  ({ runWithTenant } = await import("../src/models/tenant-context"));
  other = await account("Other Organization");
});
beforeEach(async () => {
  owner = await account("Canvas Owner");
  tenant = (fn) => runWithTenant(owner.organizationId, fn);
});
after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.match(path.basename(storage), /^globalsite-s38-checkup-/);
    await fs.rm(storage, { recursive: true, force: true });
  }
});

class Client {
  private readonly cookies = new Map<string, string>();
  make(method: "GET" | "POST" | "PUT" | "PATCH", url: string) {
    const api = supertest(app);
    const methods = {
      GET: api.get,
      POST: api.post,
      PUT: api.put,
      PATCH: api.patch,
    };
    return methods[method]("/api/v1" + url)
      .set("Origin", origin)
      .set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "))
      .set("X-CSRF-Token", this.cookies.get("gs_csrf") ?? "");
  }
  async json(
    method: "GET" | "POST" | "PUT" | "PATCH",
    url: string,
    status: number,
    data?: object,
  ) {
    let req = this.make(method, url);
    if (data) req = req.send(data);
    const response = await req;
    assert.equal(
      response.status,
      status,
      `${method} ${url.replace(/\/dev\/mail\/.*/, "/dev/mail/<receipt>")}: ${response.body.error?.code ?? "unexpected status"}`,
    );
    assertResponse(method, url, status, response.body, response.type);
    if (response.ok && data) assertRequest(method, url, data);
    for (const line of (response.headers["set-cookie"] ?? []) as string[]) {
      const [k, v] = line.split(";")[0].split("=");
      this.cookies.set(k, v);
    }
    return response;
  }
}

async function account(name: string) {
  const client = new Client();
  const email = `${randomUUID()}@example.invalid`;
  const reg = await client.json("POST", "/auth/register", 202, {
    email,
    password,
    name,
    organizationName: name,
    locale: "en",
  });
  const mail = await client.json(
    "GET",
    `/dev/mail/${reg.body.data.devReceipt}`,
    200,
  );
  await client.json("POST", "/auth/verify-email", 200, {
    token: new URL(mail.body.data.text).searchParams.get("token"),
  });
  await client.json("POST", "/auth/login", 200, { email, password });
  const { user, organizationId } = (await client.json("GET", "/auth/me", 200))
    .body.data;
  return {
    client,
    organizationId: String(organizationId),
    userId: String(user.id),
  };
}

const settings = {
  name: "Fixture Counter",
  templateId: "machinery",
  targetMarkets: ["UK"],
  language: "en",
  brandColor: "#153c4a",
  logoId: null,
};
const nodes = [
  {
    key: "home",
    path: "/",
    title: "Commercial counters",
    type: "home",
    parentKey: null,
    productId: null,
    keywords: [],
    intent: "source",
  },
];
const section = (
  key: string,
  type: PageInput["blocks"][number]["type"],
  heading: string,
  body = "",
): PageInput["blocks"][number] => ({
  key,
  type,
  heading,
  body,
  assetId: null,
  alt: "",
  refs: [],
  faq: [],
  table: null,
});
const accessibleDraft = (): PageInput => ({
  title: "Commercial counters",
  metaDescription: "Review equipment for commercial counters.",
  presentation: {
    navigationLabel: "Home",
    headline: "Equipment for coffee counters",
    summary: "Discuss the right counter layout with your team.",
    visualStyle: "industrial",
    heroLayout: "split",
    designNotes: "Fixture private notes.",
    primaryActionLabel: "Request details",
    primaryActionTarget: "inquiry",
    inquiryHeading: "Talk to our team",
    inquiryLead: "Request a conversation about the counter layout.",
  },
  refs: [],
  blocks: [
    section(
      "overview",
      "text",
      "Plan your layout",
      "Bring a sketch of your counter to the discussion.",
    ),
    section("empty-faq", "faq", "Hidden unanswered questions"),
  ],
});

async function fixture(data: PageInput, productIds: string[] = []) {
  const { client } = owner;
  const inputs = { ...settings, productIds };
  const { data: site } = (await client.json("POST", "/sites", 201, inputs))
    .body;
  const base = `/sites/${site.id}`;
  const { data: plan } = (
    await client.json("PUT", `${base}/plan`, 200, {
      revision: site.planRevision,
      nodes,
      keywords: [],
      clusters: [],
    })
  ).body;
  const { data: confirmed } = (
    await client.json("POST", `${base}/plan/confirm`, 200, {
      revision: plan.planRevision,
    })
  ).body;
  const { data: page } = (
    await client.json("POST", `${base}/pages`, 201, { nodeKey: "home" })
  ).body;
  const pagePath = `/pages/${page.id}`;
  const { data: saved } = (
    await client.json("PATCH", pagePath, 200, { revision: page.revision, data })
  ).body;
  return {
    site: confirmed,
    base,
    page: saved,
    pagePath,
    checkup: `${pagePath}/canvas-checkup`,
    inputs,
  };
}

const asCheckup = async (url: string) => {
  const response = await owner.client.json("GET", url, 200);
  assert.equal(response.headers["cache-control"], "private, no-store");
  return response.body.data as CanvasCheckup;
};

async function image() {
  const file = await sharp({
    create: { width: 64, height: 32, channels: 3, background: "#123c53" },
  })
    .png()
    .toBuffer();
  const res = await owner.client.make("POST", "/assets").attach("file", file, {
    filename: "fixture.png",
    contentType: "image/png",
  });
  assert.equal(res.status, 201);
  assertResponse("POST", "/assets", 201, res.body, res.type);
  return String(res.body.data.id);
}

test("checkup is tenant-scoped, viewer-readable, deterministic and has no writes or AI calls", async () => {
  const { checkup, site, page } = await fixture(accessibleDraft());
  const counts = () =>
    tenant(async () => [
      await models.Task.countDocuments({}),
      await models.AgentRun.countDocuments({}),
      await models.UsageRecord.countDocuments({}),
    ]);
  const initialCounts = await counts();
  await new Client().json("GET", checkup, 401);
  await other.client.json("GET", checkup, 404);
  await owner.client.json("GET", "/pages/invalid/canvas-checkup", 400);
  const setRole = (role: string) =>
    tenant(() =>
      models.Membership.updateOne({ userId: owner.userId }, { $set: { role } }),
    );
  await setRole("viewer");
  try {
    const expected = {
      pageRevision: page.revision,
      siteRevision: site.revision,
      matchedReport: null,
      checks: [],
      readiness: 100,
    };
    assert.deepEqual(await asCheckup(checkup), expected);
    assert.deepEqual(await asCheckup(checkup), expected);
  } finally {
    await setRole("admin");
  }
  assert.deepEqual(await counts(), initialCounts);
  assert.equal(calls, 0);
});

test("stable checks offer only safe alt copying and a redundant closing CTA", async () => {
  const assetId = await image();
  const draft = accessibleDraft();
  draft.blocks.splice(
    1,
    0,
    {
      ...section(
        "photo",
        "image",
        "Fixture photograph",
        "Side view of the grinder body",
      ),
      assetId,
    },
    {
      ...section(
        "claims",
        "image",
        "Missing dependable evidence",
        "Certified to ISO 9001 for this counter",
      ),
      assetId,
    },
  );
  draft.blocks.push(section("cta-last", "cta", "Talk to our team"));
  const f = await fixture(draft);
  const a = await asCheckup(f.checkup);
  const b = await asCheckup(f.checkup);
  assert.deepEqual(a, b);
  assert.equal(a.readiness, 35);
  assert.equal(a.matchedReport, null);
  assert.deepEqual(
    a.checks.find((c) => c.action === "simplify-cta"),
    {
      id: "CTA_REDUNDANT:block:cta-last",
      blockKey: "cta-last",
      code: "CTA_REDUNDANT",
      severity: "warning",
      action: "simplify-cta",
    },
  );
  assert.deepEqual(
    a.checks.find((c) => c.action === "complete-alt"),
    {
      id: "IMAGE_ALT_REQUIRED:block:photo",
      blockKey: "photo",
      code: "IMAGE_ALT_REQUIRED",
      severity: "error",
      action: "complete-alt",
    },
  );
  assert.equal(
    a.checks.some(
      (c) => c.blockKey === "claims" && c.action === "complete-alt",
    ),
    false,
  );
  assert.ok(
    a.checks.some(
      (c) => c.blockKey === "claims" && c.code === "IMAGE_ALT_REQUIRED",
    ),
  );
  assert.equal(
    a.checks.some((c) => c.blockKey === "empty-faq"),
    false,
  );
  draft.blocks[draft.blocks.length - 1].items = [
    {
      title: "Download the catalogue",
      href: "/catalogue.html",
      refs: [],
      body: "",
      assetId: null,
      alt: "",
    },
  ];
  await owner.client.json("PATCH", f.pagePath, 200, {
    revision: f.page.revision,
    data: draft,
  });
  assert.equal(
    (await asCheckup(f.checkup)).checks.some(
      (c) => c.action === "simplify-cta",
    ),
    false,
  );
});

async function review(f: Awaited<ReturnType<typeof fixture>>) {
  const response = await owner.client
    .make("POST", `${f.base}/agent-runs`)
    .set("Idempotency-Key", randomUUID())
    .send({ step: "review", pageKey: "home", consent: true });
  assert.equal(response.status, 202);
  assertResponse(
    "POST",
    `${f.base}/agent-runs`,
    202,
    response.body,
    response.type,
  );
  const id = String(response.body.data.id);
  const task = await claimTask(new Date(), "heavy");
  assert.ok(task);
  assert.equal(task.payload.runId, id);
  const finding = (blockKey: string | null, recommendation: string) => ({
    blockKey,
    code: "layout",
    severity: "warning",
    recommendation,
  });
  const output = {
    summary: "Private report summary",
    findings: [
      finding("overview", "Give the overview a clear purpose."),
      finding(null, "Read the whole page on a small screen."),
      finding("empty-faq", "This points at a hidden section."),
      finding("unknown-key", "This cannot point at a current section."),
    ],
  };
  await tenant(async () => {
    const outcome = await processSiteAgent(
      {
        _id: task._id,
        operationId: task.operationId!,
        payload: { runId: id },
        owner: task.owner,
        fencingToken: task.fencingToken!,
      },
      async (_system, _input, _op, save) => {
        const result = {
          output,
          tokens: 0,
          visualInput: false,
          reviewMode: "text" as const,
        };
        await save(result);
        return result;
      },
      async () => ({
        artifactKey: randomUUID(),
        metrics: [
          { width: 1440, height: 900, overflow: false, brokenImages: 0 },
        ],
      }),
    );
    assert.equal(outcome.status, "done");
    await finishTask(
      {
        _id: task._id,
        owner: task.owner,
        fencingToken: task.fencingToken,
        attempts: task.attempts!,
      },
      "done",
    );
  });
  return id;
}

test("draft checkup re-scores an unsaved fix without persisting or reusing the saved report", async () => {
  const draft = accessibleDraft();
  const assetId = await image();
  draft.blocks.push({
    ...section(
      "photo",
      "image",
      "Fixture image",
      "Side view of the grinder body",
    ),
    assetId,
  });
  draft.blocks.push(section("cta-last", "cta", "Talk to our team"));
  const f = await fixture(draft);
  await review(f);
  const saved = await asCheckup(f.checkup);
  assert.ok(saved.matchedReport);
  assert.equal(saved.readiness, 35);
  assert.equal(saved.checks.filter((check) => check.action).length, 2);
  const { client } = owner;
  const body = {
    pageRevision: f.page.revision,
    siteRevision: f.site.revision,
    data: draft,
  };
  const post = async () => {
    const response = await client.json("POST", f.checkup, 200, body);
    assert.equal(response.headers["cache-control"], "private, no-store");
    const result = response.body.data as CanvasCheckup;
    assert.equal(result.matchedReport, null);
    assert.equal(result.pageRevision, f.page.revision);
    assert.equal(result.siteRevision, f.site.revision);
    assert.ok(result.checks.every((check) => !("action" in check)));
    return result;
  };
  assert.equal((await post()).readiness, 35);
  draft.blocks = draft.blocks.filter((b) => b.key !== "cta-last");
  draft.blocks.find((b) => b.key === "photo")!.alt =
    "Side view of the grinder body";
  const cleared = await post();
  assert.equal(cleared.readiness, 100);
  assert.deepEqual(cleared.checks, []);
  assert.deepEqual(await post(), cleared);
  const persisted = (await client.json("GET", f.pagePath, 200)).body.data;
  assert.equal(persisted.revision, f.page.revision);
  assert.deepEqual(persisted.blocks, f.page.blocks);
  assert.deepEqual(await asCheckup(f.checkup), saved);
  assert.equal(calls, 0);
});

test("draft checkup checks strict payload, permissions, CSRF and both saved revision numbers", async () => {
  const data = accessibleDraft();
  const f = await fixture(data);
  const { client } = owner;
  const payload = {
    pageRevision: f.page.revision,
    siteRevision: f.site.revision,
    data,
  };
  await new Client().json("POST", f.checkup, 401, payload);
  await other.client.json("POST", f.checkup, 404, payload);
  await client.json("POST", f.checkup, 400);
  await client.json("POST", f.checkup, 400, { ...payload, consent: true });
  await client.json("POST", f.checkup, 400, { ...payload, siteRevision: 0 });
  await client.json("POST", f.checkup, 400, {
    ...payload,
    data: { ...data, presentation: { rogue: true } },
  });
  for (const header of ["Origin", "X-CSRF-Token"]) {
    const r = await client
      .make("POST", f.checkup)
      .set(header, "incorrect")
      .send(payload);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "CSRF_INVALID");
    assertResponse("POST", f.checkup, 403, r.body, r.type);
  }
  await tenant(() =>
    models.Membership.updateOne(
      { userId: owner.userId },
      { $set: { role: "viewer" } },
    ),
  );
  assert.equal(
    (await client.json("POST", f.checkup, 403, payload)).body.error.code,
    "FORBIDDEN",
  );
  await tenant(() =>
    models.Membership.updateOne(
      { userId: owner.userId },
      { $set: { role: "editor" } },
    ),
  );
  await client.json("POST", f.checkup, 200, payload);
  for (const stale of [
    { ...payload, pageRevision: f.page.revision - 1 },
    { ...payload, siteRevision: f.site.revision + 1 },
  ])
    assert.equal(
      (await client.json("POST", f.checkup, 409, stale)).body.error.code,
      "REVISION_CONFLICT",
    );
  const newer = (
    await client.json("PATCH", f.pagePath, 200, {
      revision: f.page.revision,
      data,
    })
  ).body.data;
  assert.equal(
    (await client.json("POST", f.checkup, 409, payload)).body.error.code,
    "REVISION_CONFLICT",
  );
  await client.json("POST", f.checkup, 200, {
    ...payload,
    pageRevision: newer.revision,
  });
});

test("site-wide theme configuration is admin-only, strict and revision-bound", async () => {
  const { client } = owner;
  const f = await fixture(accessibleDraft());
  const path = `${f.base}/storefront`;
  const payload = {
    revision: f.site.revision,
    theme: "editorial-brand",
    recipe: "coffee-home-v1",
  };
  await other.client.json("PATCH", path, 404, payload);
  await client.json("PATCH", path, 400, { ...payload, demoOnly: true });
  await client.json("PATCH", path, 400, { ...payload, theme: "arbitrary-css" });
  await client.json("PATCH", path, 409, {
    ...payload,
    revision: f.site.revision + 1,
  });
  await tenant(() =>
    models.Membership.updateOne(
      { userId: owner.userId },
      { $set: { role: "editor" } },
    ),
  );
  await client.json("PATCH", path, 403, payload);
  await tenant(() =>
    models.Membership.updateOne(
      { userId: owner.userId },
      { $set: { role: "admin" } },
    ),
  );
  const csrf = await client
    .make("PATCH", path)
    .set("X-CSRF-Token", "wrong")
    .send(payload);
  assert.equal(csrf.status, 403);
  const change = (await client.json("PATCH", path, 200, payload)).body.data;
  assert.equal(change.storefrontTheme, "editorial-brand");
  assert.equal(change.storefrontRecipe, "coffee-home-v1");
  assert.equal(change.revision, f.site.revision + 1);
  assert.equal(change.planRevision, f.site.planRevision);
  const updated = (await client.json("GET", f.pagePath, 200)).body.data;
  assert.equal(updated.revision, f.page.revision + 1);
  assert.deepEqual(updated.blocks, f.page.blocks);
  assert.deepEqual(updated.presentation, f.page.presentation);
  const replay = (
    await client.json("PATCH", path, 200, {
      ...payload,
      revision: change.revision,
    })
  ).body.data;
  assert.equal(replay.revision, change.revision);
  await client.json("PATCH", path, 409, payload);
  const preview = (
    await client.json("GET", `${f.pagePath}/canvas-preview`, 200)
  ).body.data;
  assert.match(preview.html, /storefront-editorial-brand/);
});

test("only completed current review findings survive; page, plan, site and frozen sources invalidate them", async () => {
  const { client } = owner;
  const product = (
    await client.json("POST", "/products", 201, {
      name: "Fixture product",
      status: "draft",
    })
  ).body.data;
  const f = await fixture(accessibleDraft(), [product.id]);
  const record = await review(f);
  const m = (await asCheckup(f.checkup)).matchedReport;
  assert.ok(m);
  assert.equal(m.reviewMode, "text");
  assert.equal(typeof m.structuralScore, "number");
  assert.deepEqual(
    m.findings.filter((i) => i.blockKey).map((i) => i.blockKey),
    ["overview"],
  );
  assert.ok(m.findings.some((i) => i.blockKey === null));
  assert.equal("summary" in m, false);
  assert.equal("screenshots" in m, false);

  // Keep page/site/plan values constant to isolate the frozen-product check.
  await client.json("PATCH", `/products/${product.id}`, 200, {
    revision: product.revision,
    data: { name: "Updated fixture product", status: "draft" },
  });
  assert.equal((await asCheckup(f.checkup)).matchedReport, null);
  await review(f);
  assert.ok((await asCheckup(f.checkup)).matchedReport);

  // Even normal successful, unchanged-content saves advance the revision.
  const saved = (
    await client.json("PATCH", f.pagePath, 200, {
      revision: f.page.revision,
      data: accessibleDraft(),
    })
  ).body.data;
  assert.equal(saved.revision, f.page.revision + 1);
  assert.equal((await asCheckup(f.checkup)).matchedReport, null);
  await review(f);
  assert.ok((await asCheckup(f.checkup)).matchedReport);
  const updated = (
    await client.json("PUT", `${f.base}/plan`, 200, {
      revision: f.site.planRevision,
      nodes,
      keywords: [],
      clusters: [],
    })
  ).body.data;
  assert.equal((await asCheckup(f.checkup)).matchedReport, null);
  await client.json("POST", `${f.base}/plan/confirm`, 200, {
    revision: updated.planRevision,
  });
  await review(f);
  assert.ok((await asCheckup(f.checkup)).matchedReport);
  await client.json("PATCH", f.base, 200, {
    revision: f.site.revision,
    data: { ...f.inputs, brandColor: "#365824" },
  });
  assert.equal((await asCheckup(f.checkup)).matchedReport, null);
  assert.ok(record);
  assert.equal(calls, 0);
});
