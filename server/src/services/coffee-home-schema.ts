import { z } from "zod";
import { objectId } from "../validators/catalog.validator";

export const COFFEE_HOME_RECIPE = "coffee-home-v1";
export const coffeeThemes = [
  "precision-industrial",
  "editorial-brand",
  "wholesale-catalog",
  "flagship-editorial",
] as const;
export type CoffeeTheme = (typeof coffeeThemes)[number];

const heading = z.string().trim().min(3).max(80);
const fact = z.strictObject({
  factId: objectId,
  revision: z.number().int().min(1),
});
const unique = { uniqueItems: true };
const refs = z.array(fact).max(10).meta(unique);
const media = z
  .strictObject({
    assetId: objectId,
    alt: z.string().trim().min(3).max(160),
    focus: z.enum(["center", "left", "right", "top"]),
  })
  .nullable();

export const coffeeSpecKeys = [
  "groups",
  "voltage",
  "power",
  "boiler-capacity",
  "material",
  "burr-diameter",
  "moq",
  "lead-time",
] as const;
export const coffeeMetricKinds = [
  "founded",
  "export-markets",
  "sample-lead-time",
  "warranty",
] as const;
export const coffeeStages = [
  "assembly",
  "testing",
  "inspection",
  "packaging",
] as const;
export const coffeeProcessKeys = [
  "brief",
  "specification",
  "sample",
  "inspection",
  "delivery",
] as const;
export const coffeeFaqTopics = [
  "moq",
  "lead-time",
  "voltage",
  "compliance",
  "samples",
  "oem",
  "warranty",
  "shipping",
] as const;

/** The wire DTO only. Storage is assembled into an existing PageInput. */
export const coffeeHomeSchema = z.strictObject({
  schemaVersion: z.literal(COFFEE_HOME_RECIPE),
  pageType: z.literal("home"),
  language: z.literal("en"),
  themeId: z.enum(coffeeThemes),
  seo: z.strictObject({
    title: z.string().trim().min(5).max(100),
    metaDescription: z.string().trim().min(30).max(160),
    refs,
  }),
  sections: z.strictObject({
    hero: z.strictObject({
      variant: z.enum(["cinematic", "product-split"]),
      categoryLabel: z.string().trim().min(3).max(55),
      headline: z.string().trim().min(6).max(76),
      summary: z.string().trim().min(20).max(220),
      primaryAction: z.strictObject({
        label: z.string().trim().min(3).max(32),
        target: z.literal("rfq"),
      }),
      secondaryActionLabel: z.string().trim().min(3).max(32).nullable(),
      image: media,
      refs,
    }),
    trustBar: z.strictObject({
      items: z
        .array(
          z.union([
            z.strictObject({ kind: z.enum(coffeeMetricKinds), fact }),
            z.strictObject({
              kind: z.literal("certification"),
              fact,
              documentAssetId: objectId,
            }),
          ]),
        )
        .max(4)
        .meta(unique),
    }),
    productMatrix: z.strictObject({
      variant: z.enum(["catalog-cards", "spec-rows"]),
      heading,
      cards: z
        .array(
          z.strictObject({
            productId: objectId,
            pitch: z.string().trim().min(18).max(180),
            image: media,
            specs: z
              .array(z.strictObject({ key: z.enum(coffeeSpecKeys), fact }))
              .max(4)
              .meta(unique),
            refs,
          }),
        )
        .min(1)
        .max(4),
      refs,
    }),
    applications: z.strictObject({
      heading,
      items: z
        .array(
          z.strictObject({
            scene: z.enum([
              "specialty-cafe",
              "hotel",
              "coffee-chain",
              "roastery",
            ]),
            heading,
            buyerGuidance: z.string().trim().min(30).max(320),
            productIds: z.array(objectId).min(1).max(3).meta(unique),
            image: media,
            refs,
          }),
        )
        .min(2)
        .max(3),
      refs,
    }),
    factoryQc: z.strictObject({
      heading,
      items: z
        .array(
          z.strictObject({
            stage: z.enum(coffeeStages),
            heading,
            body: z.string().trim().min(25).max(320),
            image: media,
            refs: z.array(fact).min(1).max(6).meta(unique),
          }),
        )
        .max(3)
        .meta(unique),
      refs,
    }),
    oemProcess: z.strictObject({
      mode: z.enum(["oem-odm", "sourcing-guidance"]),
      heading,
      steps: z
        .array(
          z.strictObject({
            key: z.enum(coffeeProcessKeys),
            title: z.string().trim().min(3).max(65),
            body: z.string().trim().min(18).max(240),
            refs,
          }),
        )
        .min(4)
        .max(5),
      refs,
    }),
    faqRfq: z.strictObject({
      heading,
      questions: z
        .array(
          z.strictObject({
            topic: z.enum(coffeeFaqTopics),
            question: z.string().trim().min(10).max(150),
            answer: z.string().trim().min(30).max(650),
            refs,
          }),
        )
        .min(3)
        .max(5),
      inquiry: z.strictObject({
        heading,
        lead: z.string().trim().min(15).max(220),
        variant: z.literal("compact"),
        refs,
      }),
      refs,
    }),
  }),
});

export type CoffeeHomeOutput = z.infer<typeof coffeeHomeSchema>;
export const coffeeHomeOutputSchema = z.toJSONSchema(coffeeHomeSchema, {
  reused: "ref",
});
