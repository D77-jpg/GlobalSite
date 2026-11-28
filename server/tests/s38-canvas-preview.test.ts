import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { DomUtils, parseDocument } from "htmlparser2";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import supertest, { type Response } from "supertest";
import { renderStaticPage, type Snapshot } from "../src/services/static-template.service";
import type { PageInput } from "../src/validators/sites.validator";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://localhost:5173";
const password = "Fixture-" + randomBytes(20).toString("hex");
const pitchGrid = "s38-canvas-product-grid";
const pitch = "A compact choice for a dedicated brew counter.";
const detailLead = "Compare setup options for your space.";
const privateNote = "Synthetic private design note";
const detailPath = "/products/brew-model";
const encodedText = 'Plain <img src="https://example.invalid/pixel" onerror="alert(1)">';

process.env.NODE_ENV = "test";
process.env.PUBLIC_URL = origin;
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.STORAGE_DRIVER = "local";
process.env.SMTP_HOST = "";
process.env.MONGOMS_VERSION ??= "7.0.14";

let mongo: MongoMemoryReplSet | undefined;
let storage: string | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;

before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-s38-canvas-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  process.env.MONGODB_URI = mongo.getUri("globalsite");
  await (await import("../src/db")).connectDatabase();
  app = (await import("../src/app")).createApp();
});
after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) await fs.rm(storage, { recursive: true, force: true });
});

