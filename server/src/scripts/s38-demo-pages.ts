import type { PageInput, Plan } from "../validators/sites.validator";
import { COFFEE_SPEC_LABELS } from "../services/coffee-home-facts";
import {
  angles,
  categoryLabels,
  companyFacts,
  featuredSkus,
  fixtureName,
  fixtureNotice,
  fixtureProducts,
  productPath,
  qa,
  variantTable,
  type Category,
  type MediaId,
  type Sku,
} from "./s38-demo-data";
import type { MediaCredit } from "./s38-demo-media";

type Block = PageInput["blocks"][number];
type Item = NonNullable<Block["items"]>[number];
type Design = NonNullable<Block["design"]>;
type Faq = Block["faq"];
type Ref = PageInput["refs"][number];
export type ProductIds = Record<Sku, string>;
export type FixtureAssets = Record<MediaId, { id: string; alt: string }>;
export type FixtureRefs = ReadonlyMap<string, Ref>;

const creditsPath = "/media-sources";
const guidePath = "/buyers";
const catalogPath = "/products";
const categoryPath = (category: Category) => `${catalogPath}/${category}`;
const idx = (category: Category) =>
  fixtureProducts.filter((p) => p.category === category);
const getProduct = (sku: Sku) => {
  const p = fixtureProducts.find((p) => p.sku === sku);
  if (!p) throw new Error("S38_DEMO_PRODUCT_MISSING");
  return p;
};

const descriptions = {
  machines: {
    title: "Commercial Espresso Machines",
    headline: "Specify around your service bar",
    summary:
      "Compare espresso stations by crew position, counter width, water access and steam demand before you shortlist a machine.",
    hero: "arc-dual-front",
    guide:
      "Start with the barista’s movement from grinder to brewing and steaming. Draw the cup pass and service clearance into the same plan, then have the utilities checked for the shortlisted model and version.",
    faq: [
      qa(
        "What should determine the footprint of a service station?",
        "Start with the busiest workflow and mark where the grinder, waste bin and milk area will sit. Compare actual dimensions only after adding space for plumbing, drip tray removal and a clear aisle behind the operators.",
      ),
      qa(
        "How should a buyer compare brew station layouts?",
        "Use the expected mix of espresso and milk drinks, crew placement and counter width. Have baristas simulate a service sequence at the proposed bench so equipment is selected around handoffs rather than around a specification line in isolation.",
      ),
    ],
  },
  grinders: {
    title: "Commercial Coffee Grinders",
    headline: "Build the dosing station first",
    summary:
      "Compare flat-burr grinders by recipe workflow, refill access and practical room for adjustment and daily cleaning.",
    hero: "serein-64-front",
    guide:
      "Use the same roast age, dose target and dial-in routine when comparing grinders. Leave room for a scale beneath the fork, plan bean handling above the hopper and record the time needed for a recipe change.",
    faq: [
      qa(
        "Is larger burr diameter the only reason to choose a grinder?",
        "No. Compare the grinder under the intended roast, basket and recipe. Record adjustment effort, dose repeatability, chute cleanup and refill clearance. Burr diameter is useful context, but cannot settle the choice on its own.",
      ),
      qa(
        "How do I plan for switching coffees at the dosing bench?",
        "Mark where the operator stores the next coffee, weighs a dose and removes grounds left in the chute. Compare a dedicated grinder with a shared workflow using the real menu and the staff time available for changeovers.",
      ),
    ],
  },
  accessories: {
    title: "Water Treatment & Bar Accessories",
    headline: "Keep maintenance within reach",
    summary:
      "Plan water service and bench hardware around plumbing, fit, cleaning access and the route spare parts take to the bar.",
    hero: "frame-filter-front",
    guide:
      "Use the site water analysis and equipment manual to narrow water treatment. Measure mounting centres and the usable depth under the worktop separately for bar hardware, so purchased fittings fit the planned installation.",
    faq: [
      qa(
        "What drawings should accompany a water or hardware order?",
        "Share a plan of the bay with the shutoff, hoses, drain, cabinet door and shelf heights marked. For fixed bar hardware, add a close view of the worktop underside and identify where removable parts will need a clear path.",
      ),
      qa(
        "Do these accessories need their own power circuit?",
        "No. These catalogue items are passive assemblies. Check the water connection and local installation rules for the filter and the attachment surface for the rail. Electrical planning applies to the powered equipment that shares the same work area.",
      ),
    ],
  },
} satisfies Record<
  Category,
  {
    title: string;
    headline: string;
    summary: string;
    hero: MediaId;
    guide: string;
    faq: Faq;
  }
