import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import supertest from "supertest";
import {
  SHIPPED_SKILL_IDS,
  getShippedSkill,
  listShippedSkills,
  resolveSkillAccess,
} from "../src/services/skill-registry.service";
import {
  packSkillGuidance,
  recommendedDesignPacks,
  siteSkillProfile,
} from "../src/services/site-skill-profile";
import { assertRequest, assertResponse } from "./contract";

const origin = "http://127.0.0.1:5188";
const password = `SkillReg-${randomBytes(16).toString("hex")}`;
let storage: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let app: ReturnType<typeof import("../src/app").createApp>;
let models: typeof import("../src/models");
let runIdentity: typeof import("../src/models/tenant-context").runIdentity;
let owner: Awaited<ReturnType<typeof account>>;
let other: Awaited<ReturnType<typeof account>>;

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
      `${method} ${url}: expected ${status}, got ${response.status} (${response.body?.error?.code ?? JSON.stringify(response.body)})`,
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
    email,
    organizationId: String(organizationId),
    userId: String(user.id),
  };
}

async function inviteIntoOrg(
  inviter: Awaited<ReturnType<typeof account>>,
  role: "viewer" | "editor",
) {
  const member = await account(`Member-${role}`);
  const invite = await inviter.client.json("POST", "/invitations", 201, {
    email: member.email,
    role,
  });
  const mail = await inviter.client.json(
    "GET",
    `/dev/mail/${invite.body.data.devReceipt}`,
    200,
  );
  const token = new URL(mail.body.data.text).searchParams.get("token");
  await member.client.json("POST", "/invitations/accept", 200, { token });
  await member.client.json(
    "POST",
    `/organizations/${inviter.organizationId}/select`,
    200,
  );
  return member;
}

const baseSiteInput = {
  name: "Keller Precision Valves",
  templateId: "machinery",
  targetMarkets: ["Germany"],
  language: "en",
  brandColor: "#14242b",
  logoId: null,
  productIds: [],
};

before(async (t) => {
  t.mock.method(dotenv, "config", () => ({ parsed: {} }));
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "globalsite-s49-skills-"));
  Object.assign(process.env, {
    NODE_ENV: "test",
    PUBLIC_URL: origin,
    STORAGE_ROOT: storage,
    STORAGE_DRIVER: "local",
    SMTP_HOST: "",
    CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  });
  delete process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION ?? "7.0.14" },
  });
  process.env.MONGODB_URI = mongo.getUri("globalsite");
  await (await import("../src/db")).connectDatabase(process.env.MONGODB_URI);
  models = await import("../src/models");
  ({ runIdentity } = await import("../src/models/tenant-context"));
  app = (await import("../src/app")).createApp();
  other = await account("Tenant B Org");
});

beforeEach(async () => {
  delete process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK;
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.match(path.basename(storage), /^globalsite-s49-skills-/);
    await fs.rm(storage, { recursive: true, force: true });
  }
});

// ── Unit Tests ───────────────────────────────────────────────────────────────

test("S49-2 unit: shipped 5-in-1 skill bundles load with strict allowlist & deterministic bundleHash", () => {
  const skills = listShippedSkills();
  assert.deepEqual(
    skills.map((s) => s.manifest.id),
    [...SHIPPED_SKILL_IDS],
  );
  for (const s of skills) {
    assert.match(s.bundleHash, /^[a-f0-9]{64}$/);
    assert.ok(s.copyRules.length > 200, `${s.manifest.id} copyRules loaded`);
    assert.ok(Object.keys(s.blueprint.pageBlueprints).length >= 2);
    assert.ok(Object.keys(s.artDirection.lenses).length >= 1);
    assert.ok(s.guardrails.viewports.length >= 2);
  }
  assert.equal(getShippedSkill("../brand-site"), null);
  assert.equal(getShippedSkill("unknown-skill"), null);
  assert.equal(
    getShippedSkill("industrial-flagship")?.bundleHash,
    listShippedSkills()[0].bundleHash,
  );
});

