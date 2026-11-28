import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, mock, test } from "node:test";
import Ajv2020 from "ajv/dist/2020";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import type {
  AgentInputSnapshot,
  AgentSnapshotFact,
  ProviderCallable,
  ReviewCapturer,
} from "../src/services/agents/types";
import type { PageInput } from "../src/validators/sites.validator";
import {
  fixtureOutput,
  fixtureSnapshot,
  plan,
  alpha,
  beta,
  foreign,
  ref,
  power,
  founded,
  voltage,
  orgFact,
  heroImage,
} from "./s38-coffee-fixture";

// Override network/service settings before importing app config. All persistence
// goes to a disposable replica set, and all provider calls are stubbed locally.
process.env.NODE_ENV = "test";
process.env.CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.STORAGE_DRIVER = "local";
process.env.AI_STREAM_LONG_TASKS = "false";
process.env.AI_ALLOWED_HOSTS = "simulated-provider.example.com";
for (const variable of [
  "PLATFORM_AI_BASE_URL",
  "PLATFORM_AI_API_KEY",
  "PLATFORM_AI_MODEL",
  "PLATFORM_IMAGE_BASE_URL",
  "PLATFORM_IMAGE_API_KEY",
  "PLATFORM_IMAGE_MODEL",
  "SMTP_HOST",
])
  process.env[variable] = "";
process.env.MONGOMS_VERSION ??= "7.0.14";

let mongo: MongoMemoryReplSet | undefined;
let storage: string | undefined;
let models: typeof import("../src/models");
let ctx: typeof import("../src/models/tenant-context");
let agents: typeof import("../src/services/site-agents.service");
let sites: typeof import("../src/services/sites.service");
let worker: typeof import("../src/background/runtime");

before(async () => {
  storage = await fs.mkdtemp(path.join(os.tmpdir(), "gs-coffee-worker-"));
  process.env.STORAGE_ROOT = storage;
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
    binary: { version: process.env.MONGOMS_VERSION },
  });
  await (await import("../src/db")).connectDatabase(mongo.getUri("globalsite"));
  models = await import("../src/models");
  ctx = await import("../src/models/tenant-context");
  agents = await import("../src/services/site-agents.service");
  sites = await import("../src/services/sites.service");
  worker = await import("../src/background/runtime");
});
after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
  if (storage) {
    assert.equal(path.dirname(storage), path.resolve(os.tmpdir()));
    assert.ok(path.basename(storage).startsWith("gs-coffee-worker-"));
    await fs.rm(storage, { recursive: true, force: true });
  }
});

async function tenantFixture(label: string) {
  const actor = new mongoose.Types.ObjectId();
  const organization = await ctx.runIdentity(() =>
    models.Organization.create({
      name: label,
      slug: label,
      plan: "growth",
      ownerUserId: actor,
    }),
  );
  const tenant = <T>(fn: () => T) =>
    ctx.runWithTenant(String(organization._id), fn);
  await tenant(() =>
    models.Membership.create({
      userId: actor,
      role: "admin",
      status: "active",
    }),
  );
  return { actor: String(actor), tenant, orgId: String(organization._id) };
}