class Client {
  readonly jar = new Map<string, string>();
  cookie() {
    return [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
  }
  async request(
    method: "GET" | "POST" | "PATCH" | "PUT",
    url: string,
    expected: number,
    data?: unknown,
  ): Promise<Response> {
    const api = supertest(app);
    const methods = { GET: api.get, POST: api.post, PATCH: api.patch, PUT: api.put };
    let request = methods[method]("/api/v1" + url).set("Cookie", this.cookie());
    if (method !== "GET") {
      request = request
        .set("Origin", origin)
        .set("X-CSRF-Token", this.jar.get("gs_csrf") ?? "");
    }
    if (data !== undefined) request = request.send(data as object);
    const result = await request;
    assert.equal(result.status, expected, `${method} ${url}: ${result.body.error?.code ?? "unexpected response"}`);
    if (result.ok && data !== undefined) assertRequest(method, url, data);
    assertResponse(method, url, result.status, result.body, result.type);
    for (const cookie of (result.headers["set-cookie"] ?? []) as string[]) {
      const [name, value] = cookie.split(";")[0].split("=");
      this.jar.set(name, value);
    }
    return result;
  }
}

async function mailToken(client: Client, receipt: string) {
  const response = await client.request("GET", `/dev/mail/${receipt}`, 200);
  const token = new URL(response.body.data.text).searchParams.get("token");
  assert.ok(token);
  return token;
}

async function account(name: string) {
  const email = `s38-${name}-${randomBytes(5).toString("hex")}@example.invalid`;
  const client = new Client();
  const reg = await client.request("POST", "/auth/register", 202, {
    email, password, name, organizationName: `${name} Fixture`, locale: "en",
  });
  await client.request("POST", "/auth/verify-email", 200, {
    token: await mailToken(client, reg.body.data.devReceipt),
  });
  await client.request("POST", "/auth/login", 200, { email, password });
  const me = (await client.request("GET", "/auth/me", 200)).body.data;
  return { client, email, organizationId: String(me.organizationId) };
}

function block(key: string, heading: string, body: string): PageInput["blocks"][number] {
  return { key, type: "text", heading, body, table: null, faq: [], assetId: null, alt: "", refs: [] };
}

const presentation: NonNullable<PageInput["presentation"]> = {
  headline: "Built for modern brew bars",
  summary: detailLead,
  navigationLabel: "Brew equipment",
  primaryActionLabel: "Discuss setup",
  primaryActionTarget: "inquiry",
  visualStyle: "industrial",
  heroLayout: "stacked",
  designNotes: privateNote,
};
const makeItem = (body: string, href = detailPath) => ({
  title: "Brew Model", body, assetId: null, alt: "", href, refs: [],
});
function pageInput(gridKey = pitchGrid): PageInput {
  return {
    title: "Canvas Fixture | Overview",
    metaDescription: "Overview for hospitality buyers.",
    refs: [],
    presentation,
    blocks: [
      block("overview", "Overview & fit", `${encodedText}\nUse the guide to plan your layout.`),
      {
        ...block(gridKey, "Compare brew equipment", "Options for your counter."),
        type: "product-grid",
        items: [makeItem(pitch)],
        design: { purpose: "discovery", frame: "index", ratio: "landscape", fit: "contain", focus: "center", density: "comfortable" },
      },
    ],
  };
}

function elements(html: string) {
  return DomUtils.findAll(() => true, parseDocument(html).children);
}

function editable(html: string) {
  const markers = elements(html).filter((el) => "data-canvas-field" in el.attribs);
  const out = new Map<string, string>();
  for (const el of markers) {
    const field = el.attribs["data-canvas-field"];
    assert.ok(!out.has(field), `duplicate field: ${field}`);
    out.set(field, el.children.map((child) => {
      if (child.type === "text") return child.data;
      assert.ok("name" in child && child.name === "br", `${field} is not a text leaf`);
      return "\n";
    }).join(""));
  }
  return out;
}

function staticFixture(homeInput: PageInput) {
  const productId = "a".repeat(24);
  const home = { ...homeInput, path: "/", type: "home" };
  const detail = {
    path: detailPath, type: "product", productId, title: "Brew Model",
    metaDescription: "Product overview.", presentation, blocks: [],
  };
  const s: Snapshot = {
    site: { name: "Fixture", templateId: "machinery", language: "en" },
    pages: [home, detail],
    products: [{ id: productId, name: "Brew Model", category: null, assetIds: [] }],
    settings: { canonicalBaseUrl: "https://fixture.invalid" },
    facts: [], assets: {}, createdAt: "2026-01-01T00:00:00.000Z",
  };
  return { s, home, detail, productId };
}

function undecorate(html: string) {
  return html
    .replace(/ data-canvas-field="[^"]+"/g, "")
    .replace(/(<div class="section-heading") id="block-[a-z0-9-]+"/g, "$1");
}

test("static renderer only decorates editable leaves; product pitch is explicit and page local", () => {
  const { s, home, detail, productId } = staticFixture(pageInput());
  const field = `product:${productId}:pitch`;
  const ordinaryHtml = renderStaticPage(s, home);
  assert.ok(ordinaryHtml.includes(`<p>${pitch}</p>`));
  assert.ok(!ordinaryHtml.includes("data-canvas-field"));
  const canvasHtml = renderStaticPage(s, home, { canvas: true });
  assert.equal(undecorate(canvasHtml), ordinaryHtml, "canvas uses the same layout and saved card copy as builds");
  assert.equal(editable(canvasHtml).get(field), pitch);

  const legacy = staticFixture(pageInput("product-range"));
  const legacyHtml = renderStaticPage(legacy.s, legacy.home);
  assert.ok(legacyHtml.includes(`<p>${detailLead}</p>`));
  assert.ok(!legacyHtml.includes(pitch));
  assert.ok(!editable(renderStaticPage(legacy.s, legacy.home, { canvas: true })).has(field));
  const grid = home.blocks[1];
  for (const items of [
    [makeItem("")],
    [makeItem(" ")],
    [makeItem("Information to be confirmed.")],
    [makeItem("Specify the VB- for a new brew counter.")],
    [makeItem(pitch), makeItem("A duplicate destination.")],
    [makeItem(pitch, detailPath + "#inquiry")],
  ]) {
    // No selection filter, so the fallback summary is visible in every case.
    home.blocks[1] = { ...grid, design: undefined, items };
    const html = renderStaticPage(s, home, { canvas: true });
    assert.ok(!editable(html).has(field), "unsafe or ambiguous pitch must not be editable");
    assert.ok(html.includes(`<p>${detailLead}</p>`));
  }
  home.blocks[1] = grid;
  s.pages.push({ ...detail, path: "/other-brew-model" });
  assert.ok(!editable(renderStaticPage(s, home, { canvas: true })).has(field));
  assert.ok(!editable(renderStaticPage(s, detail, { canvas: true })).has(field));
});

test("authenticated canvas GET is private, read-only, tenant-scoped and safely renders saved copy", async (t) => {
  const owner = await account("owner"), viewer = await account("viewer");
  const c = owner.client;
  const product = (await c.request("POST", "/products", 201, { name: "Brew Model" })).body.data;
  const site = (await c.request("POST", "/sites", 201, {
    name: "Canvas Fixture", templateId: "machinery", targetMarkets: ["France"],
    language: "en", brandColor: "#142d59", logoId: null, productIds: [product.id],
    buyerProfile: {
      businessModel: "manufacturer", audiences: ["Hospitality buyers"],
      buyerNeeds: ["Brew counters"], primaryAction: "quote", referenceUrls: [],
    },
  })).body.data;
  const plan = (await c.request("PUT", `/sites/${site.id}/plan`, 200, {
    revision: site.planRevision,
    nodes: [
      { key: "home", path: "/", title: site.name, type: "home", parentKey: null, productId: null, keywords: [], intent: "source" },
      { key: "brew-model", path: detailPath, title: product.name, type: "product", parentKey: "home", productId: product.id, keywords: [], intent: "compare" },
    ],
    keywords: [], clusters: [],
  })).body.data;
  await c.request("POST", `/sites/${site.id}/plan/confirm`, 200, { revision: plan.planRevision });
  const create = async (nodeKey: string) =>
    (await c.request("POST", `/sites/${site.id}/pages`, 201, { nodeKey })).body.data;
  const home = await create("home"), detail = await create("brew-model");
  const homeUrl = `/pages/${home.id}`, detailUrl = `/pages/${detail.id}`;
  const canvasUrl = `${homeUrl}/canvas-preview`;
  const data = pageInput();
  await c.request("PATCH", detailUrl, 200, {
    revision: detail.revision,
    data: { title: product.name, metaDescription: "Product overview.", presentation, refs: [], blocks: [block("overview", "Selection", "Start by reviewing your counter layout.")] },
  });
  const saved = (await c.request("PATCH", homeUrl, 200, { revision: home.revision, data })).body.data;
  const beforeRead = await c.request("GET", homeUrl + "/preview", 200);
  const denied = await viewer.client.request("GET", canvasUrl, 404);
  const missing = await viewer.client.request("GET", `/pages/${new mongoose.Types.ObjectId()}/canvas-preview`, 404);
  assert.equal(denied.body.error.code, missing.body.error.code);
  await new Client().request("GET", canvasUrl, 401);
  await c.request("GET", "/pages/not-an-id/canvas-preview", 400);

  const invitation = (await c.request("POST", "/invitations", 201, { email: viewer.email, role: "viewer" })).body.data;
  await viewer.client.request("POST", "/invitations/accept", 200, {
    token: await mailToken(viewer.client, invitation.devReceipt),
  });
  await viewer.client.request("POST", `/organizations/${owner.organizationId}/select`, 200);
  assert.equal((await viewer.client.request("GET", "/auth/me", 200)).body.data.role, "viewer");
  const countFetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Preview must not call fetch");
  });
  const response = await viewer.client.request("GET", canvasUrl, 200);
  assert.equal(countFetch.mock.callCount(), 0);
  assert.equal(response.headers["cache-control"], "private, no-store");
  assert.equal(response.headers["x-robots-tag"], "noindex, nofollow");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["set-cookie"], undefined);
  assert.equal(response.headers["access-control-allow-origin"], undefined);
  const { html, hash, issues } = response.body.data;
  assert.equal(hash, saved.hash);
  assert.deepEqual(issues, saved.issues);
  assert.deepEqual(await c.request("GET", homeUrl, 200).then((r) => r.body.data), saved);
  assert.equal(undecorate(html), beforeRead.body.data.html);
  const markerMap = editable(html);
  assert.deepEqual(markerMap, new Map([
    ["headline", presentation.headline],
    ["summary", presentation.summary],
    ["primaryActionLabel", presentation.primaryActionLabel],
    ["block:overview:heading", "Overview & fit"],
    ["block:overview:body", `${encodedText}\nUse the guide to plan your layout.`],
    [`block:${pitchGrid}:heading`, "Compare brew equipment"],
    [`block:${pitchGrid}:body`, "Options for your counter."],
    [`product:${product.id}:pitch`, pitch],
  ]));
  const nodes = elements(html);
  assert.ok(nodes.some(({ name, attribs }) => name === "meta" && attribs.name === "robots" && attribs.content === "noindex,nofollow"));
  assert.ok(!nodes.some(({ name, attribs }) => ["script", "link", "iframe"].includes(name) || Object.keys(attribs).some((k) => /^on/i.test(k))));
  assert.ok(nodes.filter(({ name }) => name === "img").every(({ attribs }) => attribs.src.startsWith("/api/v1/assets/")));
  assert.ok(nodes.some(({ attribs }) => attribs.id === "block-" + pitchGrid));
  assert.ok(nodes.some(({ attribs }) => attribs.id === "block-overview"));
  assert.ok(nodes.some(({ attribs }) => attribs.id === "collection"));
  const form = nodes.find(({ name }) => name === "form");
  assert.ok(form);
  assert.equal(form.attribs["data-endpoint"], "");
  assert.ok(!("action" in form.attribs));
  assert.ok(DomUtils.findAll(({ name, attribs }) => name === "fieldset" && "disabled" in attribs, form.children).length);
  for (const secret of [privateNote, password, ...viewer.client.jar.values()]) {
    assert.ok(secret && !response.text.includes(secret), "must not return private settings or credentials");
  }
  await viewer.client.request("PATCH", homeUrl, 403, { revision: saved.revision, data });
  await viewer.client.request("POST", `${homeUrl}/preview-draft`, 403, data);

  // Draft validation and PATCH use the existing contracts and revision guard.
  const edited = structuredClone(data);
  edited.blocks[1].items![0].body = "This design has 73 years of experience.";
  const draft = (await c.request("POST", `${homeUrl}/preview-draft`, 200, edited)).body.data;
  assert.ok(draft.html.includes(edited.blocks[1].items![0].body));
  assert.ok(draft.issues.some((i: { code: string; blockKey: string }) => i.code === "UNSOURCED_NUMBER" && i.blockKey === pitchGrid));
  assert.equal((await c.request("GET", canvasUrl, 200)).body.data.hash, hash);
  const editedPitch = "A good fit for a flexible counter layout.";
  edited.blocks[1].items![0].body = editedPitch;
  const savedAgain = (await c.request("PATCH", homeUrl, 200, { revision: saved.revision, data: edited })).body.data;
  await c.request("PATCH", homeUrl, 409, { revision: saved.revision, data });
  const reloaded = (await viewer.client.request("GET", canvasUrl, 200)).body.data;
  assert.equal(reloaded.hash, savedAgain.hash);
  assert.notEqual(reloaded.hash, hash);
  assert.equal(editable(reloaded.html).get(`product:${product.id}:pitch`), editedPitch);
  const detailHtml = (await viewer.client.request("GET", detailUrl + "/canvas-preview", 200)).body.data.html;
  assert.equal(editable(detailHtml).get("block:overview:heading"), "Selection");
  assert.ok(!detailHtml.includes(editedPitch));

  // Replaying a retired access cookie cannot read; a retired refresh revokes
  // the rotated session as well, even if the viewer membership still exists.
  const stale = new Client();
  for (const entry of viewer.client.jar) stale.jar.set(...entry);
  await viewer.client.request("POST", "/auth/refresh", 200);
  await stale.request("GET", canvasUrl, 401);
  await stale.request("POST", "/auth/refresh", 401);
  await viewer.client.request("GET", canvasUrl, 401);
});

