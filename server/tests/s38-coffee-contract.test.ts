import assert from "node:assert/strict";
import { test } from "node:test";
import Ajv2020 from "ajv/dist/2020";
import { ZodError } from "zod";
import {
  coffeeHomeSchema,
  coffeeHomeOutputSchema,
  type CoffeeHomeOutput,
} from "../src/services/coffee-home-schema";
import {
  assembleCoffeeHome,
  coffeeBlocks,
  usesCoffeeHome,
} from "../src/services/coffee-home.service";
import { coffeeSpecValue } from "../src/services/coffee-home-facts";
import {
  toStrictOpenAiJsonSchema,
  validationFeedback,
} from "../src/services/agents/validation";
import {
  fixtureOutput,
  fixtureSnapshot,
  ref,
  voltage,
  power,
  alpha,
  betaImage,
  foreign,
  documentId,
  certificate,
  oem,
  founded,
  orgFact,
} from "./s38-coffee-fixture";

function fails(input: unknown, code: string, snapshot = fixtureSnapshot()) {
  assert.throws(
    () => assembleCoffeeHome(input, snapshot),
    (e: unknown) =>
      e instanceof ZodError &&
      validationFeedback(e).some((i) => i.qualityCode === "CONTENT_" + code),
  );
}

test("coffee-home-v1 shape is closed in Zod, Draft 2020-12 and provider strict subset", () => {
  const draft = new Ajv2020().compile(coffeeHomeOutputSchema);
  const strict = new Ajv2020().compile(
    toStrictOpenAiJsonSchema(coffeeHomeOutputSchema),
  );
  const valid = fixtureOutput();
  for (const check of [draft, strict])
    assert.equal(check(valid), true, JSON.stringify(check.errors));
  assert.equal(coffeeHomeSchema.safeParse(valid).success, true);
  const extraFields = {
    ...valid,
    sections: {
      ...valid.sections,
      hero: { ...valid.sections.hero, css: "display: none" },
    },
  };
  const { faqRfq: _missing, ...missing } = valid.sections;
  for (const value of [
    extraFields,
    { ...valid, sections: missing },
    { ...valid, demoOnly: true },
    { ...valid, page: valid },
  ]) {
    for (const check of [draft, strict]) assert.equal(check(value), false);
    assert.equal(coffeeHomeSchema.safeParse(value).success, false);
  }
  const duplicate = fixtureOutput();
  duplicate.sections.hero.refs = [ref(founded), ref(founded)];
  assert.equal(draft(duplicate), false);
  assert.equal(
    strict(duplicate),
    true,
    "compatible subset drops uniqueItems; actual semantic validation still rejects it",
  );
  fails(duplicate, "COFFEE_DUPLICATE");
});