async function fixtureSite(evidence = true) {
  const owner = await tenantFixture("coffee-fixture-" + randomUUID());
  const snapshot = fixtureSnapshot();
  // New IDs ensure each synthetic test uses independent rows in the replica set.
  const ids = new Map<string, string>();
  const replace = (id: string) => {
    if (!ids.has(id)) ids.set(id, String(new mongoose.Types.ObjectId()));
    return ids.get(id)!;
  };
  const translate = <T>(value: T): T =>
    JSON.parse(
      JSON.stringify(value).replace(
        /"([a-f0-9]{24})"/g,
        (_, id: string) => `"${replace(id)}"`,
      ),
    );
  const mappedPlan = translate(plan);
  const dto = translate(fixtureOutput(evidence));
  const outsiders = await tenantFixture("coffee-other-" + randomUUID());
  const outsideFact = orgFact(
    "09",
    "company.warranty",
    "Coverage depends on the model and intended use.",
  );
  const unselectedSku = translate({ _id: foreign });
  const nonSiteFact = translate(
    orgFact("0a", "product.specifications.voltage", "400 V", {
      subjectType: "product",
      subjectId: foreign,
      status: "candidate",
    }),
  );
  const createFact = (f: AgentSnapshotFact, defaultSourceKind = "manual") =>
    models.FactSheet.create({
      _id: f.id,
      subjectType: f.subjectType,
      ...(f.subjectId ? { subjectId: f.subjectId } : {}),
      type: f.type,
      value: f.value,
      unit: f.unit,
      source: { kind: defaultSourceKind, quote: f.value, ...f.source },
      status: f.status,
      revision: f.revision,
    });
  await outsiders.tenant(async () => {
    await createFact(translate(outsideFact));
    await models.Asset.create({
      _id: replace("400000000000000000000001"),
      key: "foreign.png",
      mime: "image/png",
      sha256: "1".repeat(64),
    });
  });
  return owner.tenant(async () => {
    if (evidence)
      for (const image of translate(snapshot.coffeeAssets ?? []))
        await models.Asset.create({
          _id: image.id,
          key: `${image.id}.fixture`,
          mime: image.mime,
          sha256: image.sha256,
          generatedConcept: image.concept,
        });
    for (const p of translate(snapshot.products))
      await models.Product.create({
        _id: p.id,
        sku: p.name,
        name: p.name,
        assetIds: evidence ? p.assetIds : [],
      });
    await models.Product.create({
      ...unselectedSku,
      sku: "VC-Unselected",
      name: "VC-Unselected",
    });
    await createFact(nonSiteFact);
    if (evidence)
      for (const f of translate(snapshot.facts))
        await createFact(
          f.id === replace(founded.id) ? { ...f, status: "candidate" } : f,
        );
    const site = await models.Site.create({
      name: "Fixture Coffee",
      templateId: "machinery",
      brandColor: "#123456",
      targetMarkets: ["Canada"],
      language: "en",
      productIds: [replace(alpha), replace(beta)],
      storefrontRecipe: "coffee-home-v1",
      storefrontTheme: "precision-industrial",
      demoMode: evidence,
    });
    const id = String(site._id);
    const planned = await sites.savePlan(
      id,
      { revision: site.planRevision, ...mappedPlan },
      owner.actor,
    );
    await sites.confirmPlan(id, planned.planRevision, owner.actor);
    const queue = (step: string, request = randomUUID(), pageKey = "home") =>
      owner.tenant(() =>
        agents.queueAgent(
          id,
          { step, consent: true, ...(step === "design" ? {} : { pageKey }) },
          request,
          owner.actor,
        ),
      );
    return {
      ...owner,
      id,
      queue,
      dto,
      snapshot,
      replace,
      outsiderFactId: replace(outsideFact.id),
      outsiderImage: replace("400000000000000000000001"),
    };
  });
}

async function handoff<T>(
  fixture: Awaited<ReturnType<typeof fixtureSite>>,
  runId: string,
  run: (
    task: NonNullable<Awaited<ReturnType<typeof worker.claimTask>>>,
  ) => Promise<T>,
) {
  const task = await worker.claimTask(new Date(), "heavy");
  assert.ok(task && task.payload.runId === runId);
  return fixture.tenant(() => run(task));
}

const fakeText =
  (output: unknown): ProviderCallable =>
  async (_system, _input, operationId, save) => {
    const { reserve, settle } = await import("../src/services/usage.service");
    assert.equal(await reserve("ai_tokens", 4000, operationId), true);
    const result = { tokens: 19, output };
    await save(result);
    await settle("ai_tokens", operationId, result.tokens);
    return result;
  };

function detailPage(
  composition: NonNullable<PageInput["presentation"]>["composition"],
): PageInput {
  const blocks = [
    "specs",
    "material",
    "application",
    "certifications",
    "oem",
    "moq",
    "samples",
    "packaging",
    "layout-check",
    "purchasing-check",
  ];
  return {
    title: "VC-2X | Equipment selection",
    metaDescription:
      "Review installation needs for the espresso station before requesting a quote.",
    refs: [],
    presentation: {
      navigationLabel: "VC-2X",
      headline: "Plan the espresso station",
      summary: "Review the installation before choosing a machine.",
      primaryActionLabel: "Request a trade quote",
      visualStyle: "industrial",
      heroLayout: "stacked",
      designNotes: "",
      composition,
    },
    blocks: blocks.map((key) => ({
      key,
      heading: key,
      type: key === "specs" ? "specs" : "text",
      body:
        key === "layout-check"
          ? "Sketch your counter depth and the positions of electrical supply, drainage, water filtration and cleaning supplies. Check where cups and milk are staged during service and whether employees can move between preparation and pickup without crossing paths. Keep enough clearance behind the equipment for regular cleaning and for a technician to reach service connections. Review the sketch with your installer before ordering."
          : key === "purchasing-check"
            ? "Prepare a request with your chosen equipment, installation market, intended quantity and receiving location. Add photographs or a drawing of the site where useful, and discuss which configuration details should be checked before ordering. Confirm who reviews the installation plan and who will test the machine after delivery so the appropriate people can respond to questions."
            : "Contact our team for confirmed details.",
      refs: [],
      faq: [],
      alt: "",
      assetId: null,
      table:
        key === "specs"
          ? { columns: ["Specification", "Value"], rows: [] }
          : null,
      design: {
        purpose: "selection",
        frame: key === "specs" ? "table" : "band",
        ratio: "natural",
        fit: "contain",
        focus: "center",
        density: "compact",
      },
    })),
  };
}

