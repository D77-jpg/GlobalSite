// S48 real-model pilot fixes: reasoning-model SSE wire budget, research/review
// streaming + token cap headroom, and deterministic fact-revision reconciliation
// inside completeFactRefs without weakening validatePage gates.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageInput } from "../src/validators/sites.validator";
import {
  readSseChatStream,
  resolveTaskExecutionProfile,
} from "../src/services/site-agent-provider.service";
import { completeFactRefs } from "../src/services/agents/ref-completion";
import {
  normalizeRequiredProductSections,
  repairUnsourcedClaims,
} from "../src/services/agents/claim-repair";
import { unitPrompt } from "../src/services/agents/prompts";
import { rewritePreviewAssetUrls } from "../src/services/publishing.service";
import { quoteBar } from "../src/services/b2b-template.service";
import { renderStaticPage } from "../src/services/static-template.service";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";
import {
  identifierCompoundKeys,
  validatePage,
  validationIdentifiers,
} from "../src/services/page-validation.service";

const P1 = "a".repeat(24);
const P2 = "b".repeat(24);
const ID = (n: number) => String(n).padStart(24, "e");

test("S48: research uses long-task SSE profile and reasoning-safe maxTokens", () => {
  const researchWithBuyer = resolveTaskExecutionProfile("research", true);
  assert.equal(researchWithBuyer.longTask, true);
  assert.equal(researchWithBuyer.fullPageTask, false);
  assert.equal(researchWithBuyer.maxTokens, 32768);

  const researchBasic = resolveTaskExecutionProfile("research", false);
  assert.equal(researchBasic.longTask, true);
  assert.equal(researchBasic.maxTokens, 12288);

  const review = resolveTaskExecutionProfile("review", false);
  assert.equal(review.longTask, true);
  assert.equal(review.maxTokens, 24576);

  const design = resolveTaskExecutionProfile("design", false);
  assert.equal(design.fullPageTask, true);
  assert.equal(design.longTask, true);
  assert.equal(design.maxTokens, 32768);

  const leaf = resolveTaskExecutionProfile("canvas-suggestion", false);
  assert.equal(leaf.longTask, false);
  assert.equal(leaf.maxTokens, 4096);
});

test("S48: readSseChatStream allows >2 MiB reasoning wire envelopes while keeping 512 KiB content cap", async () => {
  // Simulate ~3 MiB of SSE reasoning/thinking envelopes (no content delta)
  // followed by a valid small JSON payload.
  const reasoningChunk =
    'data: {"choices":[{"delta":{"reasoning_content":"' +
    "x".repeat(280) +
    '"}}]}\n\n';
  const count = Math.ceil((3 * 1024 * 1024) / Buffer.byteLength(reasoningChunk));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const buf = Buffer.from(reasoningChunk, "utf8");
      for (let i = 0; i < count; i++) controller.enqueue(buf);
      controller.enqueue(
        Buffer.from(
          'data: {"choices":[{"delta":{"content":"{\\"ok\\":true}"},"finish_reason":"stop"}]}\n\n',
          "utf8",
        ),
      );
      controller.enqueue(
        Buffer.from('data: {"choices":[],"usage":{"total_tokens":14200}}\n\n', "utf8"),
      );
      controller.enqueue(Buffer.from("data: [DONE]\n\n", "utf8"));
      controller.close();
    },
  });
  const parsed = await readSseChatStream(stream);
  assert.equal(parsed.choices[0].message.content, '{"ok":true}');
  assert.equal(parsed.choices[0].finish_reason, "stop");
  assert.equal(parsed.usage?.total_tokens, 14200);

  // Assembled content exceeding 512 KiB must still be rejected.
  const bigContentChunk =
    'data: {"choices":[{"delta":{"content":"' + "a".repeat(600 * 1024) + '"}}]}\n\n';
  const tooLargeContent = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Buffer.from(bigContentChunk, "utf8"));
      controller.close();
    },
  });
  await assert.rejects(
    () => readSseChatStream(tooLargeContent),
    (err: { reason?: string }) => err?.reason === "body_too_large",
  );
});