>;
const categories = Object.keys(descriptions) as Category[];

export function fixturePlan(productIds: ProductIds): Plan {
  const node = (
    key: string,
    path: string,
    title: string,
    type: Plan["nodes"][number]["type"],
    parentKey: string | null,
    productId: string | null = null,
  ): Plan["nodes"][number] => ({
    key,
    path,
    title,
    type,
    parentKey,
    productId,
    keywords: [],
    intent:
      type === "home"
        ? "learn"
        : type === "category"
          ? "compare"
          : type === "product"
            ? "specify"
            : "source",
  });
  return {
    nodes: [
      node("home", "/", "Commercial Coffee Equipment", "home", null),
      node("products", catalogPath, "Product Catalogue", "category", "home"),
      ...categories.map((c) =>
        node(c, categoryPath(c), descriptions[c].title, "category", "products"),
      ),
      ...fixtureProducts.map((p) =>
        node(
          p.sku,
          productPath(p),
          p.name,
          "product",
          p.category,
          productIds[p.sku],
        ),
      ),
      node("buyers", guidePath, "Procurement Guide", "resources", "home"),
      node(
        "media-sources",
        creditsPath,
        "Illustration Sources",
        "resources",
        "home",
      ),
    ],
    keywords: [],
    clusters: [],
    strategy: {
      version: "v1",
      offering:
        "Commercial espresso equipment, flat-burr grinders and passive water and bench accessories",
      buyingJourney: "technical-selection",
      decisionFactors: [
        "Workflow and counter fit",
        "Electrical or water service as applicable",
        "Receiving and service access",
      ],
      navigation: [
        { label: "Products", nodeKeys: ["products", ...categories] },
        { label: "Buying guide", nodeKeys: ["buyers"] },
        { label: "Image credits", nodeKeys: ["media-sources"] },
      ],
      productSections: ["specs", "material", "application"],
      visualPriorities: [
        "Read the full equipment silhouette",
        "Separate product pictures from evidence",
      ],
      questions: [
        "What is the tightest installation constraint?",
        "What is the receiving schedule for equipment and service accessories?",
      ],
    },
  };
}

const layout = (
  frame: Design["frame"],
  purpose: Design["purpose"],
  extra?: Partial<Design>,
): Design => ({
  frame,
  purpose,
  density: "comfortable",
  focus: "center",
  fit: "cover",
  ratio: "natural",
  ...extra,
});
const block = (
  key: string,
  type: Block["type"],
  heading: string,
  body: string,
  design: Design,
  extra?: Partial<Block>,
): Block => ({
  key,
  type,
  heading,
  body,
  design,
  table: null,
  faq: [],
  assetId: null,
  alt: "",
  refs: [],
  ...extra,
});
const item = (title: string, body: string, extra?: Partial<Item>): Item => ({
  title,
  body,
  assetId: null,
  alt: "",
  href: null,
  refs: [],
  ...extra,
});

function renderableAsset(assets: FixtureAssets, key: MediaId) {
  return { assetId: assets[key].id, alt: assets[key].alt };
}
const hero = (
  assets: FixtureAssets,
  id: MediaId,
  heading: string,
  key = "equipment-hero",
  packshot = false,
): Block =>
  block(
    key,
    "image",
    heading,
    "",
    layout("story", "context", {
      ratio: "landscape",
      fit: packshot ? "contain" : "cover",
      focus: id === "home-hero" ? "right" : "center",
    }),
    renderableAsset(assets, id),
  );
const faqBlock = (heading: string, faq: Faq, key = "buyer-faq"): Block =>
  block(key, "faq", heading, "", layout("band", "conversion"), { faq });
const creditsLink = (): Block =>
  block(
    "photo-credit-link",
    "cta",
    "About the photographs",
    "Illustration photos do not depict the fictional products listed here.",
    layout("band", "context", { density: "compact" }),
    {
      items: [item("View image credits", "", { href: creditsPath })],
    },
  );