test("real Worker scheduler + simulated HTTP provider: closed schema, manual demo fact and one metered draft", async () => {
  const f = await fixtureSite();
  const strictSchema = new Ajv2020();
  mock.method(dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  let requests = 0;
  try {
    mock.method(
      globalThis,
      "fetch",
      async (url: unknown, init?: RequestInit) => {
        assert.equal(
          String(url),
          "https://simulated-provider.example.com/v1/chat/completions",
        );
        const payload = JSON.parse(String(init?.body));
        const prompt = JSON.parse(
          payload.messages[1].content.split("\n").slice(2).join("\n"),
        );
        assert.equal(payload.response_format.type, "json_schema");
        assert.equal(payload.response_format.json_schema.strict, true);
        assert.equal(
          strictSchema.compile(payload.response_format.json_schema.schema)(
            f.dto,
          ),
          true,
        );
        assert.equal(prompt.recipe, "coffee-home-v1");
        assert.equal(
          prompt.facts.find(
            (x: { factId: string }) => x.factId === f.replace(founded.id),
          )?.demo,
          true,
        );
        assert.equal(
          prompt.facts.some(
            (x: { subjectId: string }) => x.subjectId === f.replace(foreign),
          ),
          false,
        );
        assert.equal(
          prompt.facts.some(
            (x: { factId: string }) => x.factId === f.outsiderFactId,
          ),
          false,
        );
        assert.equal(
          prompt.images.some(
            (x: { assetId: string }) => x.assetId === f.outsiderImage,
          ),
          false,
        );
        assert.doesNotMatch(
          JSON.stringify(prompt),
          /"sha256"|\.fixture|"source"\s*:/,
        );
        requests++;
        return Response.json({
          usage: { total_tokens: 27 },
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(f.dto) },
            },
          ],
        });
      },
    );
    const { encrypt } = await import("../src/services/credential-crypto");
    await f.tenant(() =>
      models.AgentAiProvider.create({
        name: "default",
        enabled: true,
        outputMode: "json_schema",
        baseUrl: "https://simulated-provider.example.com/v1",
        modelName: "synthetic-coffee-model",
        secret: encrypt(randomUUID(), "ai:" + f.orgId),
      }),
    );
    const request = randomUUID();
    const queued = await f.queue("content", request);
    assert.equal(await worker.tick("heavy"), true);
    assert.equal(await worker.tick("heavy"), false);
    assert.equal((await f.queue("content", request)).id, queued.id);
    assert.equal(requests, 1);
    await f.tenant(async () => {
      const run = await agents.ownRun(queued.id);
      assert.equal(run.status, "succeeded");
      assert.equal(run.steps[0].tokens, 27);
      assert.equal(
        run.inputSnapshot.facts.find((row) => row.id === f.replace(founded.id))
          ?.status,
        "candidate",
      );
      const task = await models.Task.findOne({
        "payload.runId": queued.id,
      }).orFail();
      assert.equal(task.status, "done");
      const page = await models.SitePage.findOne({
        siteId: f.id,
        nodeKey: "home",
      }).orFail();
      assert.equal(page.revision, 1);
      assert.equal(page.reviewStatus, "draft");
      const view = await sites.pageView(page);
      assert.equal(
        view.blocks.find((b) => b.key === "s38-canvas-product-grid")?.table
          ?.rows?.[0]?.[2],
        "220–240 V, single phase",
      );
      assert.ok(view.issues.every((i) => i.code === "DEMO_FACTS_UNCONFIRMED"));
      const usages = await models.UsageRecord.find({
        operationId: { $regex: `^site:${queued.id}:` },
      });
      assert.equal(usages.length, 1);
      assert.deepEqual([usages[0].state, usages[0].actual], ["settled", 27]);
    });
  } finally {
    mock.restoreAll();
  }
});

