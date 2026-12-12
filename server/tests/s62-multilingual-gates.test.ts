import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validatePage,
  type ValidationFact,
} from "../src/services/page-validation.service";
import { completeFactRefs } from "../src/services/agents/ref-completion";
import { intactSentences } from "../src/services/copy-integrity";
import {
  translateCopy,
  translationPrompt,
} from "../src/services/agents/translation";
import type { AgentRunDoc, AgentStepUnit } from "../src/services/agents/types";
import type { PageInput } from "../src/validators/sites.validator";

const productId = "a".repeat(24);
const fact: ValidationFact = {
  id: "b".repeat(24),
  subjectType: "product",
  subjectId: productId,
  status: "confirmed",
  type: "product.leadTime",
  value: "14",
  unit: "days",
  revision: 3,
};
const page = (body: string, answer?: string): PageInput => ({
  title: "Products",
  metaDescription: "",
  refs: [],
  blocks: [
    {
      key: "intro",
      type: answer ? "faq" : "text",
      heading: "",
      body,
      table: null,
      faq: answer ? [{ question: "Q?", answer, detail: "" }] : [],
      assetId: null,
      alt: "",
      refs: [],
    },
  ],
});

for (const [language, audit, gap, valid, indirect, word] of [
  [
    "de",
    "Laut unseren Unterlagen",
    "bis zu Tage",
    "Lieferzeit: 14 Tage",
    "Es kommt darauf an",
    "Lieferung",
  ],
  [
    "fr",
    "selon nos dossiers",
    "au moins jours",
    "Délai de livraison de 14 jours",
    "Cela dépend",
    "livraison",
  ],
  [
    "es",
    "según nuestros registros",
    "hasta días",
    "Plazo de entrega: 14 días",
    "Depende",
    "entrega",
  ],
  [
    "pt",
    "segundo nossos registros",
    "até dias",
    "Prazo de entrega de 14 dias",
    "Depende",
    "entrega",
  ],
  [
    "ja",
    "確認済みの事実",
    "最大日",
    "納期は14日間です",
    "場合によります",
    "発送",
  ],
  [
    "ko",
    "확인된 사실",
    "최대 일",
    "납기는 14일입니다",
    "상황에 따라 다릅니다",
    "배송",
  ],
  [
    "ar",
    "وفقًا لسجلاتنا",
    "حتى أيام",
    "مدة التسليم ١٤ أيام",
    "يعتمد ذلك",
    "التسليم",
  ],
  ["zh", "根据我们的记录", "最多天", "交期为14天", "视情况而定", "发货"],
])
  test("S62 " + language + " audit, FAQ, fragments and scoped evidence", () => {
    const context = {
      language,
      productId,
      productIds: [productId],
      type: "home",
    };
    const codes = (p: PageInput) =>
      validatePage(p, [fact], context).map((i) => i.code);
    assert.ok(codes(page(audit)).includes("COPY_AUDIT_LANGUAGE"));
    assert.ok(codes(page(gap)).includes("COPY_BROKEN_FRAGMENT"));
    assert.ok(!codes(page(valid)).includes("COPY_BROKEN_FRAGMENT"));
    assert.equal(intactSentences("OK。" + gap + "。"), "OK。");
    const enough = (word + " ").repeat(24);
    for (const answer of [
      word,
      enough.repeat(6),
      indirect + " " + enough,
      "… ".repeat(50),
    ])
      assert.ok(codes(page("", answer)).includes("FAQ_DIRECT_ANSWER_REQUIRED"));
    assert.ok(!codes(page("", enough)).includes("FAQ_DIRECT_ANSWER_REQUIRED"));
    assert.ok(codes(page(valid)).includes("UNSOURCED_NUMBER"));
    const auto = completeFactRefs(
      page(valid),
      [
        { ...fact, id: "c".repeat(24), status: "candidate" },
        { ...fact, id: "d".repeat(24), subjectId: "e".repeat(24) },
        { ...fact, id: "f".repeat(24), type: "product.moq" },
        fact,
      ],
      context,
    );
    assert.deepEqual(auto.blocks[0].refs, [{ factId: fact.id, revision: 3 }]);
    assert.deepEqual(codes(auto), []);
    assert.deepEqual(
      completeFactRefs(page(valid.replace(/14|١٤/u, "114")), [fact], context)
        .blocks[0].refs,
      [],
    );
  });