test("S48: completeFactRefs reconciles stale revisions and strips hallucinated/foreign refs without weakening unsourced-claim checks", () => {
  const f1 = {
    _id: ID(1),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "organization" as const,
    subjectId: null,
    type: "company.name",
    value: "Keller Flow Systems",
  };
  const f2 = {
    _id: ID(2),
    status: "confirmed" as const,
    revision: 3,
    subjectType: "product" as const,
    subjectId: P1,
    type: "product.leadTime",
    value: "25 days",
  };
  const foreignFact = {
    _id: ID(3),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "product" as const,
    subjectId: P2,
    type: "product.moq",
    value: "50 units",
  };
  const candidateFact = {
    _id: ID(4),
    status: "candidate" as const,
    revision: 1,
    subjectType: "organization" as const,
    subjectId: null,
    type: "company.certification",
    value: "ISO 9001",
  };

  const draft: PageInput = {
    title: "Keller Flow Systems Valve",
    metaDescription: "Industrial valves with 25 days lead time.",
    refs: [
      { factId: ID(1), revision: 1 }, // stale revision emitted by LLM
      { factId: ID(1), revision: 1 }, // duplicate
      { factId: "f".repeat(24), revision: 1 }, // hallucinated id
    ],
    blocks: [
      {
        key: "delivery",
        type: "text",
        heading: "Lead Time",
        body: "Standard production lead time is 25 days.",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [
          { factId: ID(2), revision: 1 }, // stale revision (actual is 3)
          { factId: ID(3), revision: 2 }, // wrong product (P2 on P1 page)
          { factId: ID(4), revision: 1 }, // unconfirmed candidate
        ],
      },
    ],
  };

  const ctx = {
    type: "product",
    productId: P1,
    productIds: [P1, P2],
    language: "en",
    requiredProductSections: [] as string[],
  };

  const completed = completeFactRefs(draft, [f1, f2, foreignFact, candidateFact], ctx);
  assert.deepEqual(completed.refs, [
    { factId: ID(1), revision: 2 },
    { factId: ID(2), revision: 3 },
  ]);
  assert.deepEqual(completed.blocks[0].refs, [{ factId: ID(2), revision: 3 }]);

  // Completed draft must pass validatePage cleanly.
  const issues = validatePage(completed, [f1, f2, foreignFact, candidateFact], ctx);
  assert.deepEqual(issues, []);

  // Unsourced numbers & unconfirmed certifications must STILL be rejected by
  // validatePage even after completeFactRefs runs.
  const unsourcedDraft: PageInput = {
    ...draft,
    blocks: [
      {
        ...draft.blocks[0],
        body: "Standard production lead time is 25 days with 99 years warranty and ISO 9001.",
      },
    ],
  };
  const unsourcedCompleted = completeFactRefs(
    unsourcedDraft,
    [f1, f2, foreignFact, candidateFact],
    ctx,
  );
  const unsourcedIssues = validatePage(
    unsourcedCompleted,
    [f1, f2, foreignFact, candidateFact],
    ctx,
  );
  assert.ok(
    unsourcedIssues.some((i) => i.code === "UNSOURCED_NUMBER"),
    "validatePage must still reject unsourced numbers",
  );
  assert.ok(
    unsourcedIssues.some((i) => i.code === "UNSOURCED_CERTIFICATION"),
    "validatePage must still reject unconfirmed candidate certifications",
  );
});