function page(
  title: string,
  navigationLabel: string,
  headline: string,
  summary: string,
  blocks: Block[],
  refs: Ref[],
  options: { isHome?: boolean; isCatalogue?: boolean; hasHero?: boolean } = {},
): PageInput {
  return {
    title: `${title} | ${fixtureName}`,
    metaDescription: summary.slice(0, 200),
    refs,
    presentation: {
      navigationLabel,
      headline,
      summary,
      primaryActionLabel: options.isCatalogue
        ? "Browse the range"
        : "Plan an equipment brief",
      primaryActionTarget: options.isCatalogue ? "collection" : "inquiry",
      visualStyle: "industrial",
      heroLayout: options.isHome
        ? "editorial"
        : options.hasHero
          ? "split"
          : "stacked",
      designNotes:
        "S38 private fixture. Product specifications and sourcing terms are synthetic. Images are illustrative, not supplier evidence.",
      density: "compact",
      inquiryHeading: "Plan an equipment brief",
      inquiryLead:
        "Prepare model references, required site services, quantities and the receiving window. This private form shows how a brief is organized; it cannot send an inquiry.",
      composition: {
        version: "v1",
        typography: "technical",
        palette: "graphite",
        navigation: "catalogue",
        productLayout: "cards",
        radius: "sharp",
        headerStyle: "minimal",
        surface: "contrast",
        pack: "precision",
      },
    },
    blocks,
  };
}

const featuredSpecifications = {
  machines: [
    ["groups", "groups"],
    ["power", "power"],
    ["voltage", "voltage"],
    ["boiler-capacity", "boilerVolume"],
  ],
  grinders: [
    ["burr-diameter", "burrDiameter"],
    ["power", "power"],
    ["voltage", "voltage"],
    ["moq", "moq"],
  ],
  accessories: [
    ["moq", "moq"],
    ["lead-time", "leadTime"],
  ],
} as const;

