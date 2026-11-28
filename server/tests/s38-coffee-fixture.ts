import type {
  AgentInputSnapshot,
  AgentSnapshotFact,
} from "../src/services/agents/types";
import type { CoffeeHomeOutput } from "../src/services/coffee-home-schema";
import type { Plan } from "../src/validators/sites.validator";

export const alpha = "100000000000000000000001";
export const beta = "100000000000000000000002";
export const foreign = "100000000000000000000003";
export const heroImage = "200000000000000000000001";
export const alphaImage = "200000000000000000000002";
export const betaImage = "200000000000000000000003";
export const qcImage = "200000000000000000000004";
export const documentId = "200000000000000000000005";
export const sha = "f".repeat(64);
export const qcCopy =
  "Run water through the brew circuit before packing and record the bench check beside the batch sheet.";

export const plan: Plan = {
  nodes: [
    {
      key: "home",
      path: "/",
      title: "Home",
      type: "home",
      parentKey: null,
      productId: null,
      keywords: [],
      intent: "source",
    },
    {
      key: "alpha",
      path: "/alpha",
      title: "VC-2X",
      type: "product",
      parentKey: "home",
      productId: alpha,
      keywords: [],
      intent: "compare",
    },
    {
      key: "beta",
      path: "/beta",
      title: "VC-3X",
      type: "product",
      parentKey: "home",
      productId: beta,
      keywords: [],
      intent: "compare",
    },
  ],
  keywords: [],
  clusters: [],
};
const factId = (suffix: string) => "3000000000000000000000" + suffix;
export const orgFact = (
  suffix: string,
  type: string,
  value: string,
  extra: Partial<AgentSnapshotFact> = {},
): AgentSnapshotFact => ({
  id: factId(suffix),
  subjectType: "organization",
  subjectId: null,
  type,
  value,
  status: "confirmed",
  revision: 2,
  ...extra,
});
export const voltage = orgFact(
  "01",
  "product.specifications.voltage",
  "220–240 V, single phase",
  { subjectType: "product", subjectId: alpha, unit: "V" },
);
export const power = orgFact("02", "product.specifications.power", "6.2", {
  subjectType: "product",
  subjectId: beta,
  unit: "kW",
});
export const founded = orgFact("03", "company.founded", "2012");
export const markets = orgFact("04", "company.exportCountries", "18 markets");
export const samples = orgFact(
  "05",
  "company.samples",
  "10–14 business days for a standard sample",
  { unit: "days" },
);
export const inspection = orgFact("06", "company.qc.testing", qcCopy);
export const oem = orgFact(
  "07",
  "company.oem",
  "Panel branding is available on request, subject to configuration review.",
);
export const certificate = orgFact(
  "08",
  "company.certifications",
  "CE | Commercial espresso equipment enclosure",
  {
    source: {
      kind: "asset",
      refId: documentId,
      sha256: sha,
      quote: "CE | Commercial espresso equipment enclosure",
    },
  },
);
export const ref = (f: AgentSnapshotFact) => ({
  factId: f.id,
  revision: f.revision,
});

export function fixtureSnapshot(): AgentInputSnapshot {
  return {
    site: {
      id: "500000000000000000000001",
      language: "en",
      storefrontRecipe: "coffee-home-v1",
      storefrontTheme: "precision-industrial",
      templateId: "machinery",
      name: "Fixture Coffee",
      targetMarkets: ["Canada"],
      productIds: [alpha, beta],
      revision: 4,
      planRevision: 2,
      plan: structuredClone(plan),
    },
    products: [
      { id: alpha, name: "VC-2X", revision: 1, assetIds: [alphaImage] },
      { id: beta, name: "VC-3X", revision: 1, assetIds: [betaImage] },
    ],
    facts: [
      voltage,
      power,
      founded,
      markets,
      samples,
      inspection,
      oem,
      certificate,
    ].map((f) => structuredClone(f)),
    coffeeAssets: [
      {
        id: heroImage,
        mime: "image/png",
        sha256: sha,
        concept: false,
        productIds: [],
      },
      {
        id: alphaImage,
        mime: "image/png",
        sha256: sha,
        concept: false,
        productIds: [alpha],
      },
      {
        id: betaImage,
        mime: "image/png",
        sha256: sha,
        concept: false,
        productIds: [beta],
      },
      {
        id: qcImage,
        mime: "image/png",
        sha256: sha,
        concept: true,
        productIds: [],
      },
      {
        id: documentId,
        mime: "application/pdf",
        sha256: sha,
        concept: false,
        productIds: [],
      },
    ],
    pendingTypes: [],
    pages: [],
  };
}