test("S48: hyphenated structural product modifiers like Three-Piece pass identifier check while unsourced quantities stay blocked", () => {
  const ids = validationIdentifiers(
    "Keller Flow Systems",
    [{ name: "KV-3000 Three-Piece Full-Port Ball Valve" }],
    [{ title: "Three-Piece Ball Valves" }, { title: "25-Day Express" }],
  );
  const compounds = identifierCompoundKeys(ids);
  assert.ok(compounds.has("three-piece"));
  // Measurement/duration tails must NEVER be exempted as benign identifiers.
  assert.equal(compounds.has("25-day"), false);

  const pageOk: PageInput = {
    title: "KV-3000 Three-Piece Full-Port Ball Valve",
    metaDescription: "Industrial three-piece ball valve for process lines.",
    refs: [],
    blocks: [
      {
        key: "overview",
        type: "text",
        heading: "Three-Piece Construction",
        body: "The KV-3000 Three-Piece Full-Port Ball Valve supports inline maintenance.",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [],
      },
    ],
  };
  const ctx = {
    type: "product",
    productId: P1,
    productIds: [P1],
    language: "en",
    requiredProductSections: [] as string[],
    identifiers: ids,
  };
  assert.deepEqual(validatePage(pageOk, [], ctx), []);

  // Unhyphenated quantity ("three pieces") and unknown compound ("Two-Way") stay blocked.
  const pageBad: PageInput = {
    ...pageOk,
    blocks: [
      {
        ...pageOk.blocks[0],
        body: "Minimum order is three pieces for Two-Way assemblies.",
      },
    ],
  };
  const badIssues = validatePage(pageBad, [], ctx);
  assert.ok(
    badIssues.some((i) => i.code === "UNSOURCED_NUMBER" && i.token.toLowerCase() === "three"),
    "unhyphenated 'three pieces' must stay rejected",
  );
  assert.ok(
    badIssues.some((i) => i.code === "UNSOURCED_NUMBER" && i.token.toLowerCase() === "two"),
    "unknown compound 'Two-Way' must stay rejected",
  );
});

test("S48: normalizeRequiredProductSections populates table on existing specs block with table: null", () => {
  const pressure = {
    _id: ID(10),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "product" as const,
    subjectId: P1,
    type: "product.spec.pressureRating",
    value: "PN63 / Class 600",
  };
  const draft: PageInput = {
    title: "KV-3000 Valve",
    metaDescription: "",
    refs: [],
    blocks: [
      {
        key: "specs",
        type: "specs",
        heading: "Specifications",
        body: "Technical parameters",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [],
      },
    ],
  };
  const ctx = {
    type: "product",
    productId: P1,
    productIds: [P1],
    language: "en",
    requiredProductSections: ["specs"],
    identifiers: ["KV-3000 Valve"],
  };
  const out = normalizeRequiredProductSections(draft, [pressure], ctx);
  const specsBlock = out.blocks.find((b) => b.key === "specs");
  assert.ok(specsBlock?.table, "specs block must receive synthesized table");
  assert.deepEqual(specsBlock.table.rows, [["Pressure Rating", "PN63 / Class 600"]]);
  assert.deepEqual(validatePage(out, [pressure], ctx), []);
});

test("S48: pilot review prompt sets pilotSample=true and scopes severity=error to hard blockers", () => {
  const unit = {
    key: "home",
    node: { key: "home", type: "home", path: "/", title: "Home" },
    draft: { title: "Home", metaDescription: "", refs: [], blocks: [] },
    capture: { metrics: [] },
    visualInput: false,
  } as unknown as AgentStepUnit;
  const baseRun = {
    step: "review",
    steps: [unit, { ...unit, key: "p1" }],
    inputSnapshot: {
      site: {
        name: "Keller Flow Systems",
        language: "en",
        productIds: [P1],
        plan: {
          nodes: [
            { key: "home", type: "home", path: "/", title: "Home" },
            { key: "p1", type: "product", path: "/p1", title: "P1", productId: P1 },
            { key: "contact", type: "contact", path: "/contact", title: "Contact" },
          ],
        },
      },
      products: [{ _id: P1, name: "KV-3000", assetIds: [] }],
      facts: [],
    },
  } as unknown as AgentRunDoc;

  const pilotOut = unitPrompt(baseRun, unit);
  const pilotInput = pilotOut.input as { pilotSample?: boolean };
  assert.equal(pilotInput.pilotSample, true);
  assert.match(pilotOut.system, /pilotSample=true/);
  assert.match(pilotOut.system, /Reserve severity="error"/);

  const fullRun = {
    ...baseRun,
    steps: [unit, { ...unit, key: "p1" }, { ...unit, key: "contact" }],
  } as unknown as AgentRunDoc;
  const fullInput = unitPrompt(fullRun, unit).input as { pilotSample?: boolean };
  assert.equal(fullInput.pilotSample, false);
});