function fixtureHome(assets: FixtureAssets, cite: (key: string) => Ref) {
  const featured = featuredSkus.map(getProduct);
  const matrix = featured.flatMap((p) =>
    featuredSpecifications[p.category].map(([label, code]) => {
      const spec = p.specs.find((row) => row.code === code);
      if (!spec) throw new Error("S38_DEMO_SPEC_MISSING");
      return {
        sku: p.sku,
        row: [p.name, COFFEE_SPEC_LABELS[label], spec.value],
        ref: cite(`${p.sku}:${code}`),
      };
    }),
  );
  return page(
    "Commercial Coffee Equipment",
    "Home",
    "Commercial coffee, built around the bar.",
    "Explore espresso machines, grinders and water or bench accessories for cafés, hotels and multi-site teams. Compare fit before planning a brief.",
    [
      hero(
        assets,
        "home-hero",
        "Commercial Coffee Equipment",
        "s38-coffee-hero",
      ),
      block(
        "s38-coffee-trust-metrics",
        "metrics",
        "A sample sourcing profile",
        "Fictional figures illustrate what buyers can compare. They are not evidence of a real supplier’s history, reach or delivery.",
        layout("band", "evidence", { density: "compact" }),
        {
          items: [
            item("Demo start year", companyFacts.founded.value, {
              refs: [cite("founded")],
            }),
            item("Demo export footprint", companyFacts.markets.value, {
              refs: [cite("markets")],
            }),
            item("Demo sample window", companyFacts.samples.value, {
              refs: [cite("samples")],
            }),
          ],
        },
      ),
      block(
        "s38-canvas-product-grid",
        "product-grid",
        "Find the right fit for the bar",
        "Compare a focused set of machine, grinder and treatment options. Browse the full product catalogue when the counter plan is ready.",
        layout("index", "discovery", { ratio: "landscape", fit: "contain" }),
        {
          items: featured.map((p) =>
            item(p.name, p.pitch, {
              ...renderableAsset(assets, `${p.sku}-front`),
              href: productPath(p),
              refs: matrix.filter((x) => x.sku === p.sku).map((x) => x.ref),
            }),
          ),
          refs: matrix.map((x) => x.ref),
          table: {
            columns: ["Model", "Specification", "Value"],
            rows: matrix.map((x) => x.row),
          },
        },
      ),
      block(
        "s38-coffee-applications",
        "features",
        "Start with the way you serve",
        "The settings below illustrate buying situations, not installations or customers. Use them to turn the menu and the counter plan into a shortlist.",
        layout("gallery", "selection", { ratio: "landscape" }),
        {
          items: [
            item(
              "Independent cafés",
              "Keep grinding, dosing and brewing within easy reach. Start with the compact station, then trace the filter and cleaning path behind the counter.",
              {
                ...renderableAsset(assets, "scene-cafe"),
                href: productPath(getProduct("arc-one")),
              },
            ),
            item(
              "Hotels and all-day service",
              "Put the milk workflow and pickup area on the counter drawing. Compare a shared service machine before choosing where the grinder and clean cups sit.",
              {
                ...renderableAsset(assets, "scene-hotel"),
                href: productPath(getProduct("arc-dual")),
              },
            ),
            item(
              "Multi-site coffee teams",
              "Use a prototype counter to check staff handoffs, the utility version and service access. Keep site-specific requirements separate before copying the layout across locations.",
              {
                ...renderableAsset(assets, "scene-chain"),
                href: productPath(getProduct("arc-trio")),
              },
            ),
          ],
        },
      ),
      block(
        "s38-coffee-factory-qc",
        "evidence",
        "What a quality checklist can cover",
        "Example checks are part of this private scenario. Illustration photos are not evidence of Verona facilities, manufacturing or testing.",
        layout("gallery", "evidence", { ratio: "landscape" }),
        {
          items: [
            item("Water-circuit check", companyFacts.testing.value, {
              ...renderableAsset(assets, "qc-assembly"),
              refs: [cite("testing")],
            }),
            item("Configuration inspection", companyFacts.inspection.value, {
              ...renderableAsset(assets, "qc-inspection"),
              refs: [cite("inspection")],
            }),
            item("Packing verification", companyFacts.packing.value, {
              ...renderableAsset(assets, "qc-packing"),
              refs: [cite("packing")],
            }),
          ],
        },
      ),
      block(
        "s38-coffee-oem-process",
        "process",
        "From brief to handover",
        "This fictional sourcing workflow shows the decisions a buyer can document before committing to a rollout.",
        layout("steps", "process"),
        {
          items: [
            item(
              "Scope the station",
              "Share the menu, utility plan, target market and workflow drawing. Identify whether the order covers a prototype counter or a repeat layout.",
            ),
            item("Review the configuration", companyFacts.oem.value, {
              refs: [cite("oem")],
            }),
            item(
              "Check a sample",
              "Try the intended recipes and confirm clearances at the planned bench. Capture acceptable finish, controls and service access in writing.",
            ),
            item(
              "Agree the inspection",
              "Set the checks in the purchasing brief and keep the approved configuration available to the receiving team.",
            ),
            item(
              "Prepare for dispatch",
              "Share the delivery route, unloading method and receiving window. Separate equipment, filters and optional spares in the packing checklist.",
            ),
          ],
        },
      ),
      faqBlock(
        "Questions before you specify",
        [
          qa(
            "How do I narrow the equipment shortlist?",
            "Start with your busiest drinks and draw how baristas move from beans to cup pickup. Match the usable counter width and site utilities to the machine and grinder, then leave room for water treatment and daily access.",
          ),
          qa(
            "Can the same specification work across several locations?",
            "Use a shared menu and equipment list as the starting point, then compare electrical service, water quality and delivery access at each address. Record any local variant before the project team duplicates the order or schedules installation.",
          ),
          qa(
            "Do the photos show these particular models or facilities?",
            "No. The photos illustrate equipment and service environments so buyers can picture the workflow. The private catalogue is fictional; rely on actual model drawings, test records and dated equipment photographs when comparing real quotations.",
          ),
          qa(
            "Can I send a quote request from this sample?",
            "No. The form is a private preview and does not accept submissions. You can still practice assembling a brief with the shortlisted models, counter drawings, destination, order quantities and installation window before making a real purchasing decision.",
          ),
        ],
        "s38-coffee-faq",
      ),
    ],
    [cite("name")],
    { isHome: true, hasHero: true },
  );
}

function grid(title: string, body: string, entries: typeof fixtureProducts) {
  return block(
    "s38-canvas-product-grid",
    "product-grid",
    title,
    body,
    layout("index", "discovery", { fit: "contain" }),
    {
      items: entries.map((p) =>
        item(p.name, p.pitch, { href: productPath(p) }),
      ),
    },
  );
}