export function fixtureOutput(evidence = true): CoffeeHomeOutput {
  return {
    schemaVersion: "coffee-home-v1",
    pageType: "home",
    language: "en",
    themeId: "precision-industrial",
    seo: {
      title: "Commercial espresso equipment | Fixture Coffee",
      metaDescription:
        "Compare espresso equipment for hospitality and coffee bars, then prepare a trade inquiry for your installation.",
      refs: [],
    },
    sections: {
      hero: {
        variant: "cinematic",
        categoryLabel: "Commercial espresso equipment",
        headline: "Find espresso equipment for your service counter",
        summary:
          "Compare machine formats and bar layouts before preparing an equipment shortlist for your café or hospitality venue.",
        primaryAction: { label: "Request a trade quote", target: "rfq" },
        secondaryActionLabel: "Compare equipment",
        image: evidence
          ? {
              assetId: heroImage,
              alt: "Espresso equipment on a coffee counter",
              focus: "right",
            }
          : null,
        refs: [],
      },
      trustBar: {
        items: evidence
          ? [
              { kind: "founded", fact: ref(founded) },
              { kind: "export-markets", fact: ref(markets) },
              { kind: "sample-lead-time", fact: ref(samples) },
            ]
          : [],
      },
      productMatrix: {
        variant: "catalog-cards",
        heading: "Choose a model for your bar",
        refs: [],
        cards: [
          {
            productId: alpha,
            pitch:
              "Compare this machine against your available counter depth and keep the operator path clear during espresso service.",
            image: evidence
              ? {
                  assetId: alphaImage,
                  alt: "VC-2X espresso machine on a stand",
                  focus: "center",
                }
              : null,
            specs: evidence ? [{ key: "voltage", fact: ref(voltage) }] : [],
            refs: [],
          },
          {
            productId: beta,
            pitch:
              "Assess this model alongside grinder placement so staff can move from preparation to pickup without crossing paths.",
            image: evidence
              ? {
                  assetId: betaImage,
                  alt: "VC-3X espresso machine on a stand",
                  focus: "center",
                }
              : null,
            specs: evidence ? [{ key: "power", fact: ref(power) }] : [],
            refs: [],
          },
        ],
      },
      applications: {
        heading: "Fit the equipment to your service pattern",
        refs: [],
        items: [
          {
            scene: "specialty-cafe",
            heading: "Specialty café counter",
            buyerGuidance:
              "Compare the placement of the grinder, machine and pickup station, then sketch where cups and milk are stored so baristas can move easily during the morning rush.",
            productIds: [alpha, beta],
            image: null,
            refs: [],
          },
          {
            scene: "hotel",
            heading: "Hotel breakfast service",
            buyerGuidance:
              "Check clearance behind the counter, the position of cleaning supplies and who refills cups during service. Plan for busy periods without blocking guests or the route to storage.",
            productIds: [beta],
            image: null,
            refs: [],
          },
        ],
      },
      factoryQc: {
        heading: "Water circuit checks",
        items: evidence
          ? [
              {
                stage: "testing",
                heading: "Bench test",
                body: qcCopy,
                image: {
                  assetId: qcImage,
                  alt: "Illustrative machine bench for inspection",
                  focus: "center",
                },
                refs: [ref(inspection)],
              },
            ]
          : [],
        refs: [],
      },
      oemProcess: {
        mode: "sourcing-guidance",
        heading: "Prepare a useful purchasing brief",
        refs: [],
        // Deliberately unordered: the assembler renders fixed semantic order.
        steps: [
          {
            key: "delivery",
            title: "Check the receiving site",
            body: "Confirm the unloading location and how the equipment will move from receiving to the counter. Note access restrictions on your request.",
            refs: [],
          },
          {
            key: "brief",
            title: "Describe your operation",
            body: "Share the venue type, expected service pattern, counter arrangement and installation market so your buying team can compare the options fairly.",
            refs: [],
          },
          {
            key: "inspection",
            title: "Agree what to inspect",
            body: "Decide who will check condition, accessory fit and installation documents, and how the receiving team will record observations before signing off.",
            refs: [],
          },
          {
            key: "specification",
            title: "Check the installation",
            body: "Check the water connection, drain route and electrical service with your installer before you narrow the shortlist to a model.",
            refs: [],
          },
        ],
      },
      faqRfq: {
        heading: "Questions before placing an order",
        refs: [],
        questions: [
          {
            topic: "voltage",
            question: "What electrical supply should I prepare?",
            answer:
              "Ask the installer to verify your available supply and the exact model variant before placing the order. Share your market and the distance to the connection point so the checks can address the site you are fitting out.",
            refs: [],
          },
          {
            topic: "moq",
            question: "What should I include in a first quote request?",
            answer:
              "Include the intended quantity, destination and the equipment you are considering. A clear brief makes it easier to discuss order terms and see whether changes to the configuration affect the request before you approve anything.",
            refs: [],
          },
          {
            topic: "samples",
            question: "What should my team check on a sample?",
            answer:
              "Test cleaning access and the path from preparation to pickup with your staff. Bring a sketch of the bar and check the connection points in the intended location, not just the display counter where you review the equipment.",
            refs: [],
          },
        ],
        inquiry: {
          heading: "Request pricing for your counter plan",
          lead: "Share your preferred equipment, estimated quantity and destination so the quote addresses your planned installation.",
          variant: "compact",
          refs: [],
        },
      },
    },
  };
}