test("S49-2 unit: resolveSkillAccess matrix across plans, tiers, and active/expired/revoked entitlements", () => {
  const freeManifest = getShippedSkill("industrial-precision")!.manifest;
  const proManifest = getShippedSkill("industrial-flagship")!.manifest;
  const addonManifest = getShippedSkill("architectural-monolith")!.manifest;
  const now = new Date("2026-12-10T00:00:00Z");

  // Free tier always unlocked
  for (const plan of ["trial", "starter", "growth"] as const) {
    const res = resolveSkillAccess(freeManifest, plan, [], now);
    assert.equal(res.unlocked, true);
    assert.equal(res.unlockReason, "included_free");
  }

  // Pro tier locked on trial, unlocked on starter/growth, or with active entitlement
  assert.deepEqual(resolveSkillAccess(proManifest, "trial", [], now), {
    unlocked: false,
    unlockReason: "pro_plan_required",
  });
  assert.equal(
    resolveSkillAccess(proManifest, "starter", [], now).unlockReason,
    "included_plan",
  );
  assert.equal(
    resolveSkillAccess(proManifest, "growth", [], now).unlocked,
    true,
  );
  assert.equal(
    resolveSkillAccess(
      proManifest,
      "trial",
      [{ skillId: proManifest.id, status: "active", expiresAt: null }],
      now,
    ).unlockReason,
    "entitlement_active",
  );

  // Addon tier locked on all plans unless active non-expired entitlement exists
  assert.equal(
    resolveSkillAccess(addonManifest, "growth", [], now).unlockReason,
    "addon_required",
  );
  assert.equal(
    resolveSkillAccess(
      addonManifest,
      "trial",
      [
        {
          skillId: addonManifest.id,
          status: "active",
          expiresAt: new Date("2026-12-01T00:00:00Z"),
        },
      ],
      now,
    ).unlocked,
    false,
  );
  assert.equal(
    resolveSkillAccess(
      addonManifest,
      "trial",
      [{ skillId: addonManifest.id, status: "revoked", expiresAt: null }],
      now,
    ).unlocked,
    false,
  );
  assert.equal(
    resolveSkillAccess(
      addonManifest,
      "trial",
      [
        {
          skillId: addonManifest.id,
          status: "active",
          expiresAt: new Date("2027-01-01T00:00:00Z"),
        },
      ],
      now,
    ).unlockReason,
    "entitlement_active",
  );
});

test("S49-2 unit: site-skill-profile seamlessly resolves both skillIds and legacy pack names", () => {
  const byPack = siteSkillProfile("flagship");
  const bySkill = siteSkillProfile("industrial-flagship");
  assert.equal(bySkill.hash, byPack.hash);
  assert.equal(bySkill.guidance, byPack.guidance);
  assert.equal(
    packSkillGuidance("industrial-flagship"),
    packSkillGuidance("flagship"),
  );

  const recFlagship = recommendedDesignPacks({
    skillId: "industrial-flagship",
    plan: { strategy: { buyingJourney: "configured-sourcing" } },
  });
  assert.equal(recFlagship.primary, "flagship");
  assert.equal(recFlagship.alternate, "precision");
  assert.deepEqual(recFlagship.packs, ["flagship", "precision"]);

  const recAtelier = recommendedDesignPacks({
    skillId: "home-atelier",
    plan: { strategy: { buyingJourney: "technical-selection" } },
  });
  assert.equal(recAtelier.primary, "atelier");
  assert.equal(recAtelier.alternate, "flagship");

  // Unset skillId preserves legacy byte-identical behavior
  const base = siteSkillProfile();
  assert.notEqual(base.hash, byPack.hash);
});

// ── Real HTTP Contract + RBAC + Entitlement + Tenant Isolation Tests ─────────