function familyPage(c: Category, assets: FixtureAssets, brand: Ref) {
  const d = descriptions[c];
  return page(
    d.title,
    categoryLabels[c],
    d.headline,
    d.summary,
    [
      hero(assets, d.hero, d.title, "range-hero", true),
      grid(
        d.title,
        "Review the comparison and open a model for its detailed specifications and purchasing terms.",
        idx(c),
      ),
      block(
        "selection-notes",
        "text",
        "Before you shortlist",
        d.guide,
        layout("story", "selection"),
      ),
      faqBlock("Buying questions for this range", d.faq),
      creditsLink(),
    ],
    [brand],
    { hasHero: true, isCatalogue: true },
  );
}

function productPage(
  p: (typeof fixtureProducts)[number],
  assets: FixtureAssets,
  cite: (key: string) => Ref,
) {
  const material = p.specs.find((s) => s.code === "material")!;
  const partNames = [
    "Reference front view",
    "Reference angle",
    "Reference detail",
  ];
  return page(
    p.name,
    p.name,
    p.headline,
    p.summary,
    [
      hero(assets, `${p.sku}-front`, p.name, "product-hero", true),
      block(
        "specs",
        "specs",
        "Specifications and purchasing terms",
        "",
        layout("table", "selection"),
        {
          table: variantTable(p),
          refs: p.specs.map((s) => cite(`${p.sku}:${s.code}`)),
        },
      ),
      block(
        "product-gallery",
        "gallery",
        "Illustration gallery",
        "Reference photos illustrate this equipment family. They are not images of the fictional model, and may show different features or dimensions.",
        layout("gallery", "context", { fit: "contain", ratio: "landscape" }),
        {
          items: angles.map((angle, i) =>
            item(
              partNames[i],
              "Illustrative photo",
              renderableAsset(assets, `${p.sku}-${angle}`),
            ),
          ),
        },
      ),
      block(
        "purchasing-advice",
        "text",
        "Check the site before ordering",
        p.advice,
        layout("story", "selection"),
      ),
      block(
        "material",
        "text",
        "Construction",
        material.value,
        layout("band", "selection"),
        { refs: [cite(`${p.sku}:material`)] },
      ),
      block(
        "application",
        "text",
        "Suggested applications",
        p.application,
        layout("band", "context"),
        { refs: [cite(`${p.sku}:application`)] },
      ),
      faqBlock(`${p.name} buying questions`, p.faq, "product-faq"),
      creditsLink(),
    ],
    [cite("name")],
    { hasHero: true },
  );
}

function mediaSources(credits: readonly MediaCredit[], brand: Ref) {
  const groups = [
    {
      key: "context",
      title: "Homepage and service settings",
      entries: credits.filter(
        (c) => !fixtureProducts.some((p) => c.id.startsWith(`${p.sku}-`)),
      ),
    },
    ...fixtureProducts.map((p) => ({
      key: p.sku,
      title: `${p.name} illustration photos`,
      entries: credits.filter((c) => c.id.startsWith(`${p.sku}-`)),
    })),
  ];
  return page(
    "Illustration Sources",
    "Image credits",
    "Image credits and rights",
    "See who made the reference photographs, where they came from, how they were adapted and which license applies.",
    [
      block(
        "media-notice",
        "text",
        "Illustrative, not product evidence",
        fixtureNotice +
          " Copy the URLs below to open the original source and full license terms. The photographers and image providers do not endorse this demo.",
        layout("story", "context"),
      ),
      ...groups.map((g) =>
        block(
          `credit-${g.key}`,
          "text",
          g.title,
          g.entries
            .map((x) =>
              [
                `Illustration: ${x.alt.en}`,
                `Work: ${x.source.title}`,
                `Credit: ${x.source.photographer} · ${x.source.provider}`,
                `Source: ${x.source.page}`,
                `License: ${x.license.name} · ${x.license.url}`,
                `Changes: ${x.modifications.en}`,
              ].join("\n"),
            )
            .join("\n\n"),
          layout("band", "context", { density: "compact" }),
        ),
      ),
      faqBlock("How to use these credits", [
        qa(
          "Are the photos images of delivered Verona products?",
          "No. They are reference images used to illustrate the type of equipment or working environment. Do not rely on them to check model identity, number of controls, dimensions, construction, factory capability or who purchased the equipment.",
        ),
        qa(
          "Where can I check the rights for an individual image?",
          "Use the source and license addresses listed next to the image credit. The provider’s page identifies the original work and its author; check the linked license before reusing it and retain the relevant credit and modification notice.",
        ),
      ]),
    ],
    [brand],
  );
}

