/**
 * S65-F. Run with node scripts/s65-benchmark-qa.mjs from the repo root.
 * Five synthetic briefs -> production Astro builder -> closed browser routes.
 * No application server, live data, provider or container is required.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.resolve(root, ".cache/s65f");
await mkdir(output, { recursive: true });
const run = await mkdtemp(path.join(output, "bench-"));
process.env.NODE_ENV = "test";
process.env.STORAGE_ROOT = path.join(run, "scratch");
const require = createRequire(import.meta.url);
const unregister = require("tsx/cjs/api").register();
const {
  buildStatic,
  outputChecks,
} = require("../server/src/services/static-builder.service.ts");
const {
  pageInput,
  composition,
  block,
} = require("../server/src/validators/sites.validator.ts");
const {
  creativeDesignSchema,
  contrastRatio,
} = require("../server/src/services/creative-compiler.service.ts");
const guard = "../server/src/services/agents/repetition-guard.ts";
const nativeGuard = existsSync(fileURLToPath(new URL(guard, import.meta.url)))
  ? require(guard).repetitionFindings
  : null;
unregister();
// S65-C can store direction fields even on a build without the A/B renderers.
// Detect the complete production capabilities, not just their contract fields.
const nativeLayout =
  !!composition.shape.surfaceStyle &&
  !!composition.shape.headerBehavior &&
  existsSync(path.join(root, "server/builder/editorial-v2.css"));
const nativeArt =
  !!creativeDesignSchema.shape.lightingMood &&
  !!creativeDesignSchema.shape.brandMark &&
  existsSync(
    path.join(root, "server/src/services/svg-logo-compiler.service.ts"),
  );
const modes = {
  layout: nativeLayout ? "S65-A" : "creative-v1",
  art: nativeArt ? "S65-B + offline art" : "production wordmark + offline art",
  repetition: nativeGuard ? "S65-C + rendered text" : "rendered text",
};

const screens = [
  [375, 812],
  [390, 844],
  [768, 1024],
  [1440, 900],
];
const routes = [
  ["home", "/", "Home"],
  ["category", "/collection", "Collection"],
  ["product", "/collection/detail", "Model"],
  ["customization", "/oem", "OEM"],
  ["about", "/about", "About"],
];
const briefs = [
  {
    name: "Varda Form",
    product: "Cove lounge chair",
    line: "Outdoor seating",
    titles: [
      "Furniture for open air",
      "The terrace collection",
      "Cove lounge chair",
      "Made for your project",
      "A studio by the coast",
    ],
    brief:
      "Architects can coordinate timber, wool and weathering across terrace and courtyard projects.",
    market: "Hospitality terraces",
    material: "Oiled ash",
    finish: "Natural linen",
    scale: "740 mm",
    process: [
      "Approve the grain direction",
      "Check the seat pitch in a mock-up",
      "Match the final oil to the fabric",
    ],
    studio:
      "Joinery, woven textiles and a low silhouette connect the lounge to its surroundings.",
    pack: "atelier",
    typography: "editorial",
    palette: "ivory",
    font: "cormorant",
    heroLayout: "editorial",
    surfaceStyle: "frameless",
    headerBehavior: "solid",
    lightingMood: "nordic-daylight",
    paper: "#f7f4ed",
    panel: "#eee8db",
    accent: "#735032",
    light: ["#ffecd4", "#cfb699"],
    symbol: "M6 8L20 33L34 8H26L20 20L14 8Z",
    art: '<g stroke="#75482f" stroke-width="15" stroke-linecap="round"><path d="M330 336L282 570M608 319L675 568M439 268L414 498M705 280L766 486"/><path fill="#a47b50" d="M310 374L674 373L773 290L420 285Z"/><path fill="#91663f" d="M312 354L252 139L294 117L395 324Z"/></g><path fill="url(#grain)" d="M266 125Q263 87 300 88L515 110L585 270L372 335Z"/><path fill="#f0e6d2" d="M319 316L652 318L739 265L431 253Z"/><rect x="312" y="308" width="350" height="54" rx="26" fill="#e6d4b6"/><path stroke="#936540" stroke-width="18" stroke-linecap="round" fill="none" d="M294 213L631 232L636 358"/>',
  },
  {
    name: "Datum Works",
    product: "Spindle carrier",
    line: "Machined housings",
    titles: [
      "From drawing to spindle",
      "Machining families",
      "Spindle carrier",
      "CNC production routes",
      "Inside the machine shop",
    ],
    brief:
      "Source milled housings by datum scheme, finishing route and assembly access.",
    market: "Automation tooling",
    material: "Aluminium billet",
    finish: "Bead blasted",
    scale: "126 mm",
    process: [
      "Locate the critical datums",
      "Prove the workholding setup",
      "Inspect the bearing bore",
    ],
    studio:
      "Fixture planning starts with a conversation between the machinist and the inspection team.",
    pack: "precision",
    typography: "technical",
    palette: "graphite",
    font: "barlow-condensed",
    heroLayout: "asymmetric-data",
    surfaceStyle: "hairline",
    headerBehavior: "solid",
    lightingMood: "industrial-crisp",
    paper: "#e8edf1",
    panel: "#f5f7f8",
    accent: "#99300e",
    light: ["#9db5c9", "#344759"],
    symbol: "M7 7H33V14H14V26H33V33H7Z",
    art: '<g transform="rotate(-13 500 320)"><rect x="220" y="204" width="560" height="297" rx="35" fill="#304151"/><rect x="220" y="156" width="560" height="297" rx="35" fill="url(#metal)" stroke="#dce6f3" stroke-width="4"/><g fill="#22313f" stroke="#b3c3d1" stroke-width="9"><circle cx="500" cy="304" r="105"/><circle cx="287" cy="218" r="23"/><circle cx="712" cy="218" r="23"/><circle cx="287" cy="392" r="23"/><circle cx="712" cy="392" r="23"/></g><circle cx="500" cy="304" r="127" fill="none" stroke="#7b91a4" stroke-width="12"/><path d="M464 332H534M499 268V340" stroke="#a7d7ed" stroke-width="2"/></g>',
  },
  {
    name: "Oris Lab",
    product: "Prism reader",
    line: "Bench instruments",
    titles: [
      "Clarity at the bench",
      "IVD instrument range",
      "Prism reader",
      "Integration planning",
      "Designed around the lab",
    ],
    brief:
      "Laboratory teams can compare bench space, loading access and operator workflow before evaluation.",
    market: "Clinical laboratories",
    material: "Polymer shell",
    finish: "Satin white",
    scale: "480 mm",
    process: [
      "Map the sample journey",
      "Check reader access",
      "Review the operator handoff",
    ],
    studio:
      "Our instrument designers study lid clearance and consumable handling alongside the bench team.",
    pack: "atelier",
    typography: "geometric",
    palette: "cobalt",
    font: "plus-jakarta",
    heroLayout: "split",
    surfaceStyle: "soft-card",
    headerBehavior: "solid",
    lightingMood: "clinical-bright",
    paper: "#edf5fa",
    panel: "#ffffff",
    accent: "#075b8b",
    light: ["#f2fcff", "#bedef3"],
    symbol: "M16 6H24V16H34V24H24V34H16V24H6V16H16Z",
    art: '<path fill="#b8ccdb" d="M259 220L370 119H723L803 176V442L711 522H259Z"/><rect x="219" y="177" width="500" height="342" rx="35" fill="#f8fcff" stroke="#aec4d6" stroke-width="3"/><path fill="#dceaf3" d="M221 212Q221 178 255 178H685Q718 178 718 211V310H221Z"/><rect x="263" y="241" width="302" height="147" rx="16" fill="#1a3c56"/><rect x="279" y="256" width="270" height="108" rx="8" fill="#467992"/><path d="M310 324L350 300L385 313L454 279L516 294" stroke="#86ebf2" stroke-width="6" fill="none"/><circle cx="643" cy="276" r="18" fill="#40b3ce"/><rect x="263" y="431" width="380" height="16" rx="8" fill="#819fb3"/>',
  },
  {
    name: "Coda Signal",
    product: "Arc monitor",
    line: "Studio monitors",
    titles: [
      "Space for every note",
      "Listening systems",
      "Arc monitor",
      "Tuned for integration",
      "The listening room",
    ],
    brief:
      "Specify compact monitoring for mixing suites and private listening rooms.",
    market: "Reference listening",
    material: "Milled aluminium",
    finish: "Graphite anodised",
    scale: "340 mm",
    process: [
      "Define listening distance",
      "Audition the enclosure",
      "Agree on mounting and cabling",
    ],
    studio:
      "Cabinet geometry and driver placement are developed together in a quiet listening room.",
    pack: "monolith",
    typography: "sans",
    palette: "obsidian",
    font: "space-grotesk",
    heroLayout: "centered-monolith",
    surfaceStyle: "tonal-band",
    headerBehavior: "transparent-overlay",
    lightingMood: "cinematic-dark",
    paper: "#101116",
    panel: "#20222b",
    accent: "#c3a674",
    light: ["#252639", "#080810"],
    dark: true,
    symbol: "M6 15H11V25H6ZM17 6H22V34H17ZM28 12H33V28H28Z",
    art: '<rect x="343" y="55" width="326" height="516" rx="33" fill="url(#metal)"/><rect x="346" y="58" width="299" height="510" rx="31" fill="#222329"/><g fill="url(#driver)" stroke="#0d0e13" stroke-width="12"><circle cx="496" cy="180" r="76"/><circle cx="496" cy="395" r="125"/></g><g fill="#18181b" stroke="#aa8756" stroke-width="3"><circle cx="496" cy="180" r="27"/><circle cx="496" cy="395" r="56"/></g>',
  },
  {
    name: "Rill Forge",
    product: "Gate valve",
    line: "Flow control",
    titles: [
      "Control the flow",
      "Valve families",
      "Flanged gate valve",
      "Trim and end options",
      "Inside the foundry",
    ],
    brief:
      "Project buyers can align isolation duties, piping interfaces and maintenance access.",
    market: "Plant water lines",
    material: "Ductile iron",
    finish: "Blue epoxy",
    scale: "260 mm",
    process: [
      "Review the piping interface",
      "Match seat and stem materials",
      "Witness the travel check",
    ],
    studio:
      "A shared pattern library connects casting, machining and final assembly teams.",
    pack: "monolith",
    typography: "geometric",
    palette: "ocean",
    font: "barlow",
    heroLayout: "spec-rail",
    surfaceStyle: "hairline",
    headerBehavior: "solid",
    lightingMood: "studio-minimal",
    paper: "#f1f1ee",
    panel: "#fafaf8",
    accent: "#12455e",
    light: ["#ebeae8", "#babab8"],
    symbol: "M6 7L20 17L34 7V33L20 23L6 33Z",
    art: '<g fill="url(#steel)" stroke="#143553" stroke-width="4"><rect x="246" y="312" width="508" height="156" rx="34"/><rect x="205" y="260" width="76" height="260" rx="12"/><rect x="719" y="260" width="76" height="260" rx="12"/><rect x="373" y="220" width="254" height="307" rx="75"/><rect x="350" y="207" width="300" height="54" rx="14"/></g><rect x="474" y="94" width="52" height="116" fill="url(#metal)"/><ellipse cx="500" cy="100" rx="157" ry="39" fill="none" stroke="#ab431b" stroke-width="23"/><path stroke="#ae451d" stroke-width="19" d="M351 99H649M500 65V134"/><circle cx="500" cy="379" r="70" fill="#184974" stroke="#639abd" stroke-width="5"/>',
  },
];

// Original synthetic, text-free assets. Lighting is checked from decoded hero
// pixels, never by reading the name of the mood from the expected brief.
async function illustration(b, i) {
  const gradient = (id, a, c) =>
    '<linearGradient id="' +
    id +
    '" x2="1" y2="0.7"><stop stop-color="' +
    a +
    '"/><stop offset="1" stop-color="' +
    c +
    '"/></linearGradient>';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="640"><defs>' +
    gradient("wall", ...b.light) +
    gradient("metal", "#f5fbff", "#667887") +
    gradient("steel", "#578eb8", "#0c3154") +
    gradient("grain", "#fff9eb", "#b5a38b") +
    '<radialGradient id="driver"><stop stop-color="#4b4851"/><stop offset=".74" stop-color="#17181b"/><stop offset="1" stop-color="#39373b"/></radialGradient></defs>' +
    '<rect width="1000" height="640" fill="url(#wall)"/><path d="M0 510L1000 431V640H0Z" fill="#fff" opacity=".08"/>' +
    '<g transform="translate(500 320) scale(' +
    [1, 0.86, 1.03, 0.91, 0.96][i] +
    ') translate(-500 -320)"><ellipse cx="503" cy="550" rx="307" ry="37" fill="#000" opacity=".16"/>' +
    b.art +
    "</g></svg>";
  return sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
}

// Pre-S65 main accepts the same art direction via its existing, sandboxed
// creative-v1 compiler. Never inject CSS/HTML into the measured browser page.
function creative(b) {
  const ink = b.dark ? "#f6f4f0" : "#19252b";
  const contrast = b.dark
    ? "#25262e"
    : b.pack === "precision"
      ? "#182537"
      : b.paper;
  const onContrast = b.dark || b.pack === "precision" ? "#ffffff" : ink;
  const surface = {
    frameless: "border:0;background:" + b.paper,
    hairline: "border:0;border-top:1px solid #8d999f;background:" + b.paper,
    "soft-card": "border:0;border-radius:16px;background:" + b.panel,
    "tonal-band": "border:0;background:" + contrast,
  }[b.surfaceStyle];
  const overlay =
    b.headerBehavior === "transparent-overlay"
      ? "@media (min-width:960px){body.composed-site.b2b-site.page-home header.site-header{position:absolute;top:0;left:0;width:100%;z-index:8;background:rgba(12,12,17,.54)} body.composed-site.b2b-site.page-home main > section.hero{padding-top:148px}}"
      : "";
  return creativeDesignSchema.parse({
    version: "creative-v1",
    conceptName: b.name,
    moodSummary: b.brief,
    imageMood: b.lightingMood,
    ...(nativeArt
      ? {
          lightingMood: b.lightingMood,
          brandMark: {
            viewBox: "0 0 40 40",
            concept: b.name,
            wordmarkCase: "original",
            wordmarkTracking: "normal",
            primitives: [{ type: "path", d: b.symbol }],
          },
        }
      : {}),
    tokens: {
      bgCanvas: b.paper,
      bgSurface: b.panel,
      bgContrast: contrast,
      inkPrimary: ink,
      inkSecondary: b.dark ? "#d1d1d6" : "#475059",
      inkOnContrast: onContrast,
      accent: b.accent,
      accentInk: b.dark ? "#111116" : "#ffffff",
      hairline: b.dark ? "#55545f" : "#aab4b7",
      displayFont: b.font,
      bodyFont: "inter",
      radiusPx: b.pack === "atelier" ? 8 : 0,
      sectionGapPx: b.pack === "precision" ? 58 : 92,
    },
    bespokeCss: [
      b.pack === "atelier" ? "header.site-header{--at-espresso:#19252b}" : "",
      b.pack === "monolith" && !b.dark
        ? "body.composed-site.b2b-site header.site-header{--mn-slate:#19252b}body.composed-site.b2b-site main > section.hero .hero-actions a.secondary-link{color:#19252b}"
        : "",
      b.pack === "precision"
        ? "body.composed-site.b2b-site main > section.hero .hero-copy .hero-eyebrow{color:#ffd5b3}"
        : "",
      b.dark
        ? "body.composed-site.b2b-site header.site-header{background:#14151c;--mn-slate:#f6f4f0;color:#f6f4f0}body.composed-site.b2b-site main{--mn-muted-l:#c5c6d3}"
        : "",
      !nativeLayout
        ? "body.composed-site.b2b-site main > section#block-guide{border-radius:0;" +
          surface +
          ";color:" +
          ink +
          "}" +
          overlay
        : "",
    ].join("\n"),
  });
}
const id = (n) => n.toString(16).padStart(24, "0");
const item = ([title, body]) => ({
  title,
  body,
  assetId: null,
  alt: "",
  href: null,
  refs: [],
});
const section = (key, type, heading, body, parts = [], extra = {}) => ({
  key,
  type,
  heading,
  body,
  items: parts.map(item),
  refs: [],
  table: null,
  faq: [],
  alt: "",
  assetId: null,
  ...extra,
});
function scenario(b) {
  const design = creative(b);
  const layout = composition.parse({
    version: "v1",
    typography: b.typography,
    palette: b.palette,
    navigation: "catalogue",
    productLayout: b.pack === "precision" ? "rows" : "gallery",
    pack: b.pack,
    surface: b.dark ? "contrast" : b.pack === "atelier" ? "warm" : "light",
    headerStyle: "classic",
    radius: b.pack === "atelier" ? "subtle" : "sharp",
    ...(nativeLayout
      ? { surfaceStyle: b.surfaceStyle, headerBehavior: b.headerBehavior }
      : {}),
  });
  const supports = (type) =>
    block.safeParse(
      section("test", type, "Example", "Content", [["Part", "Detail"]], {
        refs: [{ factId: id(98), revision: 1 }],
      }),
    ).success;
  const size = { factId: id(99), revision: 1 };
  const specs = () =>
    section(
      "specification",
      "spec-matrix",
      "Specification sheet",
      "Review the reference configuration before specifying a variant.",
      [],
      {
        refs: [size],
        table: {
          columns: ["Attribute", "Reference"],
          rows: [
            ["Envelope", b.scale],
            ["Substrate", b.material],
            ["Finish", b.finish],
          ],
        },
      },
    );
  const guide = section("guide", "features", "Selection notes", b.studio, [
    ["Application", b.market],
    ["Material", b.material],
    ["Surface", b.finish],
  ]);
  const stages = b.process.map((text, i) => [
    ["Brief", "Sample", "Handover"][i],
    text + ".",
  ]);
  const oem = section(
    "route",
    supports("capability-tabs") ? "capability-tabs" : "customization",
    "Project options",
    "Bring a drawing or an installation sketch to the first project review.",
    stages,
    { refs: [{ factId: id(98), revision: 1 }] },
  );
  const proof = section(
    "records",
    "trust-dossier",
    "Project records",
    "Request the relevant documents when reviewing your order.",
    [
      [
        "Material record",
        "Ask for a traceable sample from the selected batch.",
      ],
      [
        "Inspection notes",
        "Agree on acceptance points before releasing the order.",
      ],
      [
        "Packing plan",
        "Confirm labelling and handling with the receiving team.",
      ],
    ],
  );
  const context = section("context", "split", "In use", b.studio, [], {
    assetId: id(12),
    alt: b.product + " in profile",
  });
  const blocks = [
    [
      guide,
      section("range", "product-grid", "Explore the range", b.line),
      section(
        "steps",
        "process",
        "From brief to delivery",
        "A project starts with your application.",
        stages,
      ),
    ],
    [
      section("catalogue", "product-grid", "Browse by model", b.market),
      specs(),
      context,
    ],
    [
      specs(),
      section(
        "details",
        "gallery",
        "Material and form",
        "Compare proportions with the installation drawings.",
        [[b.finish, b.material]],
        {
          items: [
            {
              ...item([b.finish, b.material]),
              assetId: id(13),
              alt: b.product + " finish",
            },
          ],
        },
      ),
      proof,
    ],
    [
      oem,
      section(
        "checks",
        supports("engineering-diagram") ? "engineering-diagram" : "process",
        "Production checkpoints",
        "Confirm the drawing and the sign-off route for your production run.",
        [
          ["Drawing", "Mark the critical interface."],
          ["Trial", "Compare first articles with your sample."],
          ["Release", "Archive inspection results with the order."],
        ],
      ),
      context,
    ],
    [
      {
        ...context,
        ...(supports("editorial-feature") ? { type: "editorial-feature" } : {}),
      },
      proof,
      section(
        "use",
        "features",
        "Project support",
        "Talk directly to the team planning your application.",
        [
          ["Sector", b.market],
          ["Range", b.line],
        ],
      ),
    ],
  ];
  const pages = routes.map(([type, url, label], i) => {
    const headline = b.titles[i];
    const summary = [
      b.brief,
      "Compare " +
        b.line.toLowerCase() +
        " for " +
        b.market.toLowerCase() +
        ".",
      "Review the " +
        b.material.toLowerCase() +
        " construction, surface options and ordering details.",
      "Plan a custom " + b.product.toLowerCase() + " with your project team.",
      "Meet the team behind " +
        b.name +
        " and our approach to " +
        b.line.toLowerCase() +
        ".",
    ][i];
    const input = pageInput.parse({
      title: headline + " | " + b.name,
      metaDescription: summary,
      refs: [],
      presentation: {
        navigationLabel: label,
        headline,
        summary,
        primaryActionLabel: "Discuss a project",
        primaryActionTarget: "inquiry",
        visualStyle: b.pack === "precision" ? "industrial" : "minimal",
        heroLayout: i ? "split" : b.heroLayout,
        designNotes: "Offline benchmark",
        composition: layout,
        creative: design,
      },
      blocks: [
        section("visual", "image", "", "", [], {
          assetId: id(10 + i),
          alt: b.product + " study",
        }),
        ...blocks[i],
      ],
    });
    return {
      ...input,
      id: id(i + 1),
      nodeKey: type,
      path: url,
      type,
      productId: type === "product" ? id(20) : null,
    };
  });
  return {
    site: {
      id: id(30),
      name: b.name,
      language: "en",
      templateId: "adaptive",
      brandColor: b.accent,
      designDirection: { composition: layout, creative: design },
      productIds: [id(20)],
      buyerProfile: {
        businessModel: "wholesale",
        audiences: [b.market],
        primaryAction: "quote",
        referenceUrls: [],
      },
      plan: {
        nodes: pages.map((p) => ({
          key: p.nodeKey,
          path: p.path,
          title: p.title,
          type: p.type,
          parentKey: p.type === "product" ? "category" : null,
        })),
      },
    },
    pages,
    products: [
      {
        id: id(20),
        name: b.product,
        category: b.line,
        assetIds: [id(12), id(13)],
        summary: b.studio,
      },
    ],
    facts: [
      {
        id: id(98),
        revision: 1,
        subjectType: "product",
        subjectId: id(20),
        type: "product.oem",
        value: b.process.join(". ") + ".",
        status: "confirmed",
      },
      {
        id: size.factId,
        revision: 1,
        subjectType: "product",
        subjectId: id(20),
        type: "product.specifications",
        value: "Envelope: " + b.scale,
        status: "confirmed",
      },
    ],
    assets: {},
    settings: { canonicalBaseUrl: "https://bench.invalid" },
    inquiry: { enabled: false },
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

async function bundle(b) {
  const snapshot = scenario(b);
  const media = new Map(
    await Promise.all(
      routes.map(async (_, i) => [id(10 + i), await illustration(b, i)]),
    ),
  );
  const { files } = await buildStatic(
    snapshot,
    async (key) => {
      assert(media.has(key), "Unexpected asset");
      return { body: media.get(key), mime: "image/webp" };
    },
    "review",
  );
  assert.deepEqual(outputChecks(files), [], b.name + " static output");
  return { snapshot, files };
}

// DOM audit always runs, including when S65-C can also check the source DSL.
// Count each normalized claim or sentence at most once per distinct section.
function repetitions(sections) {
  const owners = new Map();
  for (const [key, text] of sections) {
    const normalized = text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\S\n]+/g, " ");
    const add = (label) => {
      if (!owners.has(label)) owners.set(label, new Set());
      owners.get(label).add(key);
    };
    for (const [, n, u] of normalized.matchAll(
      /\b(\d[\d,]*(?:\.\d+)?)\s*(mm|cm|m|kg|g|bar|psi|mpa|rpm|hz|khz|kw|ml|pcs|days?|weeks?|units?|sets?|%)(?![a-z])/gu,
    )) {
      add(Number(n.replaceAll(",", "")) + " " + u.replace(/s$/, ""));
    }
    for (const [, k, v] of normalized.matchAll(
      /\b(moq|iso|iatf|iec|since|founded in)\s*[:#-]?\s*(\d+)/g,
    ))
      add(k + " " + v);
    for (const sentence of normalized.split(/\n|[!?;]|\.(?!\d)/u)) {
      const words = sentence
        .replace(/\d+(?:\.\d+)?/g, "#")
        .replace(/[^\p{L}#]+/gu, " ")
        .trim()
        .split(/\s+/);
      if (words.length >= 4 && words.join(" ").length >= 20)
        add(words.join(" "));
      if (words.length >= 9) add(words.slice(0, 6).join(" ") + " …");
    }
  }
  return [...owners]
    .filter(([, keys]) => keys.size >= 3)
    .map(([label, keys]) => ({ label, keys: [...keys] }));
}

// Serialize the actual shapes with computed paint. Text width, brand spelling,
// CSS classes and color must not count as geometry differences.
async function measure() {
  await document.fonts.ready;
  const all = (selector) => [...document.querySelectorAll(selector)];
  const visible = (el) =>
    el.getBoundingClientRect().width > 0 &&
    el.getBoundingClientRect().height > 0 &&
    getComputedStyle(el).visibility !== "hidden" &&
    Number(getComputedStyle(el).opacity) > 0;
  const images = all("img");
  const broken = [];
  for (const [i, image] of images.entries()) {
    try {
      await image.decode();
      if (!image.complete || !image.naturalWidth) throw Error();
    } catch {
      broken.push(i);
    }
  }
  function rgba(color) {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }
  const emblems = all("svg.brand-wordmark").map((svg) => {
    const clone = svg.cloneNode(true);
    const vb = svg.viewBox.baseVal;
    const paint = [
      "fill",
      "stroke",
      "stroke-width",
      "opacity",
      "fill-opacity",
      "stroke-opacity",
      "stroke-linecap",
      "stroke-linejoin",
    ];
    const nodes = clone.querySelectorAll("*");
    svg.querySelectorAll("*").forEach((node, i) => {
      const css = getComputedStyle(node);
      for (const attr of paint)
        nodes[i].setAttribute(attr, css.getPropertyValue(attr));
      if (css.display === "none" || css.visibility === "hidden")
        nodes[i].setAttribute("opacity", "0");
    });
    clone.querySelectorAll("text,title,desc").forEach((el) => el.remove());
    clone.setAttribute("viewBox", "0 0 " + vb.height + " " + vb.height);
    clone.setAttribute("width", "64");
    clone.setAttribute("height", "64");
    const whiteBox = [svg, svg.parentElement].some((el) => {
      const [r, g, b, a] = rgba(getComputedStyle(el).backgroundColor);
      return a > 240 && Math.min(r, g, b) >= 242;
    });
    return {
      visible: visible(svg),
      whiteBox,
      position: svg.closest("header")
        ? "header"
        : svg.closest("footer")
          ? "footer"
          : "other",
      source: new XMLSerializer().serializeToString(clone),
    };
  });
  const hero = document.querySelector("main section.hero");
  const h1 = document.querySelector("main h1");
  const header = document.querySelector(".site-header");
  const heroPhoto = [...(hero?.querySelectorAll("img") ?? [])].find(visible);
  const sample = [];
  if (heroPhoto?.naturalWidth) {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(heroPhoto, 0, 0, 100, 64);
    for (const x of [4, 94])
      sample.push([...ctx.getImageData(x, 4, 1, 1).data].slice(0, 3));
  }
  const guide = document.querySelector("#block-guide");
  const style = guide && getComputedStyle(guide);
  const canvas = rgba(getComputedStyle(document.body).backgroundColor);
  const surface = style && rgba(style.backgroundColor);
  const headerStyle = getComputedStyle(header);
  const brandText = header.querySelector(".brand-wordmark text");
  const headerFill = rgba(headerStyle.backgroundColor);
  const alpha = headerFill[3] / 255;
  const menuBase = headerFill
    .slice(0, 3)
    .map((v, i) => Math.round(alpha * v + (1 - alpha) * canvas[i]));
  const hex = (rgb) =>
    "#" +
    rgb
      .slice(0, 3)
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
  const brandColors =
    brandText && visible(brandText)
      ? [hex(rgba(getComputedStyle(brandText).fill)), hex(menuBase)]
      : null;
  const overlay =
    ["absolute", "fixed"].includes(headerStyle.position) &&
    header.getBoundingClientRect().bottom > hero?.getBoundingClientRect().top &&
    rgba(headerStyle.backgroundColor)[3] < 255;
  // Product panels and story wrappers can contain their own sections.
  // Count the underlying sections once, never both wrapper and descendants.
  const blocks = all("main section").filter(
    (el) => visible(el) && !el.querySelector("section"),
  );
  const reading = all("main h1,main h2,main p,main .cta").filter(visible);
  // A clipped page can have scrollWidth == clientWidth. Check visible text
  // bounds independently; a locally scrollable table is a legitimate exception.
  const clipped = reading
    .filter((el) => {
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        return true;
      const { left, right } = el.getBoundingClientRect();
      if (left >= -1 && right <= innerWidth + 1) return false;
      // Native mobile carousels must fit within the viewport, and each
      // paragraph must be reachable by scrolling the rail alone.
      for (
        let rail = el.parentElement;
        rail && rail !== document.body;
        rail = rail.parentElement
      ) {
        if (
          !["auto", "scroll"].includes(getComputedStyle(rail).overflowX) ||
          rail.scrollWidth <= rail.clientWidth
        )
          continue;
        const bounds = rail.getBoundingClientRect();
        if (bounds.left < -1 || bounds.right > innerWidth + 1) return true;
        const origin = rail.scrollLeft;
        rail.scrollTo({
          left: origin + right - bounds.right,
          behavior: "instant",
        });
        const end = el.getBoundingClientRect();
        rail.scrollTo({ left: origin, behavior: "instant" });
        return end.left < bounds.left - 1 || end.right > bounds.right + 1;
      }
      return true;
    })
    .map((el) => el.tagName + "." + el.className)
    .slice(0, 6);
  return {
    width: innerWidth,
    height: document.documentElement.scrollHeight,
    overflow: Math.max(
      0,
      document.documentElement.scrollWidth - innerWidth,
      document.body.scrollWidth - innerWidth,
    ),
    brandColors,
    clipped,
    broken,
    images: images.length,
    shown: images.filter(visible).length,
    primary:
      !!hero?.querySelector(".cta") &&
      visible(hero.querySelector(".cta")) &&
      hero.querySelector(".cta").getBoundingClientRect().bottom <= innerHeight,
    h1: h1 && visible(h1) ? h1.innerText.trim() : "",
    emblems,
    sections: blocks.map((el, i) => [el.id || "section-" + i, el.innerText]),
    hasMedia: !!heroPhoto && visible(heroPhoto),
    hasProduct: !!document.querySelector('main a[href="/collection/detail"]'),
    structure: blocks.map((el) => el.id),
    traits: {
      headerBehavior: overlay ? "transparent-overlay" : "solid",
      heroLayout: [...(hero?.classList ?? [])]
        .find((c) => c.startsWith("composition-hero-"))
        ?.slice(17),
      surfaceStyle: !style
        ? null
        : parseFloat(style.borderTopWidth) > 0
          ? "hairline"
          : parseFloat(style.borderTopLeftRadius) > 0
            ? "soft-card"
            : surface[3] === 0 || String(surface) === String(canvas)
              ? "frameless"
              : "tonal-band",
      canvas,
      sample,
    },
  };
}

const digest = (data) =>
  createHash("sha256").update(data).digest("hex").slice(0, 12);
async function symbol({ source, whiteBox }) {
  const data = await sharp(Buffer.from(source)).ensureAlpha().raw().toBuffer();
  const silhouette = [],
    corners = [0, 0, 0, 0];
  let ink = 0;
  for (let i = 0; i < 64 * 64; i++) {
    const x = i % 64,
      y = Math.floor(i / 64);
    const offset = 4 * i;
    const alpha = data[offset + 3];
    silhouette.push(alpha > 100 ? 1 : 0);
    if (alpha > 100) ink++;
    if (
      (x < 6 || x >= 58) &&
      (y < 6 || y >= 58) &&
      alpha > 240 &&
      Math.min(data[offset], data[offset + 1], data[offset + 2]) > 241
    ) {
      corners[Number(x > 32) + 2 * Number(y > 32)]++;
    }
  }
  return {
    shape: digest(Buffer.from(silhouette)),
    empty: ink < 25,
    white: whiteBox || corners.every((n) => n >= 28),
  };
}
function lighting(sample) {
  if (sample.length !== 2) return "missing";
  const [[r, g, b], [x, y, z]] = sample;
  if (Math.max(r, g, b) < 75) return "cinematic-dark";
  if (r - b > 14) return "nordic-daylight";
  if ((x + y + z) / 3 < 170 && r < 200) return "industrial-crisp";
  if (z - x > 18 && b > 225) return "clinical-bright";
  if (Math.abs(r - b) < 10 && Math.abs(x - z) < 10) return "studio-minimal";
  return "unknown";
}
function fingerprint(data, shape) {
  const { canvas, sample, heroLayout, surfaceStyle, headerBehavior } = data;
  const [r, g, b, a] = canvas;
  assert.equal(a, 255, "Expected an opaque canvas");
  return {
    headerBehavior,
    heroLayout,
    surfaceStyle,
    lightingMood: lighting(sample),
    polarity: 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? "light" : "dark",
    svgGeometry: shape,
  };
}
function compare(a, b) {
  return Object.keys(a).filter((k) => a[k] !== b[k]);
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "application/javascript",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};
async function isolated(browser, files) {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    serviceWorkers: "block",
    acceptDownloads: false,
    deviceScaleFactor: 1,
  });
  const blocked = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname.slice(1);
    const name = path.extname(key)
      ? key
      : (key ? key.replace(/\/$/, "") + "/" : "") + "index.html";
    if (
      url.origin !== "https://bench.invalid" ||
      url.search ||
      !Object.hasOwn(files, name)
    ) {
      blocked.push(url.origin === "https://bench.invalid" ? name : "external");
      return route.abort();
    }
    return route.fulfill({
      body: Buffer.from(files[name]),
      contentType: mime[path.extname(name)] || "application/octet-stream",
    });
  });
  return { context, blocked };
}

// Run matrix
async function audit(browser, brief, code) {
  const { files, snapshot } = await bundle(brief);
  const { context, blocked } = await isolated(browser, files);
  const rows = [],
    errors = [];
  let signature;
  try {
    const page = await context.newPage();
    for (const [index, p] of snapshot.pages.entries()) {
      const warnings = nativeGuard?.(p) ?? [];
      for (const [width, height] of screens) {
        const key = code + "-" + p.type + "-" + width;
        await page.setViewportSize({ width, height });
        const response = await page.goto("https://bench.invalid" + p.path, {
          waitUntil: "load",
        });
        assert.equal(response?.status(), 200, key);
        const d = await page.evaluate(measure);
        const logos = await Promise.all(d.emblems.map(symbol));
        const repeated = repetitions(d.sections);
        const row = {
          key,
          width: d.width,
          height: d.height,
          primary: d.primary,
          overflow: d.overflow,
          clipped: d.clipped,
          images: d.images,
          broken: d.broken.length,
          logos: logos.length,
          brandContrast: d.brandColors ? contrastRatio(...d.brandColors) : 0,
          white: logos.filter((l) => l.white).length,
          repeated: repeated.length + warnings.length,
        };
        rows.push(row);
        const check = (ok, issue) => {
          if (!ok) errors.push({ key, issue });
        };
        check(
          d.width === width &&
            d.h1.toLowerCase() === brief.titles[index].toLowerCase(),
          "unexpected page",
        );
        check(d.primary, "primary action below the fold");
        check(
          d.sections.length >= 3 && d.shown > 0 && d.hasMedia,
          "missing content or hero",
        );
        check(index !== 1 || d.hasProduct, "missing catalogue destination");
        check(
          d.structure.includes(
            [
              "block-guide",
              "collection",
              "block-specification",
              "block-route",
              "block-records",
            ][index],
          ),
          "missing page-specific section",
        );
        check(!row.overflow && !row.clipped.length, "overflow or clipped text");
        check(!row.broken, "broken images");
        check(
          ["header", "footer"].every((slot) =>
            d.emblems.some((e) => e.position === slot && e.visible),
          ) && logos.every((l) => !l.empty && l.shape === logos[0].shape),
          "missing, empty or inconsistent logo",
        );
        check(
          row.brandContrast >= 4.5,
          "low header wordmark contrast " + d.brandColors,
        );
        check(!row.white, "white-backed logo");
        check(!row.repeated, { repeated, warnings });
        if (index === 0 && width === 1440) {
          signature = fingerprint(d.traits, logos[0]?.shape);
          for (const axis of [
            "headerBehavior",
            "heroLayout",
            "surfaceStyle",
            "lightingMood",
          ])
            check(
              signature[axis] === brief[axis],
              axis + " mismatch: " + signature[axis],
            );
          check(
            signature.polarity === (brief.dark ? "dark" : "light"),
            "incorrect background polarity",
          );
        }
        await page.screenshot({
          path: path.join(run, key + ".jpg"),
          type: "jpeg",
          quality: 78,
          fullPage: true,
        });
      }
    }
    if (blocked.length)
      errors.push({
        key: code,
        issue: "unavailable requests",
        blocked: [...new Set(blocked)],
      });
  } finally {
    await context.close();
  }
  return { code, name: brief.name, signature, rows, errors };
}

function totals(rows) {
  const values = Object.fromEntries(
    ["images", "broken", "logos", "white", "repeated"].map((field) => [
      field,
      rows.reduce((n, r) => n + r[field], 0),
    ]),
  );
  return {
    views: rows.length,
    primaryInFold: rows.filter((r) => r.primary).length,
    minBrandContrast: Number(
      Math.min(...rows.map((r) => r.brandContrast)).toFixed(2),
    ),
    maxOverflow: Math.max(...rows.map((r) => r.overflow)),
    ...values,
  };
}

async function main() {
  // Negative controls prevent empty detectors from certifying the matrix.
  const phrase = "Select the correct fitting before final installation.";
  const repeated = [1, 2, 3].map((i) => [
    "section-" + i,
    phrase + "\nPressure " + (i === 1 ? "10.0" : "10") + " bar",
  ]);
  assert.equal(repetitions(repeated).length, 2);
  assert.equal(repetitions(repeated.slice(0, 2)).length, 0);
  if (nativeGuard) {
    const page = {
      blocks: repeated.map(([key, body]) => section(key, "text", "", body)),
    };
    assert(
      nativeGuard(page).some((f) => f.code === "repetition"),
      "S65-C negative control",
    );
  }
  const white = await symbol({
    source:
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="white"/></svg>',
  });
  assert.equal(white.white, true);
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-background-networking", "--disable-component-update"],
  });
  const report = {
    browser: browser.version(),
    modes,
    sites: [],
    pairs: [],
    passed: false,
  };
  console.log("S65-F", modes, "artifacts", path.relative(root, run));
  try {
    for (const [i, b] of briefs.entries()) {
      const site = await audit(browser, b, String.fromCharCode(65 + i));
      report.sites.push(site);
      console.log(
        site.code,
        JSON.stringify(totals(site.rows)),
        "errors",
        site.errors.length,
      );
      if (site.errors.length)
        console.error(JSON.stringify(site.errors.slice(0, 2)));
    }
    for (const [index, a] of report.sites.entries()) {
      for (const b of report.sites.slice(index + 1)) {
        const axes = compare(a.signature, b.signature);
        report.pairs.push({
          pair: a.code + b.code,
          distance: axes.length,
          axes,
        });
      }
    }
    const rows = report.sites.flatMap((s) => s.rows);
    report.totals = totals(rows);
    console.table(
      report.pairs.map(({ pair, distance }) => ({ pair, distance })),
    );
    console.log("Total", JSON.stringify(report.totals));
    assert.equal(report.sites.length, 5);
    assert.equal(report.pairs.length, 10);
    assert.equal(new Set(rows.map((r) => r.key)).size, 100);
    assert(
      report.pairs.every((p) => p.distance >= 3),
      "Insufficient visual differentiation",
    );
    if (nativeArt)
      assert.equal(
        new Set(report.sites.map((s) => s.signature.svgGeometry)).size,
        5,
        "Original vector marks fell back to shared geometry",
      );
    assert(
      report.sites.every((s) => !s.errors.length),
      "Viewport gate failed; see report.json",
    );
    report.passed = true;
  } finally {
    await browser.close();
    await writeFile(
      path.join(run, "report.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
  }
}
await main();