test("S49-2 HTTP: GET /skills, GET /skills/:skillId, and PUT /sites/:id/skill enforce contract, entitlement, and optimistic locking", async () => {
  owner = await account("Tenant A Org");
  // Unauthenticated rejected
  const anon = new Client();
  await anon.json("GET", "/skills", 401);

  // Authenticated trial org sees 8 skills: 2 free unlocked, 1 pro locked, 5 addons locked
  const listRes = await owner.client.json("GET", "/skills", 200);
  assert.equal(listRes.body.data.plan, "trial");
  assert.equal(listRes.body.data.selfServeUnlockEnabled, true);
  assert.equal(listRes.body.data.items.length, 8);

  const byId = new Map<string, any>(
    listRes.body.data.items.map((item: any) => [item.id, item]),
  );
  assert.equal(byId.get("industrial-precision").unlocked, true);
  assert.equal(byId.get("home-atelier").unlocked, true);
  assert.equal(byId.get("industrial-flagship").unlocked, false);
  assert.equal(
    byId.get("industrial-flagship").unlockReason,
    "pro_plan_required",
  );
  for (const addonId of [
    "architectural-monolith",
    "medtech-clinical",
    "energy-grid",
    "consumer-flagship",
    "auto-components",
  ]) {
    assert.equal(byId.get(addonId).unlocked, false, `${addonId} locked on trial`);
    assert.equal(byId.get(addonId).unlockReason, "addon_required");
    assert.ok(byId.get(addonId).category, `${addonId} has category`);
    assert.ok(byId.get(addonId).previewHeroPath, `${addonId} has previewHeroPath`);
  }

  // Detail endpoint returns full 5-in-1 metadata; unknown ID returns 404
  const detail = await owner.client.json(
    "GET",
    "/skills/industrial-flagship",
    200,
  );
  assert.equal(detail.body.data.skill.id, "industrial-flagship");
  assert.ok(Object.keys(detail.body.data.skill.blueprint.pageBlueprints).length >= 2);
  assert.ok(Object.keys(detail.body.data.skill.artDirection.lenses).length >= 1);
  assert.ok(detail.body.data.skill.guardrails.viewports.length >= 2);
  assert.match(detail.body.data.skill.bundleHash, /^[a-f0-9]{12}$/);
  await owner.client.json("GET", "/skills/does-not-exist", 404);

  // Create site and select unlocked free skill
  const created = await owner.client.json("POST", "/sites", 201, baseSiteInput);
  const siteId = created.body.data.id;
  assert.equal(created.body.data.revision, 1);

  const selected = await owner.client.json("PUT", `/sites/${siteId}/skill`, 200, {
    skillId: "industrial-precision",
    revision: 1,
  });
  assert.equal(selected.body.data.skillId, "industrial-precision");
  assert.equal(selected.body.data.storefrontTheme, "precision-industrial");
  assert.equal(selected.body.data.revision, 2);

  // Idempotent re-select does not increment revision
  const idem = await owner.client.json("PUT", `/sites/${siteId}/skill`, 200, {
    skillId: "industrial-precision",
    revision: 2,
  });
  assert.equal(idem.body.data.revision, 2);

  // Stale revision fails with 409 REVISION_CONFLICT
  const conflict = await owner.client.json("PUT", `/sites/${siteId}/skill`, 409, {
    skillId: "home-atelier",
    revision: 1,
  });
  assert.equal(conflict.body.error.code, "REVISION_CONFLICT");

  // Locked addon skill fails with 403 SKILL_ENTITLEMENT_REQUIRED
  const locked = await owner.client.json("PUT", `/sites/${siteId}/skill`, 403, {
    skillId: "architectural-monolith",
    revision: 2,
  });
  assert.equal(locked.body.error.code, "SKILL_ENTITLEMENT_REQUIRED");
});

test("S49-2 HTTP RBAC: viewer cannot select site skill or grant entitlement; editor can select unlocked skill but cannot grant entitlement", async () => {
  owner = await account("Tenant A RBAC");
  const created = await owner.client.json("POST", "/sites", 201, baseSiteInput);
  const siteId = created.body.data.id;

  const viewer = await inviteIntoOrg(owner, "viewer");
  await viewer.client.json("GET", "/skills", 200);
  await viewer.client.json("PUT", `/sites/${siteId}/skill`, 403, {
    skillId: "industrial-precision",
    revision: 1,
  });
  await viewer.client.json(
    "POST",
    "/skills/architectural-monolith/entitlement",
    403,
    { action: "grant" },
  );

  // Separate org for editor test (trial plan seat limit = 2)
  const owner2 = await account("Tenant Editor Org");
  const created2 = await owner2.client.json("POST", "/sites", 201, baseSiteInput);
  const siteId2 = created2.body.data.id;
  const editor = await inviteIntoOrg(owner2, "editor");

  const editorPick = await editor.client.json(
    "PUT",
    `/sites/${siteId2}/skill`,
    200,
    {
      skillId: "home-atelier",
      revision: 1,
    },
  );
  assert.equal(editorPick.body.data.skillId, "home-atelier");
  assert.equal(editorPick.body.data.storefrontTheme, "editorial-brand");
  assert.equal(editorPick.body.data.revision, 2);

  await editor.client.json(
    "POST",
    "/skills/architectural-monolith/entitlement",
    403,
    { action: "grant" },
  );
});