export function fixturePages(
  assets: FixtureAssets,
  refs: FixtureRefs,
  credits: readonly MediaCredit[],
): Record<string, PageInput> {
  const cite = (key: string) => {
    const ref = refs.get(key);
    if (!ref) throw new Error("S38_DEMO_FACT_MISSING");
    return ref;
  };
  const brand = cite("name");
  return {
    home: fixtureHome(assets, cite),
    products: page(
      "Product Catalogue",
      "Full catalogue",
      "The commercial coffee catalogue",
      "Compare machines, grinders and passive accessories by the part each plays in your installation.",
      [
        grid(
          "Compare the full range",
          "Filter by category or open a product for the full demonstration specification and purchasing terms.",
          fixtureProducts,
        ),
        block(
          "shop-by-family",
          "features",
          "Choose a product family",
          "Use a category to compare like for like, then select the components that fit together at the bar.",
          layout("index", "discovery"),
          {
            items: categories.map((c) =>
              item(categoryLabels[c], descriptions[c].summary, {
                href: categoryPath(c),
              }),
            ),
          },
        ),
        faqBlock("Catalogue questions", [
          qa(
            "Can I shortlist equipment from different categories together?",
            "Yes. Start with what goes on the counter, then add the right dosing station and water treatment. Keep the shortlist practical by marking dependencies such as shutoffs, shelf height and room for replacing filter cartridges.",
          ),
          qa(
            "When should I read the model page rather than a card?",
            "Open a model when you need dimensions, material or delivery terms. Cards highlight a small part of the comparison; the detailed table distinguishes how the item is installed, packed and received, including where an electrical specification does not apply.",
          ),
        ]),
        creditsLink(),
      ],
      [brand],
      { isCatalogue: true },
    ),
    ...Object.fromEntries(
      categories.map((c) => [c, familyPage(c, assets, brand)]),
    ),
    ...Object.fromEntries(
      fixtureProducts.map((p) => [p.sku, productPage(p, assets, cite)]),
    ),
    buyers: page(
      "Procurement Guide",
      "Buying guide",
      "Specify the station before the quote",
      "Use these procurement checks to turn a menu, floor plan and delivery window into a brief a vendor can price and install.",
      [
        block(
          "planning-guide",
          "process",
          "What to include in a purchasing brief",
          "Keep operating choices and installation constraints together so infrastructure can be reviewed before the equipment list is fixed.",
          layout("steps", "process"),
          {
            items: [
              item(
                "Draw the working counter",
                "Mark the espresso station, bean storage, scale, pickup zone and cleaning route. Flag utility access before the counter panels are closed.",
              ),
              item(
                "Check the chosen variants",
                "List exact model references, required electrical or water service and clearances from the model sheet. Ask the responsible installer to validate the site conditions.",
                { href: catalogPath },
              ),
              item(
                "Plan receiving and maintenance",
                "Record the delivery address, door opening, unloading method and stocking sequence. Decide what spares the operator needs at handover and who will handle scheduled maintenance.",
              ),
            ],
          },
        ),
        faqBlock("Questions for a purchasing brief", [
          qa(
            "What is the most useful attachment for a supplier?",
            "Provide a dimensioned plan with the equipment positions marked and the side or underside access that a plan view cannot show. Include the latest utility details and highlight what is proposed versus what is already built.",
          ),
          qa(
            "How should we compare quotes with different order terms?",
            "Separate equipment, options, freight and installation into comparable lines. Ask each vendor what is included in the minimum order, how the lead time starts, where responsibility changes hands and which documents will accompany delivery.",
          ),
          qa(
            "Who should review the purchase brief before ordering?",
            "Ask the operations lead to walk the service flow, the installer to check connections and clearance, and the receiving team to validate the delivery route. Resolve conflicts in the shared drawing before confirming the configuration.",
          ),
        ]),
      ],
      [brand],
    ),
    "media-sources": mediaSources(credits, brand),
  };
}