test("design uses two durable coffee homes and two legacy detail units; selection saves once", async () => {
  const f = await fixtureSite(false);
  const run = await f.queue("design");
  const home = f.dto;
  const variant = structuredClone(home);
  variant.sections.productMatrix.variant = "spec-rows";
  const { assembleCoffeeHome } = await import(
    "../src/services/coffee-home.service"
  );
  const current = await f.tenant(() => agents.ownRun(run.id));
  const expected = {
    primary: assembleCoffeeHome(home, current.inputSnapshot, {
      direction: "primary",
    }),
    alternate: assembleCoffeeHome(variant, current.inputSnapshot, {
      direction: "alternate",
    }),
  };
  const calls: string[] = [];
  await handoff(f, run.id, async (task) => {
    const outcome = await agents.processSiteAgent(
      task,
      async (system, input, operation, save) => {
        const params = input as {
          recipe?: string;
          proposalKey?: "primary" | "alternate";
          designPageKind?: "home" | "detail";
          otherProductLayout?: string;
        };
        const index = calls.length;
        calls.push(operation);
        if (index % 2 === 0) {
          assert.equal(params.recipe, "coffee-home-v1");
          if (index === 2)
            assert.equal(params.otherProductLayout, "catalog-cards");
          return fakeText(index === 0 ? home : variant)(
            system,
            input,
            operation,
            save,
          );
        }
        assert.equal(params.recipe, undefined);
        assert.equal(params.designPageKind, "detail");
        const composition =
          expected[params.proposalKey!].presentation!.composition;
        return fakeText({
          label: "Equipment detail",
          rationale:
            "Preserve the direction for buyers comparing installation needs.",
          page: detailPage(composition),
        })(system, input, operation, save);
      },
    );
    assert.deepEqual(
      outcome,
      { status: "done" },
      JSON.stringify(
        (await agents.ownRun(run.id)).steps.map((s) => [
          s.key,
          s.status,
          s.validationFeedback,
        ]),
      ),
    );
    await worker.finishTask(task, "done");
  });
  await f.tenant(async () => {
    assert.equal(new Set(calls).size, 4);
    const resolved = await agents.ownRun(run.id);
    assert.deepEqual(
      resolved.steps.map((s) => s.key),
      ["primary-home", "primary-detail", "alternate-home", "alternate-detail"],
    );
    assert.equal(await models.SitePage.countDocuments({ siteId: f.id }), 0);
    const { selectDesign } = await import(
      "../src/services/site-design.service"
    );
    const revision = (await sites.ownSite(f.id)).revision;
    const preference = { revision, runId: run.id, key: "primary" };
    await selectDesign(f.id, preference, f.actor);
    await selectDesign(f.id, preference, f.actor);
    const homeRow = await models.SitePage.findOne({
      siteId: f.id,
      nodeKey: "home",
    }).orFail();
    assert.equal(homeRow.revision, 1);
    assert.equal(
      (await sites.pageData(homeRow)).presentation?.headline,
      f.dto.sections.hero.headline,
    );
    assert.equal(await models.SitePage.countDocuments({ siteId: f.id }), 2);
  });
});