test("legacy saved previews retain their renderer until explicitly opened on the canvas", async () => {
  const { client } = await account("legacy");
  const site = (await client.request("POST", "/sites", 201, {
    name: "Legacy Fixture", templateId: "machinery", targetMarkets: ["France"],
    language: "en", brandColor: "#142d59", logoId: null, productIds: [],
  })).body.data;
  await client.request("PUT", `/sites/${site.id}/plan`, 200, {
    revision: site.planRevision,
    nodes: [{ key: "home", path: "/", title: site.name, type: "home", parentKey: null, productId: null, keywords: [], intent: "source" }],
    keywords: [], clusters: [],
  });
  const page = (await client.request("POST", `/sites/${site.id}/pages`, 201, { nodeKey: "home" })).body.data;
  const url = `/pages/${page.id}`;
  const preview = (await client.request("GET", `${url}/preview`, 200)).body.data;
  const canvas = (await client.request("GET", `${url}/canvas-preview`, 200)).body.data;
  assert.ok(preview.html.includes("Preview · Not published"));
  assert.ok(!preview.html.includes("data-canvas-field"));
  assert.ok(!canvas.html.includes("Preview · Not published"));
  assert.equal(canvas.hash, page.hash);
  assert.deepEqual(canvas.issues, preview.issues);
  assert.equal(editable(canvas.html).get("headline"), site.name);
  assert.equal(editable(canvas.html).get("summary"), page.metaDescription);
  assert.ok(editable(canvas.html).get("primaryActionLabel"));
});