test("S48: completeFactRefs cites multi-part technical specs quoted verbatim (PN63 / Class 600)", () => {
  const pressure = {
    _id: ID(21),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "product" as const,
    subjectId: P1,
    type: "product.pressure_rating",
    value: "PN63 / Class 600, DN15–DN100",
  };
  const draft: PageInput = {
    title: "KV-3000 Ball Valve",
    metaDescription: "Industrial ball valve rated PN63 / Class 600 for process pipelines.",
    refs: [],
    blocks: [],
  };
  const ctx = {
    type: "product",
    productId: P1,
    productIds: [P1],
    language: "en",
    requiredProductSections: [] as string[],
    identifiers: ["KV-3000 Ball Valve"],
  };
  const completed = completeFactRefs(draft, [pressure], ctx);
  assert.deepEqual(completed.refs, [{ factId: ID(21), revision: 2 }]);
  assert.deepEqual(validatePage(completed, [pressure], ctx), []);
});

test("S48: repairUnsourcedClaims drops optional item block that becomes an empty shell after pruning", () => {
  const draft: PageInput = {
    title: "Keller Flow Systems",
    metaDescription: "",
    refs: [],
    blocks: [
      {
        key: "order-terms",
        type: "metrics",
        heading: "Order Terms",
        body: "",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [],
        items: [
          {
            title: "Unsupported Claim",
            body: "Ships in 99 days with zero MOQ.",
            assetId: null,
            alt: "",
            href: null,
            refs: [],
          },
        ],
      },
      {
        key: "overview",
        type: "text",
        heading: "Overview",
        body: "Precision stainless steel industrial valves.",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [],
      },
    ],
  };
  const ctx = {
    type: "home",
    productId: null,
    productIds: [P1],
    language: "en",
  };
  const repaired = repairUnsourcedClaims(draft, [], ctx);
  assert.equal(
    repaired.blocks.some((b) => b.key === "order-terms"),
    false,
    "empty pruned optional metrics block should be removed",
  );
  assert.equal(repaired.blocks.length, 1);
  assert.deepEqual(validatePage(repaired, [], ctx), []);
});

test("S48: Bug #10A-C allow standards inside confirmed product facts, multi-row specs tables, and word-overlap metrics items", () => {
  const material = {
    _id: ID(31),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "product" as const,
    subjectId: P1,
    type: "product.material",
    value: "ASTM A351 CF8M 316L stainless steel with RTFE seats and ISO 5211 direct pad",
  };
  const pressure = {
    _id: ID(32),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "product" as const,
    subjectId: P1,
    type: "product.pressure_rating",
    value: "PN63 / Class 600 (1000 WOG), DN15 to DN100",
  };
  const capacity = {
    _id: ID(33),
    status: "confirmed" as const,
    revision: 2,
    subjectType: "organization" as const,
    subjectId: null,
    type: "company.capacity",
    value: "38,000 CNC-machined valve assemblies per year across 14 five-axis machining centers",
  };

  const pageOk: PageInput = {
    title: "KV-3000 Ball Valve",
    metaDescription: "CF8M 316L valve rated PN63 / Class 600.",
    refs: [
      { factId: ID(31), revision: 2 },
      { factId: ID(32), revision: 2 },
    ],
    blocks: [
      {
        key: "specs",
        type: "specs",
        heading: "Specifications",
        body: "",
        table: {
          columns: ["Parameter", "Value"],
          rows: [
            ["Pressure Rating", "PN63 / Class 600 (1000 WOG)"],
            ["Nominal Size", "DN15 to DN100"],
          ],
        },
        faq: [],
        assetId: null,
        alt: "",
        refs: [{ factId: ID(32), revision: 2 }],
      },
      {
        key: "material",
        type: "text",
        heading: "Materials",
        body: "ASTM A351 CF8M 316L stainless steel body with RTFE seats and ISO 5211 mounting pad.",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [{ factId: ID(31), revision: 2 }],
      },
      {
        key: "scale",
        type: "metrics",
        heading: "Production Scale",
        body: "",
        table: null,
        faq: [],
        assetId: null,
        alt: "",
        refs: [],
        items: [
          {
            title: "38,000 assemblies/year",
            body: "CNC-machined valve assemblies per year across 14 five-axis machining centers.",
            assetId: null,
            alt: "",
            href: null,
            refs: [{ factId: ID(33), revision: 2 }],
          },
        ],
      },
    ],
  };

  const ctx = {
    type: "product",
    productId: P1,
    productIds: [P1],
    language: "en",
    requiredProductSections: ["specs", "material"],
    identifiers: ["KV-3000 Ball Valve", "five-axis"],
  };
  assert.deepEqual(validatePage(pageOk, [material, pressure, capacity], ctx), []);

  // Uncited standard (FDA) not in any cited fact MUST still fail UNSOURCED_CERTIFICATION.
  const badCert: PageInput = {
    ...pageOk,
    blocks: [
      ...pageOk.blocks.slice(0, 1),
      {
        ...pageOk.blocks[1],
        body: "ASTM A351 CF8M 316L stainless steel with RTFE seats and FDA approval.",
      },
    ],
  };
  const certIssues = validatePage(badCert, [material, pressure, capacity], ctx);
  assert.ok(certIssues.some((i) => i.code === "UNSOURCED_CERTIFICATION"));
});