test("assembly saves one PageInput with exact scoped product rows and ordered blocks", () => {
  const dto = fixtureOutput();
  dto.sections.trustBar.items.push({
    kind: "certification",
    fact: ref(certificate),
    documentAssetId: documentId,
  });
  const page = assembleCoffeeHome(dto, fixtureSnapshot());
  assert.deepEqual(page, assembleCoffeeHome(dto, fixtureSnapshot()));
  assert.deepEqual(
    page.blocks.map((b) => b.key),
    [
      coffeeBlocks.hero,
      coffeeBlocks.metrics,
      coffeeBlocks.certifications,
      coffeeBlocks.products,
      coffeeBlocks.applications,
      coffeeBlocks.qc,
      coffeeBlocks.process,
      coffeeBlocks.faq,
    ],
  );
  assert.equal(page.presentation?.headline, dto.sections.hero.headline);
  assert.equal(page.presentation?.primaryActionTarget, "inquiry");
  assert.equal(
    page.presentation?.inquiryHeading,
    dto.sections.faqRfq.inquiry.heading,
  );
  assert.equal(page.blocks[0].design?.focus, "right");
  const grid = page.blocks.find((b) => b.key === coffeeBlocks.products)!;
  assert.deepEqual(
    grid.items?.map(({ title, href, body, refs }) => ({
      title,
      href,
      body,
      refs,
    })),
    [
      {
        title: "VC-2X",
        href: "/alpha",
        body: dto.sections.productMatrix.cards[0].pitch,
        refs: [ref(voltage)],
      },
      {
        title: "VC-3X",
        href: "/beta",
        body: dto.sections.productMatrix.cards[1].pitch,
        refs: [ref(power)],
      },
    ],
  );
  assert.deepEqual(grid.table, {
    columns: ["Model", "Specification", "Value"],
    rows: [
      ["VC-2X", "Voltage", "220–240 V, single phase"],
      ["VC-3X", "Power", "6.2 kW"],
    ],
  });
  assert.equal(
    page.blocks.find((b) => b.key === coffeeBlocks.certifications)?.items?.[0]
      .assetId,
    null,
    "never export the evidence PDF as an image or user-selected URL",
  );
  assert.deepEqual(
    page.blocks
      .find((b) => b.key === coffeeBlocks.process)
      ?.items?.map((i) => i.title),
    [
      "Describe your operation",
      "Check the installation",
      "Agree what to inspect",
      "Check the receiving site",
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(page),
    /schemaVersion|factoryQc|themeId|documentAssetId/,
  );
});

test("missing proof and photos degrade to useful guidance without placeholder evidence", () => {
  const s = fixtureSnapshot();
  s.facts = [];
  s.coffeeAssets = [];
  const empty = fixtureOutput(false);
  const page = assembleCoffeeHome(empty, s);
  assert.equal(page.presentation?.heroLayout, "stacked");
  assert.deepEqual(
    page.blocks.map((b) => b.key),
    [
      coffeeBlocks.products,
      coffeeBlocks.applications,
      coffeeBlocks.guide,
      coffeeBlocks.process,
      coffeeBlocks.faq,
    ],
  );
  assert.ok(
    (page.blocks.find((b) => b.key === coffeeBlocks.guide)?.body.length ?? 0) >
      250,
  );
  assert.ok(page.blocks.every((b) => !b.refs.length && !b.assetId));
  empty.sections.oemProcess.steps.forEach(
    (step, i) =>
      (step.body = [
        "Share your intended use.",
        "Check electrical fit.",
        "Agree visual checks.",
        "Check delivery access.",
      ][i]),
  );
  empty.sections.applications.items.forEach(
    (scene, i) =>
      (scene.buyerGuidance = [
        "Check the planned counter access first.",
        "Compare cleaning and unloading access.",
      ][i]),
  );
  assert.throws(
    () => assembleCoffeeHome(empty, s),
    (e: unknown) =>
      e instanceof ZodError &&
      validationFeedback(e).some(
        (i) => i.qualityCode === "CONTENT_DEPTH_REQUIRED",
      ),
  );
});

test("wrong revision, scope, typed unit, forged certificate, plain text and mode are rejected", () => {
  const cases: { mutate: (dto: CoffeeHomeOutput) => void; code: string }[] = [
    {
      mutate: (d) => {
        d.sections.productMatrix.cards[0].specs[0].fact = ref(power);
      },
      code: "FACT_SUBJECT",
    },
    {
      mutate: (d) => {
        d.sections.productMatrix.cards[0].specs[0].fact.revision++;
      },
      code: "FACT_NOT_AVAILABLE",
    },
    {
      mutate: (d) => {
        d.sections.productMatrix.cards[0].specs[0].key = "power";
      },
      code: "SPEC_KIND_OR_UNIT",
    },
    {
      mutate: (d) => {
        d.sections.productMatrix.cards[0].image!.assetId = betaImage;
      },
      code: "ASSET_SUBJECT",
    },
    {
      mutate: (d) => {
        d.sections.hero.image!.assetId = foreign;
      },
      code: "ASSET_NOT_AVAILABLE",
    },
    {
      mutate: (d) => {
        d.sections.productMatrix.cards[0].productId = foreign;
      },
      code: "PRODUCT_NOT_PLANNED",
    },
    {
      mutate: (d) => {
        d.sections.applications.items[0].refs = [ref(power)];
        d.sections.applications.items[0].productIds = [alpha];
      },
      code: "FACT_SUBJECT",
    },
    {
      mutate: (d) => {
        d.sections.hero.summary =
          "Browse compact espresso equipment in detail at https://example.com and then send a trade purchasing request.";
      },
      code: "PLAIN_ENGLISH_TEXT",
    },
    {
      mutate: (d) => {
        d.sections.hero.headline = "CE approved coffee equipment";
        d.sections.hero.refs = [ref(certificate)];
      },
      code: "CERTIFICATION_SLOT",
    },
    {
      mutate: (d) => {
        d.sections.hero.summary = "Short summary does not qualify.";
      },
      code: "WORD_COUNT",
    },
    {
      mutate: (d) => {
        d.sections.trustBar.items[0] = {
          kind: "certification",
          fact: ref(certificate),
          documentAssetId: betaImage,
        };
      },
      code: "CERTIFICATE_SOURCE",
    },
    {
      mutate: (d) => {
        d.sections.trustBar.items[0] = { kind: "warranty", fact: ref(founded) };
      },
      code: "PROOF_KIND",
    },
    {
      mutate: (d) => {
        d.sections.factoryQc.items[0].body +=
          " We also inspect every electrical circuit.";
      },
      code: "QC_QUOTE_REQUIRED",
    },
    {
      mutate: (d) => {
        d.sections.oemProcess.mode = "oem-odm";
      },
      code: "OEM_SOURCE_REQUIRED",
    },
    {
      mutate: (d) => {
        d.sections.oemProcess.refs = [ref(oem)];
      },
      code: "SOURCING_ONLY",
    },
    {
      mutate: (d) => {
        d.sections.oemProcess.steps[0].body =
          "We deliver worldwide against your preferred schedule and check every shipment before delivery.";
      },
      code: "PROCESS_STEP_SCOPE",
    },
    {
      mutate: (d) => {
        d.sections.faqRfq.questions[0].refs = [ref(power)];
        d.sections.faqRfq.questions[1].answer =
          "We supply 6 models wherever you operate. Describe your proposed site, list the equipment you have in mind and ask about purchasing a matching package before you approve the installation details.";
      },
      code: "UNSOURCED_NUMBER",
    },
    {
      mutate: (d) => {
        d.sections.faqRfq.questions[1].refs = [ref(voltage)];
      },
      code: "FAQ_FACT_TOPIC",
    },
    {
      mutate: (d) => {
        d.sections.faqRfq.questions[1].topic =
          d.sections.faqRfq.questions[0].topic;
      },
      code: "DUPLICATE",
    },
    {
      mutate: (d) => {
        d.themeId = "editorial-brand";
      },
      code: "THEME_MISMATCH",
    },
  ];
  for (const { mutate, code } of cases) {
    const candidate = fixtureOutput();
    mutate(candidate);
    fails(candidate, "COFFEE_" + code);
  }
  const candidate = fixtureOutput();
  const snapshot = fixtureSnapshot();
  snapshot.facts[2] = {
    ...founded,
    status: "candidate",
    source: { kind: "manual" },
  };
  fails(candidate, "COFFEE_FACT_NOT_AVAILABLE", snapshot);
  snapshot.site.demoMode = true;
  assert.equal(
    assembleCoffeeHome(candidate, snapshot).blocks.find(
      (b) => b.key === coffeeBlocks.metrics,
    )?.items?.[0].body,
    "2012",
  );
  candidate.sections.trustBar.items[0] = {
    kind: "certification",
    fact: ref(certificate),
    documentAssetId: documentId,
  };
  snapshot.site.demoOnly = true;
  fails(candidate, "COFFEE_CERTIFICATE_SOURCE", snapshot);
});

test("recipe opt-in is English root only and spec value normalization does not change quantities", () => {
  const s = fixtureSnapshot();
  assert.equal(usesCoffeeHome(s.site, s.site.plan!.nodes[0]), true);
  assert.equal(
    usesCoffeeHome(
      { ...s.site, storefrontRecipe: null },
      s.site.plan!.nodes[0],
    ),
    false,
  );
  assert.equal(
    usesCoffeeHome({ ...s.site, language: "de" }, s.site.plan!.nodes[0]),
    false,
  );
  assert.equal(usesCoffeeHome(s.site, s.site.plan!.nodes[1]), false);
  assert.equal(coffeeSpecValue("voltage", voltage), voltage.value);
  assert.equal(coffeeSpecValue("power", power), "6.2 kW");
  assert.equal(coffeeSpecValue("power", { ...power, value: "6200 W" }), null);
  assert.equal(
    coffeeSpecValue(
      "burr-diameter",
      orgFact("09", "product.specifications", "83 mm"),
    ),
    null,
  );
  assert.equal(
    coffeeSpecValue(
      "burr-diameter",
      orgFact("09", "product.specifications", "Burr diameter: 83 mm"),
    ),
    "Burr diameter: 83 mm",
  );
  assert.equal(
    coffeeSpecValue("power", { ...power, value: "6.2 kW and 240 V" }),
    null,
  );
});