test("refine retries failed capture with same saved model output and capture receipt, writes once", async () => {
  const f = await fixtureSite(false);
  const seed = await f.queue("content");
  await handoff(f, seed.id, async (task) => {
    assert.equal(
      (await agents.processSiteAgent(task, fakeText(f.dto))).status,
      "done",
    );
    await worker.finishTask(task, "done");
  });
  const capture: ReviewCapturer = async (_snapshot, _page, artifactKey) => ({
    artifactKey,
    metrics: [375, 768, 1440].map((width) => ({
      width,
      overflow: false,
      brokenImages: 0,
    })),
  });
  const review = await f.queue("review");
  await handoff(f, review.id, async (task) => {
    const r = await agents.processSiteAgent(
      task,
      fakeText({
        summary: "Review the purchasing decision and useful contact brief.",
        findings: [],
      }),
      capture,
    );
    assert.deepEqual(r, { status: "done" });
    await worker.finishTask(task, "done");
  });
  const refine = await f.queue("refine");
  const improved = structuredClone(f.dto);
  improved.sections.hero.headline = "Plan the espresso station before ordering";
  let receipt = "";
  await handoff(f, refine.id, async (task) => {
    const firstPass = await agents.processSiteAgent(
      task,
      fakeText(improved),
      async (snapshot, pagePath, key) => {
        receipt = key;
        assert.equal(pagePath, "/");
        const pages = (snapshot as AgentInputSnapshot).pages;
        assert.equal(
          pages.find((p) => p.path === "/")?.presentation?.headline,
          improved.sections.hero.headline,
        );
        throw new Error("synthetic screenshot interruption");
      },
    );
    assert.deepEqual(firstPass, { status: "dead", error: "AGENT_FAILED" });
    await worker.finishTask(task, "dead", firstPass.error);
  });
  const previous = await f.tenant(() =>
    models.SitePage.findOne({ siteId: f.id, nodeKey: "home" }).orFail(),
  );
  assert.equal(previous.revision, 1);
  await f.tenant(() => agents.retryAgent(refine.id, f.actor));
  await handoff(f, refine.id, async (task) => {
    const final = await agents.processSiteAgent(
      task,
      async () => assert.fail("saved result must not invoke provider"),
      async (s, p, key) => {
        assert.equal(key, receipt);
        return capture(s, p, key);
      },
    );
    assert.deepEqual(final, { status: "done" });
    assert.deepEqual(
      await agents.processSiteAgent(
        task,
        async () => assert.fail("completed run must not invoke provider"),
        capture,
      ),
      { status: "done" },
    );
    await worker.finishTask(task, "done");
  });
  await f.tenant(async () => {
    const done = await agents.ownRun(refine.id);
    const saved = await models.SitePage.findById(previous._id).orFail();
    assert.equal(saved.revision, previous.revision + 1);
    assert.equal(saved.reviewStatus, "draft");
    assert.equal(
      (await sites.pageData(saved)).presentation?.headline,
      improved.sections.hero.headline,
    );
    assert.equal(
      (done.steps[0].output as { requiresNewReview?: boolean })
        .requiresNewReview,
      true,
    );
    const metered = await models.UsageRecord.find({
      operationId: { $regex: `^site:${refine.id}:` },
    });
    assert.equal(metered.length, 1);
    assert.equal(metered[0].actual, 19);
  });
});

test("Worker rejects foreign and cross-SKU refs, then rejects a changed frozen candidate before sending", async () => {
  const f = await fixtureSite();
  const invalid = structuredClone(f.dto);
  invalid.sections.productMatrix.cards[0].specs[0].fact = {
    ...ref(power),
    factId: f.replace(power.id),
  };
  const first = await f.queue("content");
  await handoff(f, first.id, async (task) => {
    assert.deepEqual(await agents.processSiteAgent(task, fakeText(invalid)), {
      status: "pending",
      error: "AI_OUTPUT_INVALID",
    });
    const out = await agents.ownRun(first.id);
    assert.equal(
      out.steps[0].validationFeedback?.[0].qualityCode,
      "CONTENT_COFFEE_FACT_SUBJECT",
    );
    // Reuse the real lease and force only the next fixture response. Never wait
    // on scheduler backoff or call an external provider in an invalid-output case.
    invalid.sections.productMatrix.cards[0].specs[0].fact = {
      ...ref(voltage),
      factId: f.outsiderFactId,
    };
    assert.deepEqual(await agents.processSiteAgent(task, fakeText(invalid)), {
      status: "pending",
      error: "AI_OUTPUT_INVALID",
    });
    const denied = await agents.ownRun(first.id);
    assert.equal(
      denied.steps[0].validationFeedback?.[0].qualityCode,
      "CONTENT_COFFEE_FACT_NOT_AVAILABLE",
    );
    // Local library changes after queue cannot be silently accepted at apply.
    await models.Asset.updateOne(
      { _id: f.replace(heroImage) },
      { $set: { sha256: "e".repeat(64) } },
    );
    assert.deepEqual(await agents.processSiteAgent(task, fakeText(f.dto)), {
      status: "dead",
      error: "SOURCE_CHANGED",
    });
    await worker.finishTask(task, "dead", "SOURCE_CHANGED");
    assert.equal(await models.SitePage.countDocuments({ siteId: f.id }), 0);
  });
  const next = await f.queue("content");
  await handoff(f, next.id, async (task) => {
    await models.FactSheet.updateOne(
      { _id: f.replace(founded.id) },
      { $inc: { revision: 1 } },
    );
    assert.deepEqual(
      await agents.processSiteAgent(task, async () =>
        assert.fail("changed candidate must block before sending"),
      ),
      { status: "dead", error: "SOURCE_CHANGED" },
    );
    await worker.finishTask(task, "dead", "SOURCE_CHANGED");
    assert.equal(await models.SitePage.countDocuments({ siteId: f.id }), 0);
  });
});