test("S49-2 HTTP entitlement gate & multi-tenant isolation: production flag blocks self-serve unlock; tenant A grant never leaks to tenant B; plan upgrade unlocks Pro", async () => {
  owner = await account("Tenant A Entitlement");
  const created = await owner.client.json("POST", "/sites", 201, baseSiteInput);
  const siteId = created.body.data.id;

  // When ALLOW_SELF_SERVE_SKILL_UNLOCK=false, even admin cannot self-unlock
  process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK = "false";
  const blockedList = await owner.client.json("GET", "/skills", 200);
  assert.equal(blockedList.body.data.selfServeUnlockEnabled, false);
  const blockedGrant = await owner.client.json(
    "POST",
    "/skills/architectural-monolith/entitlement",
    403,
    { action: "grant" },
  );
  assert.equal(blockedGrant.body.error.code, "BILLING_CHECKOUT_REQUIRED");

  // Enable self-serve unlock -> admin grants addon -> site binding succeeds
  process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK = "true";
  const granted = await owner.client.json(
    "POST",
    "/skills/architectural-monolith/entitlement",
    200,
    { action: "grant", notes: "Pilot test grant" },
  );
  assert.equal(granted.body.data.skill.unlocked, true);
  assert.equal(granted.body.data.skill.unlockReason, "entitlement_active");

  const bound = await owner.client.json("PUT", `/sites/${siteId}/skill`, 200, {
    skillId: "architectural-monolith",
    revision: 1,
  });
  assert.equal(bound.body.data.skillId, "architectural-monolith");
  assert.equal(bound.body.data.revision, 2);

  // Tenant B MUST NOT see Tenant A's entitlement
  const otherList = await other.client.json("GET", "/skills", 200);
  const otherAddon = otherList.body.data.items.find(
    (item: any) => item.id === "architectural-monolith",
  );
  assert.equal(otherAddon.unlocked, false);
  assert.equal(otherAddon.unlockReason, "addon_required");

  // Revoking entitlement locks it back
  const revoked = await owner.client.json(
    "POST",
    "/skills/architectural-monolith/entitlement",
    200,
    { action: "revoke" },
  );
  assert.equal(revoked.body.data.skill.unlocked, false);

  // Upgrading org plan to starter automatically unlocks Pro skill (industrial-flagship), not Addon
  await runIdentity(() =>
    models.Organization.updateOne(
      { _id: owner.organizationId },
      { $set: { plan: "starter" } },
    ),
  );
  const starterList = await owner.client.json("GET", "/skills", 200);
  assert.equal(starterList.body.data.plan, "starter");
  const flagship = starterList.body.data.items.find(
    (item: any) => item.id === "industrial-flagship",
  );
  const addon = starterList.body.data.items.find(
    (item: any) => item.id === "architectural-monolith",
  );
  assert.equal(flagship.unlocked, true);
  assert.equal(flagship.unlockReason, "included_plan");
  assert.equal(addon.unlocked, false);
});

test("S49-C2 HTTP Live Demo & demo.css: GET /skills/:skillId/demo and /demo.css render real multi-page storefronts across all 8 packs with strict CSP", async () => {
  const creativePacks = new Set([
    "home-atelier",
    "architectural-monolith",
    "medtech-clinical",
    "energy-grid",
    "consumer-flagship",
    "auto-components",
  ]);
  for (const skillId of SHIPPED_SKILL_IDS) {
    for (const pageKey of ["home", "product", "oem"] as const) {
      const res = await other.client.json(
        "GET",
        `/skills/${skillId}/demo?page=${pageKey}`,
        200,
      );
      const data = res.body.data;
      assert.equal(data.skillId, skillId);
      assert.equal(data.pageKey, pageKey);
      assert.equal(data.pages.length, 3);
      assert.ok(data.html.includes("<!doctype html>") || data.html.includes("<!DOCTYPE html>"));
      assert.ok(!/<script\b/i.test(data.html), `${skillId}/${pageKey} must strip scripts`);
      const expectedPack = getShippedSkill(skillId)!.manifest.pack;
      assert.ok(
        data.html.includes(`pack-${expectedPack}`),
        `${skillId}/${pageKey} should render scoped pack-${expectedPack}`,
      );
      if (creativePacks.has(skillId)) {
        assert.match(data.creativeHash, /^[a-f0-9]{16}$/, `${skillId} has creativeHash`);
        assert.ok(data.html.includes("creative-site"), `${skillId} renders creative-site class`);
      }
    }
    const cssRes = await other.client.make("GET", `/skills/${skillId}/demo.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers["content-type"], /text\/css/);
    assert.equal(cssRes.headers["x-content-type-options"], "nosniff");
    assert.ok(!cssRes.text.includes("@import"));
    assert.ok(!cssRes.text.includes("url("));
    if (creativePacks.has(skillId)) {
      assert.ok(cssRes.text.includes(".creative-site"), `${skillId} demo.css contains scoped creative tokens`);
    }
  }
  await other.client.json("GET", "/skills/unknown-pack/demo?page=home", 404);
  const missingCss = await other.client.make("GET", "/skills/unknown-pack/demo.css");
  assert.equal(missingCss.status, 404);
});