test("S62 English keeps the direct-answer boundaries, buyer copy and language gate", () => {
  const check = (answer: string) =>
    validatePage(page("中文", answer), [], {
      type: "home",
      language: "en",
      productIds: [],
    }).map((i) => i.code);
  for (const n of [29, 30, 80, 81]) {
    const result = check("answer ".repeat(n));
    assert.ok(result.includes("CONTENT_NOT_ENGLISH"));
    assert.equal(
      result.includes("FAQ_DIRECT_ANSWER_REQUIRED"),
      n < 30 || n > 80,
    );
  }
  assert.ok(
    check("It depends " + "word ".repeat(36)).includes(
      "FAQ_DIRECT_ANSWER_REQUIRED",
    ),
  );
});

test("S62 translation accepts only aligned public copy and fails closed on moved or edited literals", () => {
  const draft = page("Model ALPHA-Q, ISO 9001:2015, VX-42, 1.25 kg, ٣٠٪");
  draft.blocks[0].table = { columns: ["Size"], rows: [["40 mm"]] };
  draft.blocks[0].items = [
    {
      title: "Details",
      body: "",
      href: "/docs",
      assetId: null,
      alt: "Photo",
      refs: [{ factId: fact.id!, revision: 3 }],
    },
  ];
  const run = {
    inputSnapshot: { site: { language: "de" }, products: [{ sku: "ALPHA-Q" }] },
  } as AgentRunDoc;
  const unit = { draft } as AgentStepUnit;
  const input = translationPrompt(run, unit).input;
  assert.doesNotMatch(
    JSON.stringify(input.segments),
    /ALPHA-Q|9001|VX-42|1.25 kg|٣٠|docs/,
  );
  const translations = input.segments.map((s) =>
    s
      .replace("Products", "Produkte")
      .replace("Model", "Modell")
      .replace("Size", "Größe"),
  );
  const next = translateCopy(run, unit, { translations });
  assert.equal(next.title, "Produkte");
  assert.equal(
    next.blocks[0].body,
    draft.blocks[0].body.replace("Model", "Modell"),
  );
  assert.deepEqual(next.blocks[0].items, draft.blocks[0].items);
  assert.deepEqual(next.blocks[0].table, {
    columns: ["Größe"],
    rows: [["40 mm"]],
  });
  for (const change of [
    "ISO 14001",
    "ALPHA-R",
    "VX-41",
    "1.75 kg",
    "-⟦0⟧",
    "⟦1⟧",
    "⟦0⟧⟦0⟧",
    "⟦0⟧ ٢",
  ]) {
    assert.throws(() =>
      translateCopy(run, unit, {
        translations: translations.map((s) => s.replace("⟦0⟧", change)),
      }),
    );
  }
  const timing = { draft: page("Delivery in 14 days") } as AgentStepUnit;
  assert.equal(
    translateCopy(run, timing, {
      translations: ["Produkte", "Lieferzeit ⟦0⟧ Tage"],
    }).blocks[0].body,
    "Lieferzeit 14 Tage",
  );
  assert.throws(() =>
    translateCopy(run, timing, {
      translations: ["Produkte", "Lieferzeit ⟦0⟧ Jahre"],
    }),
  );
  assert.throws(() =>
    translateCopy(run, unit, { translations, reviewStatus: "approved" }),
  );
  assert.throws(() =>
    translateCopy(run, unit, { translations: translations.slice(1) }),
  );
});