test("S48: Bug #11 rewritePreviewAssetUrls rewrites srcset and imagesrcset responsive image URLs", () => {
  const html =
    '<link rel="preload" as="image" imagesrcset="/assets/a-480.webp 480w, /assets/b-768.webp 768w">' +
    '<img src="/assets/hero.webp" srcset="/assets/a-480.webp 480w, /assets/b-768.webp 768w, /assets/hero.webp 1536w">';
  const out = rewritePreviewAssetUrls(html, "v123");
  assert.match(out, /src="\/api\/v1\/site-versions\/v123\/preview\/assets\/hero\.webp"/);
  assert.match(
    out,
    /srcset="\/api\/v1\/site-versions\/v123\/preview\/assets\/a-480\.webp 480w, \/api\/v1\/site-versions\/v123\/preview\/assets\/b-768\.webp 768w, \/api\/v1\/site-versions\/v123\/preview\/assets\/hero\.webp 1536w"/,
  );
  assert.match(
    out,
    /imagesrcset="\/api\/v1\/site-versions\/v123\/preview\/assets\/a-480\.webp 480w, \/api\/v1\/site-versions\/v123\/preview\/assets\/b-768\.webp 768w"/,
  );
});

test("S48: product-page quoteBar starts hidden until visitor adds an inquiry item", () => {
  const html = quoteBar(
    {
      site: {
        name: "Keller Flow Systems",
        language: "en",
        templateId: "adaptive",
        buyerProfile: { targetAudience: "OEM skid builders" },
      },
      pages: [],
      products: [],
      facts: [],
      assets: {},
      settings: { canonicalBaseUrl: "https://preview.invalid" },
      createdAt: "2026-12-10T00:00:00Z",
    } as any,
    {
      id: ID(90),
      type: "product",
      productId: P1,
      path: "/sanitary-valves/kv-900",
      title: "KV-900 Sanitary Valve",
      blocks: [],
      refs: [],
    } as any,
  );
  assert.match(html, /^<aside class="quote-bar" hidden /);
  assert.match(html, new RegExp(`data-quote-add="${P1}"`));
});

test("S48: inner-page breadcrumbs use concise navigationLabel instead of verbose SEO title", () => {
  const faqPage = {
    id: ID(91),
    type: "faq",
    path: "/faq",
    title: "Valve Order Questions: MOQ, Lead Time and Documents | Keller Flow Systems",
    presentation: { navigationLabel: "Buyer questions" },
    blocks: [],
    refs: [],
  };
  const html = renderStaticPage(
    {
      site: {
        name: "Keller Flow Systems",
        language: "en",
        templateId: "adaptive",
        buyerProfile: { targetAudience: "OEM skid builders" },
      },
      pages: [
        { id: ID(90), type: "home", path: "/", title: "Home", blocks: [], refs: [] },
        faqPage,
      ],
      products: [],
      facts: [],
      assets: {},
      settings: { canonicalBaseUrl: "https://preview.invalid" },
      createdAt: "2026-12-10T00:00:00Z",
    } as any,
    faqPage as any,
  );
  assert.match(
    html,
    /<nav class="breadcrumbs"[^>]*><a href="\/">Home<\/a><span aria-hidden="true"> \/ <\/span><span>Buyer questions<\/span><\/nav>/,
  );
});
