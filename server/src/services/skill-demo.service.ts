import { ensure } from "../errors";
import {
  compileCreativeDesign,
  type CreativeDesign,
} from "./creative-compiler.service";
import { getShippedSkill, type ShippedSkillId } from "./skill-registry.service";
import {
  renderStaticPage,
  type Snapshot,
  type SnapshotPage,
} from "./static-template.service";

export type DemoPageKey = "home" | "product" | "oem";

export type DemoPageSummary = {
  key: DemoPageKey;
  path: string;
  label: { en: string; zh: string };
};

export type SkillDemoResult = {
  skillId: ShippedSkillId;
  brandName: string;
  pageKey: DemoPageKey;
  path: string;
  creativeHash?: string;
  pages: DemoPageSummary[];
  html: string;
};

type DemoBundle = {
  brandName: string;
  pages: DemoPageSummary[];
  snapshot: Snapshot;
  creativeCss?: string;
  creativeHash?: string;
};

function fref(...ids: string[]) {
  return ids.map((factId) => ({ factId, revision: 1 }));
}

function compileDemoCreative(creative?: CreativeDesign) {
  if (!creative) return { creativeCss: undefined, creativeHash: undefined };
  const compiled = compileCreativeDesign(creative);
  if (!compiled) return { creativeCss: undefined, creativeHash: undefined };
  return { creativeCss: compiled.css, creativeHash: compiled.hash };
}

const demoCache = new Map<ShippedSkillId, DemoBundle>();

function buildFlagshipDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Flagship Home", zh: "旗舰首页" } },
    {
      key: "product",
      path: "/products/kv-3000-ball-valve",
      label: { en: "Product Detail", zh: "产品详情页" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "OEM & Factory", zh: "工厂与 OEM" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "sans" as const,
    palette: "obsidian" as const,
    navigation: "catalogue" as const,
    productLayout: "cards" as const,
    surface: "contrast" as const,
    headerStyle: "editorial" as const,
    radius: "sharp" as const,
    pack: "flagship" as const,
  };

  const homePage: SnapshotPage = {
    id: "demo-flagship-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Keller Flow Systems — Industrial Stainless Valves & Flow Equipment",
    metaDescription:
      "ISO 9001 & PED Module H stainless steel ball, actuated, cryogenic and sanitary valves built for process plants and OEM skid builders.",
    presentation: {
      navigationLabel: "Home",
      headline: "Stainless valves, matched to the line.",
      summary:
        "Ball, actuated, cryogenic and sanitary 316L stainless valves for process plants and OEM skid builders, quoted with CAD drawings and EN 10204 3.1 test scope.",
      primaryActionLabel: "Request a quotation",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Send your line schedule for an engineering quote",
      inquiryLead:
        "Share pressure class, body alloy, and connection standard to receive sizing drawings and factory lead time within 24 hours.",
      visualStyle: "industrial",
      heroLayout: "full-bleed",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "Precision CNC stainless valve assemblies",
        assetId: "hero",
        alt: "CNC-machined 316L stainless steel pneumatic ball valves on dark graphite bench",
      },
      {
        key: "products-grid",
        type: "category-grid",
        heading: "Core valve families built for continuous process duty",
        body: "Four production lines machined in-house with full heat-number traceability, 100% shell hydro-testing, and configurable actuator mounting.",
        items: [
          {
            title: "KV-3000 Three-Piece Ball Valve",
            body: "Full-bore CF8M 316L body, PN63 / Class 600, ISO 5211 direct mount with PTFE or PEEK seats.",
            assetId: "product",
            alt: "KV-3000 three-piece stainless steel ball valve",
            href: "/products/kv-3000-ball-valve",
          },
          {
            title: "KV-5200 Pneumatic Actuated Assembly",
            body: "Rack-and-pinion spring-return actuator pre-calibrated with NAMUR solenoid and limit switch box.",
            assetId: "product",
            alt: "KV-5200 pneumatic actuated stainless valve",
            href: "/products/kv-3000-ball-valve",
          },
          {
            title: "KV-7100 Cryogenic Extended-Bonnet Valve",
            body: "-196°C LNG and industrial gas service with 100% helium seat leakage verification to BS 6364.",
            assetId: "product",
            alt: "KV-7100 cryogenic stainless valve",
            href: "/products/kv-3000-ball-valve",
          },
          {
            title: "KV-900 Sanitary Tri-Clamp Diaphragm Valve",
            body: "Electropolished Ra <= 0.4 um internal finish with FDA 21 CFR 177.2600 EPDM/PTFE diaphragm.",
            assetId: "product",
            alt: "KV-900 sanitary diaphragm valve",
            href: "/products/kv-3000-ball-valve",
          },
        ],
      },
      {
        key: "cert-wall",
        type: "certifications",
        heading: "Third-party pressure & quality certifications",
        body: "Audited annually for European pressure equipment directives, fire-safe API standards, and clean-process metallurgy.",
        items: [
          {
            title: "ISO 9001:2015 Quality System",
            body: "Full incoming PMI alloy verification and serialized CNC routing from investment casting to final crate.",
          },
          {
            title: "PED 2014/68/EU Module H",
            body: "CE-marked pressure assemblies certified for Group 1 hazardous fluids up to DN200.",
          },
          {
            title: "API 607 Fire-Safe Tested",
            body: "Secondary metal-to-metal graphite seating verified under 30-minute burn cycle.",
          },
          {
            title: "EN 10204 3.1 Mill Test Reports",
            body: "Digital heat-lot certificates linked directly to laser-etched body serial numbers.",
          },
        ],
      },
      {
        key: "oem-process",
        type: "process",
        heading: "Built for OEM skid builders and regional distributors",
        body: "Dedicated 5-axis machining cells handle private-label casting marks, custom end connections, and pre-assembled manifold kits with 14–21 day dispatch.",
        items: [
          {
            title: "01 · Engineering & CAD Sign-Off",
            body: "Receive 3D STEP assemblies, torque sizing curves, and alloy PMI plan within 24 hours.",
          },
          {
            title: "02 · 5-Axis CNC Machining",
            body: "38,000 assemblies/year across 14 CNC turning centers operating to +/-0.01 mm concentricity.",
          },
          {
            title: "03 · 100% API 598 Pressure Test",
            body: "Every valve serialized, hydro-tested, and supplied with EN 10204 3.1 test documentation.",
          },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-flagship-product",
    nodeKey: "product",
    path: "/products/kv-3000-ball-valve",
    type: "product",
    productId: "p-kv3000",
    title: "KV-3000 Three-Piece Flanged Ball Valve — Keller Flow Systems",
    metaDescription:
      "Full-bore 316L three-piece ball valve for chemical and process lines, PN63 / Class 600 with ISO 5211 actuator pad.",
    presentation: {
      navigationLabel: "KV-3000 Valve",
      headline: "KV-3000 three-piece ball valve, specified by duty.",
      summary:
        "Swing-out 316L stainless body for in-line seal maintenance, ISO 5211 direct actuator pad, and certified API 607 fire-safe stem packing.",
      primaryActionLabel: "Request datasheet & price",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "pdp-hero",
        type: "image",
        heading: "KV-3000 Studio Assembly",
        assetId: "product",
        alt: "KV-3000 stainless steel ball valve with pneumatic actuator on warm stone plinth",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Engineering & pressure specification matrix",
        table: {
          columns: ["Parameter", "Standard Build", "Optional Configuration"],
          rows: [
            ["Size Range", "DN15 – DN100 (1/2\" – 4\")", "DN125 – DN200 flanged"],
            ["Pressure Rating", "PN63 / ASME Class 300", "ASME Class 600 heavy wall"],
            ["Body Material", "ASTM A351 CF8M (316L)", "Duplex 2205 / Hastelloy C276"],
            ["Seat & Packing", "RTFE / Graphite fire-safe", "PEEK high-temp up to 260°C"],
            ["Mounting Pad", "ISO 5211 direct mount", "Lockable manual lever / NAMUR"],
            ["Testing Standard", "API 598 / EN 12266-1 Rate A", "100% Helium shell & seat test"],
          ],
        },
      },
      {
        key: "pdp-faq",
        type: "faq",
        heading: "Engineering & procurement FAQ",
        faq: [
          {
            question: "Are EN 10204 3.1 material certificates included with every batch?",
            answer:
              "Yes. Every body casting and ball stem carries a laser-marked heat number matched to a signed EN 10204 3.1 mill test report and hydrostatic pressure chart.",
          },
          {
            question: "Can KV-3000 valves be supplied pre-automated and bench-calibrated?",
            answer:
              "We assemble double-acting or spring-return pneumatic actuators, 24VDC NAMUR solenoids, and 4–20 mA smart positioners, cycle-tested 50 times before crating.",
          },
        ],
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-flagship-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "OEM Machining, Testing & Export Fulfillment — Keller Flow Systems",
    metaDescription:
      "Vertical CNC manufacturing, alloy PMI verification, pressure testing bays, and private-label export fulfillment for industrial valve buyers.",
    presentation: {
      navigationLabel: "OEM & Factory",
      headline: "From investment casting to pressure-certified crate.",
      summary:
        "All critical sealing geometry is turned in-house on 5-axis centers, inspected by CMM, and hydro-tested under traceable serial records.",
      primaryActionLabel: "Book a factory video audit",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "oem-hero",
        type: "image",
        heading: "In-house CNC production & assembly",
        assetId: "hero",
        alt: "Industrial stainless valve assemblies in Keller Flow plant",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Verified plant capabilities",
        items: [
          { title: "38,000 / yr", body: "Annual CNC-machined valve assemblies shipped globally" },
          { title: "14 – 21 days", body: "Standard export lead time for catalog & OEM configurations" },
          { title: "100% PMI + Hydro", body: "Spectrometer alloy check and API 598 pressure test per unit" },
          { title: "MOQ 10 units", body: "Low pilot minimum with 7-day air-freight evaluation samples" },
        ],
      },
    ],
  };

  return {
    brandName: "Keller Flow Systems",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-flagship",
        revision: 1,
        name: "Keller Flow Systems",
        templateId: "machinery",
        language: "en",
        storefrontTheme: "flagship-editorial",
        brandColor: "#14242b",
        productIds: ["p-kv3000"],
        buyerProfile: { buyingJourney: "technical-selection", targetBuyers: "Process plants and OEM skid builders" },
        designDirection: { visualStyle: "industrial", density: "balanced", composition },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/kv-3000-ball-valve", type: "product", title: "KV-3000 Ball Valve" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "OEM & Factory" },
          ],
          strategy: {
            navigation: [
              { label: "Valve range", nodeKeys: ["product"] },
              { label: "OEM & Factory", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-kv3000",
          name: "KV-3000 Three-Piece Ball Valve",
          category: "Ball Valves",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "f1", subjectType: "organization", type: "company.certification", value: "ISO 9001:2015 & PED 2014/68/EU Module H", status: "confirmed", revision: 1 },
        { id: "f2", subjectType: "organization", type: "company.capacity", value: "38,000 valve assemblies/year", status: "confirmed", revision: 1 },
        { id: "f3", subjectType: "organization", type: "company.leadTime", value: "14–21 days export dispatch", status: "confirmed", revision: 1 },
        { id: "f4", subjectType: "organization", type: "company.moq", value: "MOQ 10 units · 7-day samples", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/flagship-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/flagship-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
  };
}

function buildPrecisionDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Catalog Home", zh: "工程首页" } },
    {
      key: "product",
      path: "/products/hm-420-linear-actuator",
      label: { en: "Spec Sheet PDP", zh: "技术规格详情" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "Calibration & QA", zh: "精度校准与质检" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "technical" as const,
    palette: "graphite" as const,
    navigation: "catalogue" as const,
    productLayout: "rows" as const,
    surface: "light" as const,
    headerStyle: "classic" as const,
    radius: "sharp" as const,
    pack: "precision" as const,
  };

  const homePage: SnapshotPage = {
    id: "demo-precision-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Hermann Motion Systems — Precision Linear Actuators & CNC Indexing",
    metaDescription:
      "Sub-micron repeatability linear servo actuators, rotary indexing heads, and optical encoders engineered for factory automation.",
    presentation: {
      navigationLabel: "Home",
      headline: "Repeatable motion down to 5 microns.",
      summary:
        "Closed-loop linear servo actuators, 5-axis rotary heads, and EtherCAT encoders engineered for semiconductor, medical, and high-speed packaging machines.",
      primaryActionLabel: "Download CAD & Quote",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Specify load, stroke, and bus protocol",
      inquiryLead:
        "Submit your duty cycle and mounting envelope to receive 3D STEP assemblies and matched drive sizing.",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "compact",
      composition,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "5-Axis CNC rotary & linear servo engineering",
        assetId: "hero",
        alt: "5-axis CNC titanium rotary head and linear servo actuator on slate bench",
      },
      {
        key: "spec-matrix",
        type: "specs",
        heading: "Rapid platform selection table",
        table: {
          columns: ["Series", "Repeatability", "Peak Thrust / Torque", "Protection", "Bus Protocol"],
          rows: [
            ["HM-420 Linear Servo", "±0.005 mm", "12.0 kN continuous", "IP67 sealed", "EtherCAT / CANopen"],
            ["HM-780 Rotary Indexer", "±4 arcsec", "340 Nm peak", "IP65 washdown", "PROFINET / EtherCAT"],
            ["HE-90 Optical Encoder", "23-bit absolute", "12,000 RPM max", "IP67 stainless", "BiSS-C / EnDat 2.2"],
            ["HT-300 Precision Stage", "±0.002 mm", "4.5 kN axial", "ISO Class 5", "EtherCAT CoE"],
          ],
        },
      },
      {
        key: "range",
        type: "category-grid",
        heading: "Standard modular assemblies ready for fast dispatch",
        items: [
          {
            title: "HM-420 Linear Servo Actuator",
            body: "Ground C5 ballscrew, integrated absolute encoder, strokes from 100 mm to 1,200 mm.",
            assetId: "product",
            alt: "HM-420 linear servo actuator",
            href: "/products/hm-420-linear-actuator",
          },
          {
            title: "HM-780 Zero-Backlash Rotary Head",
            body: "Cross-roller bearing output with hydraulic clamping for 5-axis machining cells.",
            assetId: "hero",
            alt: "HM-780 rotary indexing module",
            href: "/products/hm-420-linear-actuator",
          },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-precision-product",
    nodeKey: "product",
    path: "/products/hm-420-linear-actuator",
    type: "product",
    productId: "p-hm420",
    title: "HM-420 Linear Servo Actuator — Hermann Motion Systems",
    presentation: {
      navigationLabel: "HM-420 Actuator",
      headline: "HM-420 closed-loop linear actuator.",
      summary:
        "Precision ground ballscrew drive inside a hard-anodized IP67 billet aluminum housing, verified on laser interferometer prior to dispatch.",
      primaryActionLabel: "Request STEP & price",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "compact",
      composition,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "HM-420 Actuator & Encoder Module",
        assetId: "product",
        alt: "HM-420 machined aluminum linear servo actuator and encoder",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Technical specification sheet",
        table: {
          columns: ["Specification", "HM-420-S (Standard)", "HM-420-H (High Load)"],
          rows: [
            ["Stroke Lengths", "100 / 300 / 500 mm", "500 / 800 / 1,200 mm"],
            ["Positioning Repeatability", "±0.005 mm", "±0.008 mm"],
            ["Max Continuous Force", "6.5 kN", "12.0 kN"],
            ["Max Linear Speed", "1,200 mm/s", "850 mm/s"],
            ["Feedback Resolution", "23-bit multi-turn", "23-bit + external scale"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-precision-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "Laser Calibration & OEM Integration — Hermann Motion Systems",
    presentation: {
      navigationLabel: "Calibration & QA",
      headline: "Every axis ships with its own laser error map.",
      summary:
        "Temperature-controlled assembly rooms, Renishaw laser interferometry, and 48-hour thermal run-in ensure plug-and-play commissioning.",
      primaryActionLabel: "Consult an engineer",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "compact",
      composition,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Metrology & assembly cell",
        assetId: "hero",
        alt: "Precision CNC rotary head and actuator calibration bench",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Quality & delivery benchmarks",
        items: [
          { title: "±0.005 mm", body: "100% Renishaw laser-verified bidirectional repeatability" },
          { title: "12 Days", body: "Prototype custom flange & shaft lead time" },
          { title: "CE + UL + RoHS", body: "Compliant industrial servo & sensor sub-assemblies" },
        ],
      },
    ],
  };

  return {
    brandName: "Hermann Motion Systems",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-precision",
        revision: 1,
        name: "Hermann Motion Systems",
        templateId: "machinery",
        language: "en",
        storefrontTheme: "precision-industrial",
        brandColor: "#1e293b",
        productIds: ["p-hm420"],
        buyerProfile: { buyingJourney: "technical-selection", targetBuyers: "Automation OEM engineers" },
        designDirection: { visualStyle: "industrial", density: "compact", composition },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/hm-420-linear-actuator", type: "product", title: "HM-420 Actuator" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "Calibration & QA" },
          ],
          strategy: {
            navigation: [
              { label: "Actuators", nodeKeys: ["product"] },
              { label: "Calibration & QA", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-hm420",
          name: "HM-420 Linear Servo Actuator",
          category: "Linear Motion",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "p1", subjectType: "organization", type: "company.certification", value: "ISO 9001:2015 & CE / UL Motion", status: "confirmed", revision: 1 },
        { id: "p2", subjectType: "organization", type: "company.leadTime", value: "12 days prototype · 18 days batch", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/precision-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/precision-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
  };
}

function buildAtelierDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Gallery Home", zh: "美学首页" } },
    {
      key: "product",
      path: "/products/sora-oak-lounge",
      label: { en: "Collection Piece", zh: "作品详情页" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "Hospitality OEM", zh: "酒店工程定制" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "editorial" as const,
    palette: "ivory" as const,
    navigation: "catalogue" as const,
    productLayout: "gallery" as const,
    surface: "warm" as const,
    headerStyle: "editorial" as const,
    radius: "subtle" as const,
    pack: "atelier" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Warm Plaster & Smoked Oak Gallery",
    moodSummary:
      "Sunlit linen gallery canvas paired with Cormorant editorial titles, warm bronze accents, and tactile material swatch cards.",
    tokens: {
      bgCanvas: "#F8F5EF",
      bgSurface: "#FFFFFF",
      bgContrast: "#231E19",
      inkPrimary: "#231E19",
      inkSecondary: "#5E5449",
      inkOnContrast: "#F7F3EC",
      accent: "#8C5A2B",
      accentInk: "#FFFFFF",
      hairline: "#E5DDD0",
      displayFont: "cormorant",
      bodyFont: "inter",
      monoFont: "jetbrains-mono",
      radiusPx: 4,
      sectionGapPx: 96,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.025em; font-weight: 500; }
      .swatch-card { border-radius: 6px; border: 1px solid var(--line); background: var(--surface); }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-atelier-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Atelier Nord — Architectural Oak Furniture & Sculptural Lighting",
    metaDescription:
      "FSC-certified solid European white-oak furniture and brushed-brass lighting crafted for boutique hospitality and design-led retail brands.",
    presentation: {
      navigationLabel: "Home",
      headline: "Quiet timber & brass, crafted for hospitality.",
      summary:
        "Small-batch architectural furniture and sculptural lighting produced in kiln-dried European white oak, honed travertine, and hand-brushed solid brass.",
      primaryActionLabel: "Order Sample Box",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Request trade pricing & finish swatches",
      inquiryLead:
        "Share your project schedule or private-label collection brief to receive timber, stone, and textile swatch kits within 5 days.",
      visualStyle: "editorial",
      heroLayout: "full-bleed",
      density: "airy",
      composition,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "Atelier Nord dining & lighting collection",
        assetId: "hero",
        alt: "Sculptural solid white-oak dining table and brushed brass pendant lamp in warm ivory gallery",
      },
      {
        key: "collection",
        type: "category-grid",
        heading: "Signature collections for architects & contract buyers",
        body: "Engineered with traditional mortise-and-tenon joinery and commercial-grade matte lacquer for high-traffic hotels and flagship interiors.",
        items: [
          {
            title: "Sora Solid-Oak Lounge Chair",
            body: "FSC white oak frame paired with Martindale 60,000 oat bouclé upholstery for hospitality lounges.",
            assetId: "product",
            alt: "Sora solid white-oak lounge armchair",
            href: "/products/sora-oak-lounge",
          },
          {
            title: "Vela Travertine & Brass Pendant",
            body: "Hand-turned solid brass canopy and warm 2700K dimmable diffused linen shade, UL/CE certified.",
            assetId: "hero",
            alt: "Vela brushed brass sculptural pendant lamp",
            href: "/products/sora-oak-lounge",
          },
        ],
      },
      {
        key: "material-library",
        type: "material-swatches",
        heading: "Signature tactile finishes & architectural materials",
        body: "Specify kiln-dried white oak stains, honed Roman travertine, and contract-grade Belgian textiles.",
        items: [
          {
            title: "Natural Matte European Oak",
            body: "FSC 100% quarter-sawn timber sealed with zero-VOC matte plant oil.",
            assetId: "product",
            alt: "Natural white oak timber finish",
          },
          {
            title: "Hand-Brushed Solid Brass",
            body: "Unlacquered architectural brass machined in-house that patinates gracefully.",
            assetId: "hero",
            alt: "Brushed solid brass pendant finish",
          },
          {
            title: "Oat Belgian Wool-Linen Bouclé",
            body: "60,000 Martindale commercial wear rating, EN 1021 fire-code compliant.",
          },
          {
            title: "Honed Roman Travertine",
            body: "Sealed architectural stone plinths with micro-chamfered edges.",
          },
        ],
      },
      {
        key: "craft-metrics",
        type: "metrics",
        heading: "Trade & bespoke production standards",
        refs: fref("a1", "a2"),
        items: [
          { title: "100% FSC Timber", body: "Kiln-dried to 8–10% moisture content for climate stability across EU & North America", refs: fref("a1") },
          { title: "5-Day Swatch Kit", body: "12 oak stains, travertine cuts, and bouclé fabrics shipped worldwide", refs: fref("a2") },
          { title: "MOQ 15 Pieces", body: "Flexible contract batch sizes with custom branding & export crating", refs: fref("a2") },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-atelier-product",
    nodeKey: "product",
    path: "/products/sora-oak-lounge",
    type: "product",
    productId: "p-sora",
    title: "Sora Solid-Oak Lounge Chair — Atelier Nord",
    presentation: {
      navigationLabel: "Sora Lounge",
      headline: "Sora solid-oak lounge chair.",
      summary:
        "Sculpted armrests turned from solid European oak, joined without exposed metal hardware and upholstered in contract-grade Belgian bouclé.",
      primaryActionLabel: "Request Trade Sheet",
      primaryActionTarget: "inquiry",
      visualStyle: "editorial",
      heroLayout: "split",
      density: "airy",
      composition,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "Sora Lounge Chair Studio View",
        assetId: "product",
        alt: "Sora handcrafted solid white-oak lounge chair on warm ivory backdrop",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Dimensions, materials & contract testing",
        table: {
          columns: ["Attribute", "Specification"],
          rows: [
            ["Dimensions", "W 740 × D 780 × H 735 mm · Seat H 410 mm"],
            ["Frame Material", "FSC Solid European White Oak (Clear Matte Oil / Smoked)"],
            ["Upholstery", "Belgian Wool-Linen Bouclé · 60,000 Martindale rubs"],
            ["Fire Retardancy", "EN 1021-1/2 & CAL TB 117-2013 compliant foam"],
            ["Lead Time", "28 days from finish confirmation · MOQ 15 units"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-atelier-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "Hospitality & Private-Label Workshop — Atelier Nord",
    presentation: {
      navigationLabel: "Hospitality OEM",
      headline: "From designer sketch to container-ready collection.",
      summary:
        "Our joinery and metalworking studio supports boutique hotels and European furniture labels with CAD shop drawings, pre-production prototypes, and ISTA-3A packaging.",
      primaryActionLabel: "Start Custom Brief",
      primaryActionTarget: "inquiry",
      visualStyle: "editorial",
      heroLayout: "split",
      density: "airy",
      composition,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Gallery craftsmanship & bespoke finishes",
        assetId: "hero",
        alt: "Atelier Nord solid-oak dining table and travertine showroom",
      },
      {
        key: "oem-faq",
        type: "faq",
        heading: "Working with our contract studio",
        faq: [
          {
            question: "Can we supply our own fabric (COM) or custom stain target?",
            answer:
              "Yes. We match Pantone or physical timber samples within 7 working days and process COM/COL textiles with full fire-code documentation.",
          },
        ],
      },
    ],
  };

  return {
    brandName: "Atelier Nord",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-atelier",
        revision: 1,
        name: "Atelier Nord",
        templateId: "furniture",
        language: "en",
        storefrontTheme: "editorial-brand",
        brandColor: "#5c4d3c",
        productIds: ["p-sora"],
        buyerProfile: { buyingJourney: "visual-selection", targetBuyers: "Boutique hospitality and design trade" },
        designDirection: { visualStyle: "editorial", density: "airy", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/sora-oak-lounge", type: "product", title: "Sora Lounge" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "Hospitality OEM" },
          ],
          strategy: {
            navigation: [
              { label: "Collection", nodeKeys: ["product"] },
              { label: "Contract & OEM", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-sora",
          name: "Sora Solid-Oak Lounge Chair",
          category: "Lounge Seating",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "a1", subjectType: "organization", type: "company.certification", value: "FSC 100% Timber & EN 1021", status: "confirmed", revision: 1 },
        { id: "a2", subjectType: "organization", type: "company.leadTime", value: "28 days batch · 5-day swatches", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/atelier-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/atelier-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function buildMonolithDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Monolith Home", zh: "建筑工程首页" } },
    {
      key: "product",
      path: "/products/km-85-facade-system",
      label: { en: "Facade System", zh: "幕墙与石材系统" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "EPC Engineering", zh: "EPC 工程与打样" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "geometric" as const,
    palette: "obsidian" as const,
    navigation: "solutions" as const,
    productLayout: "cards" as const,
    surface: "contrast" as const,
    headerStyle: "minimal" as const,
    radius: "sharp" as const,
    pack: "monolith" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Volcanic Basalt & Raw Architectural Grid",
    moodSummary:
      "Monolithic dark basalt elevations contrasted with architectural concrete paper, razor-sharp hairlines, and muted bronze technical indexes.",
    tokens: {
      bgCanvas: "#F1F0EC",
      bgSurface: "#FFFFFF",
      bgContrast: "#131416",
      inkPrimary: "#131416",
      inkSecondary: "#4D4F54",
      inkOnContrast: "#F3F2EE",
      accent: "#9C6B3B",
      accentInk: "#FFFFFF",
      hairline: "#D7D4CC",
      displayFont: "space-grotesk",
      bodyFont: "inter",
      monoFont: "jetbrains-mono",
      radiusPx: 0,
      sectionGapPx: 92,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.03em; }
      .scenario-card { border-top: 2px solid var(--ink); }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-monolith-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Krag Monolith Facades — Architectural Stone & Curtain-Wall Systems",
    metaDescription:
      "Honed basalt rainscreen cladding, fluted limestone panels, and thermally broken unitized curtain-wall modules engineered for commercial towers.",
    presentation: {
      navigationLabel: "Home",
      headline: "Engineered stone & glass envelopes for landmark facades.",
      summary:
        "Unitized aluminum curtain-wall frames and precision-cut volcanic basalt cladding pre-tested to EN 13830 and ASTM E1105 for global EPC contractors.",
      primaryActionLabel: "Request Stone Samples",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Submit facade elevation or BOQ schedule",
      inquiryLead:
        "Send architectural drawings or performance targets to receive thermal U-value calculations, wind-load checks, and physical stone/extrusion mock-up kits.",
      visualStyle: "architectural",
      heroLayout: "full-bleed",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "Monolithic basalt & curtain-wall architectural pavilion",
        assetId: "hero",
        alt: "Minimalist museum facade clad in honed dark basalt panels and black aluminum curtain wall",
      },
      {
        key: "systems",
        type: "category-grid",
        heading: "Envelope systems built for structural longevity",
        items: [
          {
            title: "KM-85 Unitized Basalt & Glass Module",
            body: "Factory-glazed thermally broken 6063-T6 frame with concealed undercut basalt stone anchors.",
            assetId: "product",
            alt: "KM-85 honed basalt stone and thermally broken aluminum profile",
            href: "/products/km-85-facade-system",
          },
          {
            title: "KM-40 Fluted Limestone Rainscreen",
            body: "CNC-fluted natural stone panels with A1 non-combustible ventilated aluminum sub-frame.",
            assetId: "hero",
            alt: "KM-40 fluted limestone cladding sample",
            href: "/products/km-85-facade-system",
          },
        ],
      },
      {
        key: "epc-scenarios",
        type: "application-scenarios",
        heading: "Landmark typologies engineered with Krag systems",
        items: [
          {
            title: "Cultural & Museum Pavilions",
            body: "Long-span honed basalt facades with concealed drainage channels and shadow-gap reveals.",
            assetId: "hero",
            alt: "Museum basalt facade",
          },
          {
            title: "Commercial High-Rise Towers",
            body: "Floor-to-floor unitized curtain wall engineered for ±25 mm inter-story seismic drift.",
            assetId: "product",
            alt: "Unitized stone and thermal break profile",
          },
        ],
      },
      {
        key: "perf-metrics",
        type: "metrics",
        heading: "Certified envelope performance",
        refs: fref("m1", "m2"),
        items: [
          { title: "0.92 W/m²K", body: "Whole-curtain thermal transmittance Ucw with triple low-iron glazing", refs: fref("m1") },
          { title: "±3.2 kPa", body: "Verified structural wind-load resistance & ±25 mm inter-story seismic drift", refs: fref("m1") },
          { title: "EN 13501 A1", body: "Non-combustible mineral cladding assemblies for high-rise compliance", refs: fref("m1") },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-monolith-product",
    nodeKey: "product",
    path: "/products/km-85-facade-system",
    type: "product",
    productId: "p-km85",
    title: "KM-85 Unitized Basalt & Curtain-Wall Module — Krag Monolith",
    presentation: {
      navigationLabel: "KM-85 System",
      headline: "KM-85 unitized stone & glass curtain wall.",
      summary:
        "Zero exposed fasteners, factory-sealed EPDM pressure-equalized joints, and CNC undercut anchor slots engineered for rapid floor-by-floor crane installation.",
      primaryActionLabel: "Download Revit BIM",
      primaryActionTarget: "inquiry",
      visualStyle: "architectural",
      heroLayout: "split",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "Basalt, Fluted Stone & Thermal Break Profile",
        assetId: "product",
        alt: "Honed basalt slab, fluted stone, and black anodized aluminum facade profile",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Structural & weather testing schedule",
        table: {
          columns: ["Test Criterion", "Standard", "KM-85 Result"],
          rows: [
            ["Air Permeability", "EN 12152 / ASTM E283", "Class AE (600 Pa)"],
            ["Watertightness (Static / Dynamic)", "EN 12154 / ASTM E1105", "Class RE 1200 Pa — Zero leakage"],
            ["Thermal Transmittance (Ucw)", "EN ISO 12631", "0.92 W/m²K (PA66 GF25 break)"],
            ["Acoustic Insulation (Rw)", "EN ISO 10140", "44 dB laminated IGU"],
            ["Stone Panel Thickness", "ASTM C170 / C880", "28 – 35 mm honed basalt"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-monolith-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "EPC Facade Engineering & Mock-Up Testing — Krag Monolith",
    presentation: {
      navigationLabel: "EPC Engineering",
      headline: "From quarry block selection to crane-sequenced delivery.",
      summary:
        "Dedicated facade engineers deliver BIM shop drawings, performance mock-up chamber testing, and floor-sequenced flat-rack containers.",
      primaryActionLabel: "Book EPC Review",
      primaryActionTarget: "inquiry",
      visualStyle: "architectural",
      heroLayout: "split",
      density: "balanced",
      composition,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Architectural basalt facade execution",
        assetId: "hero",
        alt: "Krag Monolith completed basalt and glass facade elevation",
      },
      {
        key: "oem-certs",
        type: "certifications",
        heading: "Compliance & quality assurance",
        refs: fref("m1"),
        items: [
          { title: "EN 13830 CE Marked", body: "Full factory production control audited for European curtain-wall standards.", refs: fref("m1") },
          { title: "CWCT & ASTM E1105 Mock-Up", body: "Full-scale air, water, and structural chamber testing before mass fabrication.", refs: fref("m1") },
        ],
      },
    ],
  };

  return {
    brandName: "Krag Monolith Facades",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-monolith",
        revision: 1,
        name: "Krag Monolith Facades",
        templateId: "construction",
        language: "en",
        storefrontTheme: null,
        brandColor: "#18181b",
        productIds: ["p-km85"],
        buyerProfile: { buyingJourney: "consultation", targetBuyers: "Architects and EPC facade contractors" },
        designDirection: { visualStyle: "architectural", density: "balanced", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/km-85-facade-system", type: "product", title: "KM-85 System" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "EPC Engineering" },
          ],
          strategy: {
            navigation: [
              { label: "Facade Systems", nodeKeys: ["product"] },
              { label: "EPC Engineering", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-km85",
          name: "KM-85 Unitized Basalt & Curtain-Wall Module",
          category: "Curtain Wall",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "m1", subjectType: "organization", type: "company.certification", value: "EN 13830 CE & EN 13501 A1", status: "confirmed", revision: 1 },
        { id: "m2", subjectType: "organization", type: "company.capacity", value: "120,000 m²/yr facade output", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/monolith-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/monolith-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function buildMedtechDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Clinical Home", zh: "医疗首页" } },
    {
      key: "product",
      path: "/products/ax-400-optical-analyzer",
      label: { en: "Diagnostic System", zh: "诊断设备详情" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "ISO 13485 & QA", zh: "洁净车间与法规" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "sans" as const,
    palette: "graphite" as const,
    navigation: "catalogue" as const,
    productLayout: "cards" as const,
    surface: "light" as const,
    headerStyle: "classic" as const,
    radius: "subtle" as const,
    pack: "flagship" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Swiss Cleanroom Alabaster & Surgical Cerulean",
    moodSummary:
      "Zeiss/Leica-grade cleanroom alabaster canvas with deep surgical navy ink, precision cerulean accents, and structured regulatory evidence strips.",
    tokens: {
      bgCanvas: "#F7FAFC",
      bgSurface: "#FFFFFF",
      bgContrast: "#0A1E2F",
      inkPrimary: "#0A1E2F",
      inkSecondary: "#415A6B",
      inkOnContrast: "#F4F8FB",
      accent: "#0069A7",
      accentInk: "#FFFFFF",
      hairline: "#D7E3EC",
      displayFont: "plus-jakarta",
      bodyFont: "inter",
      monoFont: "jetbrains-mono",
      radiusPx: 6,
      sectionGapPx: 88,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.025em; }
      .compliance-item { border-left: 3px solid var(--accent); }
      .bento-card.is-lead { border-color: var(--line); }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-medtech-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Aurelia MedTech — Clinical Optical Diagnostics & IVD Automation",
    metaDescription:
      "ISO 13485 & EU MDR certified optical diagnostic consoles, automated hematology analyzers, and sterile cleanroom OEM sub-assemblies.",
    presentation: {
      navigationLabel: "Home",
      headline: "Clinical optical precision, built for diagnostic confidence.",
      summary:
        "Benchtop IVD imaging consoles, micro-fluidic reagent modules, and IEC 60601 medical sub-assemblies manufactured in ISO Class 7 cleanrooms.",
      primaryActionLabel: "Request Regulatory Dossier",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Request technical file & clinical evaluation unit",
      inquiryLead:
        "Share your target market (EU MDR / FDA 510k) and throughput requirements to receive QMS documentation and sample scheduling within 24 hours.",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "AX-400 Surgical Optical Diagnostic Console",
        assetId: "hero",
        alt: "Precision matte-white and brushed-aluminum surgical optical diagnostic console in bright cleanroom studio",
      },
      {
        key: "reg-strip",
        type: "compliance-strip",
        heading: "Global medical regulatory readiness",
        refs: fref("mt1", "mt2"),
        items: [
          {
            title: "ISO 13485:2016 Certified",
            body: "Full design-history file (DHF) and lot-level component traceability across every shipped unit.",
            refs: fref("mt1"),
          },
          {
            title: "EU MDR 2017/745 & CE",
            body: "Technical documentation structured for Class IIa diagnostic instruments and sterile accessories.",
            refs: fref("mt1"),
          },
          {
            title: "IEC 60601-1 Ed. 3.2",
            body: "Third-party electrical safety and EMC immunity verified for hospital ICU and lab suites.",
            refs: fref("mt1"),
          },
          {
            title: "ISO Class 7 Cleanroom",
            body: "4,200 m² controlled assembly with 100% optical calibration and burn-in logs.",
            refs: fref("mt2"),
          },
        ],
      },
      {
        key: "platform-bento",
        type: "bento-grid",
        heading: "Modular clinical diagnostic platforms",
        body: "Engineered for hospital central laboratories, regional IVD distributors, and private-label medical device partners.",
        items: [
          {
            title: "AX-400 Multi-Spectral Optical Console",
            body: "Dual-wavelength telecentric optics with 0.8 um resolution and sealed antimicrobial aluminum chassis.",
            assetId: "product",
            alt: "AX-400 compact benchtop clinical analyzer",
            href: "/products/ax-400-optical-analyzer",
          },
          {
            title: "Micro-Fluidic Sample Rotor",
            body: "120 tests/hour automated centrifugation with optical meniscus sensing and zero-carryover wash cycle.",
          },
          {
            title: "HL7 / LIS Bidirectional Bridge",
            body: "Encrypted hospital network integration with barcode specimen verification and audit trail export.",
          },
          {
            title: "Sub-Assembly OEM Module",
            body: "Drop-in optical bench and thermal control engine supplied with IEC 62304 software files.",
          },
        ],
      },
      {
        key: "clinical-scenarios",
        type: "application-scenarios",
        heading: "Clinical environments served worldwide",
        items: [
          {
            title: "Hospital Central Diagnostics",
            body: "24/7 continuous-duty benchtop instruments engineered for sub-60-second STAT turnaround.",
            assetId: "product",
            alt: "Clinical laboratory analyzer module",
          },
          {
            title: "Surgical & Endoscopy Suites",
            body: "Fanless IPX2-sealed visualization consoles designed for sterile OR booms and carts.",
            assetId: "hero",
            alt: "Surgical optical console",
          },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-medtech-product",
    nodeKey: "product",
    path: "/products/ax-400-optical-analyzer",
    type: "product",
    productId: "p-ax400",
    title: "AX-400 Optical Diagnostic Analyzer — Aurelia MedTech",
    presentation: {
      navigationLabel: "AX-400 Analyzer",
      headline: "AX-400 benchtop optical analyzer.",
      summary:
        "Telecentric multi-spectral detection paired with ISO Class 7 micro-fluidic precision, validated to CV < 1.2% across 120 samples per hour.",
      primaryActionLabel: "Download Clinical Datasheet",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "AX-400 Clinical Benchtop Unit",
        assetId: "product",
        alt: "AX-400 clinical diagnostic analyzer on cleanroom alabaster surface",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Clinical & electrical performance specification",
        table: {
          columns: ["Parameter", "AX-400 Standard", "Compliance / Validation"],
          rows: [
            ["Throughput", "120 tests / hour (STAT < 45 s)", "CLSI EP05 precision protocol"],
            ["Optical Resolution", "0.8 um multi-spectral CMOS", "NIST-traceable calibration target"],
            ["Precision (CV)", "< 1.2% intra-run repeatability", "100% factory optical certificate"],
            ["Electrical Safety", "100–240 VAC · 2× MOPP isolation", "IEC 60601-1 / IEC 60601-1-2"],
            ["Enclosure & Hygiene", "Anodized 6061 + antimicrobial coat", "IPX2 wipe-down resistant"],
          ],
        },
      },
      {
        key: "pdp-faq",
        type: "faq",
        heading: "Regulatory & distribution FAQ",
        faq: [
          {
            question: "Do you provide full EU MDR and FDA 510(k) supporting test reports?",
            answer:
              "Yes. Every distributor and OEM partner receives access to our audited ISO 13485 DHF summary, IEC 60601-1 CB scheme test certificates, and biocompatibility reports.",
          },
        ],
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-medtech-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "ISO 13485 Cleanroom Manufacturing & OEM — Aurelia MedTech",
    presentation: {
      navigationLabel: "ISO 13485 & QA",
      headline: "Cleanroom engineering with full regulatory traceability.",
      summary:
        "From optical bench prototyping to validated ISO Class 7 volume production, every instrument ships with serialized calibration and risk-management records.",
      primaryActionLabel: "Schedule QMS Audit",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "ISO Class 7 Optical Assembly",
        assetId: "hero",
        alt: "Aurelia MedTech surgical optical console cleanroom assembly",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Audited cleanroom capacity & lead times",
        refs: fref("mt1", "mt2"),
        items: [
          { title: "ISO Class 7", body: "4,200 m² validated cleanroom assembly and optical testing bays", refs: fref("mt2") },
          { title: "ISO 13485:2016", body: "Notified-body audited QMS covering design, assembly, and service", refs: fref("mt1") },
          { title: "21-Day Pilot", body: "Rapid evaluation prototypes with IEC 60601 pre-compliance report", refs: fref("mt2") },
        ],
      },
    ],
  };

  return {
    brandName: "Aurelia MedTech",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-medtech",
        revision: 1,
        name: "Aurelia MedTech",
        templateId: "machinery",
        language: "en",
        storefrontTheme: null,
        brandColor: "#0069a7",
        productIds: ["p-ax400"],
        buyerProfile: { buyingJourney: "technical-selection", targetBuyers: "Hospital distributors & IVD OEMs" },
        designDirection: { visualStyle: "industrial", density: "balanced", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/ax-400-optical-analyzer", type: "product", title: "AX-400 Analyzer" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "ISO 13485 & QA" },
          ],
          strategy: {
            navigation: [
              { label: "Diagnostics", nodeKeys: ["product"] },
              { label: "ISO 13485 & QA", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-ax400",
          name: "AX-400 Optical Diagnostic Analyzer",
          category: "IVD Systems",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "mt1", subjectType: "organization", type: "company.certification", value: "ISO 13485:2016 · EU MDR · IEC 60601-1", status: "confirmed", revision: 1 },
        { id: "mt2", subjectType: "organization", type: "company.capacity", value: "4,200 m² ISO Class 7 cleanroom · 21-day pilot", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/medtech-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/medtech-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function buildEnergyDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Utility BESS Home", zh: "储能旗舰首页" } },
    {
      key: "product",
      path: "/products/hg-5000-liquid-bess",
      label: { en: "BESS Container", zh: "液冷储能系统" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "GWh Factory & EPC", zh: "GWh 产线与 EPC" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "sans" as const,
    palette: "obsidian" as const,
    navigation: "solutions" as const,
    productLayout: "cards" as const,
    surface: "contrast" as const,
    headerStyle: "editorial" as const,
    radius: "sharp" as const,
    pack: "flagship" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Twilight Grid Slate & Emerald Signal",
    moodSummary:
      "Utility-scale architectural twilight obsidian hero balanced with crisp daylight grid sections, emerald grid-sync accents, and high-contrast safety badges.",
    tokens: {
      bgCanvas: "#F4F6F5",
      bgSurface: "#FFFFFF",
      bgContrast: "#0B1618",
      inkPrimary: "#0D1A1C",
      inkSecondary: "#3E5255",
      inkOnContrast: "#F2F7F5",
      accent: "#0D7A5F",
      accentInk: "#FFFFFF",
      hairline: "#D3DFDB",
      displayFont: "space-grotesk",
      bodyFont: "inter",
      monoFont: "jetbrains-mono",
      radiusPx: 4,
      sectionGapPx: 92,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.03em; }
      .compliance-badge { background: var(--accent); color: var(--accent-ink); }
      .bento-card.is-lead { border-top: 3px solid var(--accent); }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-energy-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Helios Grid Energy — Utility Liquid-Cooled BESS & Commercial Hybrid Storage",
    metaDescription:
      "UL 9540A & IEC 62619 certified 5 MWh liquid-cooled battery energy storage containers and 261 kWh C&I hybrid cabinets for global EPCs.",
    presentation: {
      navigationLabel: "Home",
      headline: "Grid-scale storage, engineered for 20-year bankability.",
      summary:
        "5.015 MWh liquid-cooled LFP battery containers and C&I hybrid power cabinets engineered to UL 9540A, IEC 62619, and IEEE 1547 for utility EPCs.",
      primaryActionLabel: "Request EPC Proposal",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Send your project MW / MWh profile for bankable sizing",
      inquiryLead:
        "Share grid voltage, C-rate, and ambient temperature envelope to receive single-line diagrams, UL 9540A summary, and CIF delivery schedule.",
      visualStyle: "industrial",
      heroLayout: "full-bleed",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "Helios 5 MWh Modular Utility BESS Array",
        assetId: "hero",
        alt: "Sleek white and dark-anodized modular utility BESS battery storage containers at twilight",
      },
      {
        key: "energy-bento",
        type: "bento-grid",
        heading: "Storage architectures from C&I rooftop to 500 MWh substations",
        items: [
          {
            title: "HG-5000 Liquid-Cooled 20-ft Container",
            body: "5.015 MWh LFP block with ≤ 2.5°C cell delta-T, IP55 anti-corrosion enclosure, and C5-M coastal protection.",
            assetId: "product",
            alt: "Commercial hybrid solar inverter and stacked battery cabinet",
            href: "/products/hg-5000-liquid-bess",
          },
          {
            title: "HG-261 C&I All-in-One Cabinet",
            body: "125 kW PCS + 261 kWh liquid-cooled battery with black-start microgrid transfer in < 10 ms.",
          },
          {
            title: "Three-Tier Thermal Safety",
            body: "Cell-level pressure relief, pack-level aerosol suppression, and combustible gas venting verified to UL 9540A.",
          },
          {
            title: "Grid-Forming EMS Telemetry",
            body: "Modbus TCP / IEC 61850 SCADA integration for frequency regulation and peak-tariff arbitrage.",
          },
        ],
      },
      {
        key: "grid-compliance",
        type: "compliance-strip",
        heading: "Bankable international safety & grid certifications",
        refs: fref("eg1", "eg2"),
        items: [
          { title: "UL 9540A & UL 9540", body: "Zero thermal propagation across unit-level fire tests for North American permitting.", refs: fref("eg1") },
          { title: "IEC 62619 & UN 38.3", body: "Certified industrial lithium-iron-phosphate packs cleared for ocean & rail transit.", refs: fref("eg1") },
          { title: "IEEE 1547 / VDE-AR-N 4110", body: "Low-voltage ride-through and reactive power support for EU & US utilities.", refs: fref("eg1") },
          { title: "6 GWh / Year Automated Line", body: "Automated laser-welded module lines with 100% OCV/IR grading.", refs: fref("eg2") },
        ],
      },
      {
        key: "grid-scenarios",
        type: "application-scenarios",
        heading: "Deployment architectures proven in harsh climates",
        items: [
          {
            title: "Utility Solar + Storage Substations",
            body: "DC-coupled and AC-coupled blocks operating from -30°C to +55°C without derating.",
            assetId: "hero",
            alt: "Utility BESS container field",
          },
          {
            title: "Industrial Parks & EV Charging Hubs",
            body: "Peak shaving and transformer capacity deferral with pre-commissioned C&I cabinets.",
            assetId: "product",
            alt: "Commercial hybrid inverter and battery cabinet",
          },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-energy-product",
    nodeKey: "product",
    path: "/products/hg-5000-liquid-bess",
    type: "product",
    productId: "p-hg5000",
    title: "HG-5000 5 MWh Liquid-Cooled BESS Container — Helios Grid Energy",
    presentation: {
      navigationLabel: "HG-5000 BESS",
      headline: "HG-5000 5.015 MWh liquid-cooled BESS.",
      summary:
        "High-density 314 Ah LFP architecture in a standard 20-ft HC ISO footprint, engineered for 8,000+ cycles at 0.5P with minimal auxiliary consumption.",
      primaryActionLabel: "Download SLD & Datasheet",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "Helios Hybrid & Liquid-Cooled Storage Cabinet",
        assetId: "product",
        alt: "Helios commercial hybrid solar inverter and battery storage system",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Electrical, thermal & mechanical specification",
        table: {
          columns: ["Parameter", "HG-5000 Utility Block", "HG-261 C&I Cabinet"],
          rows: [
            ["Nominal Energy", "5,015 kWh (314 Ah LFP)", "261 kWh (liquid-cooled)"],
            ["System Voltage", "1,331.2 VDC (1,164–1,497 V)", "832 VDC / 400 VAC 3-phase"],
            ["Round-Trip Efficiency", "≥ 93.5% DC-DC", "≥ 89.2% AC-AC integrated"],
            ["Cycle Life (80% SOH)", "8,000 cycles @ 0.5P, 25°C", "6,500 cycles @ 0.5P"],
            ["Enclosure Protection", "IP55 · C5-M anti-corrosion", "IP55 · < 65 dB @ 1 m"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-energy-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "6 GWh Automated PACK Line & EPC Support — Helios Grid Energy",
    presentation: {
      navigationLabel: "GWh Factory",
      headline: "Automated PACK assembly to FAT-witnessed port dispatch.",
      summary:
        "Full cell-to-container integration with robotic busbar welding, dielectric withstand checks, and remote FAT commissioning for global EPC partners.",
      primaryActionLabel: "Book Factory FAT",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Utility-scale container array",
        assetId: "hero",
        alt: "Helios Grid modular utility BESS array at dusk",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Verified manufacturing & bankability metrics",
        refs: fref("eg1", "eg2"),
        items: [
          { title: "6 GWh / Year", body: "Automated module & container integration capacity", refs: fref("eg2") },
          { title: "UL 9540A Passed", body: "Complete fire-propagation dossier ready for AHJ approval", refs: fref("eg1") },
          { title: "10-Year Warranty", body: "Backed by performance availability guarantee and global spare hubs", refs: fref("eg2") },
        ],
      },
    ],
  };

  return {
    brandName: "Helios Grid Energy",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-energy",
        revision: 1,
        name: "Helios Grid Energy",
        templateId: "machinery",
        language: "en",
        storefrontTheme: null,
        brandColor: "#0d7a5f",
        productIds: ["p-hg5000"],
        buyerProfile: { buyingJourney: "consultation", targetBuyers: "Utility EPCs and C&I energy developers" },
        designDirection: { visualStyle: "industrial", density: "balanced", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/hg-5000-liquid-bess", type: "product", title: "HG-5000 BESS" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "GWh Factory" },
          ],
          strategy: {
            navigation: [
              { label: "BESS Systems", nodeKeys: ["product"] },
              { label: "GWh Factory", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-hg5000",
          name: "HG-5000 Liquid-Cooled BESS Container",
          category: "Utility Storage",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "eg1", subjectType: "organization", type: "company.certification", value: "UL 9540A · IEC 62619 · IEEE 1547", status: "confirmed", revision: 1 },
        { id: "eg2", subjectType: "organization", type: "company.capacity", value: "6 GWh/yr automated line · 10-yr warranty", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/energy-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/energy-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function buildConsumerDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Flagship Launch", zh: "旗舰发布首页" } },
    {
      key: "product",
      path: "/products/fo-64-precision-grinder",
      label: { en: "Hardware Story", zh: "硬件精工详情" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "ID & ODM Lab", zh: "工业设计与 ODM" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "geometric" as const,
    palette: "ivory" as const,
    navigation: "catalogue" as const,
    productLayout: "gallery" as const,
    surface: "warm" as const,
    headerStyle: "editorial" as const,
    radius: "subtle" as const,
    pack: "atelier" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Braun Concrete, Anodized Bead-Blast & Signal Burnt Orange",
    moodSummary:
      "Tactile Dieter Rams industrial-design canvas pairing warm stone concrete surfaces, razor-sharp Space Grotesk display type, and a disciplined burnt-orange hardware dial accent.",
    tokens: {
      bgCanvas: "#F4F3EF",
      bgSurface: "#FFFFFF",
      bgContrast: "#151514",
      inkPrimary: "#151514",
      inkSecondary: "#54524C",
      inkOnContrast: "#F6F5F1",
      accent: "#C2460E",
      accentInk: "#FFFFFF",
      hairline: "#E1DED6",
      displayFont: "space-grotesk",
      bodyFont: "plus-jakarta",
      monoFont: "jetbrains-mono",
      radiusPx: 10,
      sectionGapPx: 96,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.035em; font-weight: 600; }
      .bento-card { border-radius: 12px; }
      .swatch-card { border-radius: 10px; }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-consumer-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Forma Objects — Precision Anodized Espresso & Acoustic Desktop Hardware",
    metaDescription:
      "CNC-milled 6061 aluminum coffee grinders and tactile desktop audio controllers engineered for global retail buyers and design-led ODM brands.",
    presentation: {
      navigationLabel: "Home",
      headline: "Honest aluminum hardware, milled to feel permanent.",
      summary:
        "Single-dose flat-burr coffee grinders and knurled acoustic controllers machined from solid 6061 billet aluminum for specialty retail and private-label ODM.",
      primaryActionLabel: "Request Retail Lookbook",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Order distributor demo kit or start an ODM brief",
      inquiryLead:
        "Share your retail channels or bespoke industrial-design concept to receive anodized finish samples, CE/FCC certs, and landed FOB pricing.",
      visualStyle: "editorial",
      heroLayout: "full-bleed",
      density: "airy",
      composition,
      creative,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "FO-64 CNC Grinder & Rotary Desktop Controller",
        assetId: "hero",
        alt: "Minimalist brushed anodized aluminum espresso grinder and rotary audio dial on warm architectural concrete",
      },
      {
        key: "craft-bento",
        type: "bento-grid",
        heading: "Engineered from the inside out",
        body: "Zero painted plastic shells — every visible surface is bead-blasted billet aluminum, precision-knurled brass, or medical-grade silicone.",
        items: [
          {
            title: "FO-64 Flat-Burr Espresso Grinder",
            body: "DLC-coated 64 mm steel burrs aligned to 8 microns with magnetic catch cup and 0.1 g retention.",
            assetId: "product",
            alt: "Macro detail of bead-blasted aluminum hardware and anodized dial",
            href: "/products/fo-64-precision-grinder",
          },
          {
            title: "Whisper 48 dB Brushless Drive",
            body: "Variable 600–1,400 RPM closed-loop torque control tuned for light-roast clarity.",
          },
          {
            title: "Knurled Detent Dial",
            body: "Optical encoder knob machined from solid billet with 120 micro-steps per revolution.",
          },
          {
            title: "Drop-Ready Gift Packaging",
            body: "Molded-pulp plastic-free retail box passing ISTA-3A global courier drop tests.",
          },
        ],
      },
      {
        key: "cmf-swatches",
        type: "material-swatches",
        heading: "CMF finish library for retail & co-branded editions",
        items: [
          {
            title: "Raw Bead-Blasted 6061-T6",
            body: "180-grit glass-bead matte texture with clear Type-II protective anodization.",
            assetId: "product",
            alt: "Bead-blasted silver aluminum finish",
          },
          {
            title: "Obsidian Matte Anodize",
            body: "Deep architectural charcoal oxide finish resistant to fingerprints and UV fade.",
          },
          {
            title: "Signal Burnt-Orange Accent",
            body: "CNC-chamfered indicator ring in signature anodized industrial orange.",
          },
          {
            title: "High-Density Natural Cork",
            body: "Acoustic-damping anti-slip base pad bonded cleanly into the lower chassis.",
          },
        ],
      },
      {
        key: "retail-compliance",
        type: "compliance-strip",
        heading: "Retail-ready certifications across US, EU & JP",
        refs: fref("cf1", "cf2"),
        items: [
          { title: "UL / ETL & CE LVD", body: "Dual-voltage 110V and 230V SKUs pre-certified for North America & Europe.", refs: fref("cf1") },
          { title: "FCC & RoHS / REACH", body: "Low-EMI brushless controllers with food-contact FDA/LFGB grind path.", refs: fref("cf1") },
          { title: "MOQ 200 Units ODM", body: "Custom Pantone anodizing and laser-etched brand marks in 35 days.", refs: fref("cf2") },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-consumer-product",
    nodeKey: "product",
    path: "/products/fo-64-precision-grinder",
    type: "product",
    productId: "p-fo64",
    title: "FO-64 Single-Dose Flat-Burr Grinder — Forma Objects",
    presentation: {
      navigationLabel: "FO-64 Grinder",
      headline: "FO-64 flat-burr precision in solid billet.",
      summary:
        "CNC-machined unibody 6061 aluminum enclosure housing 64 mm DLC flat burrs, magnetic alignment, and whisper-quiet variable RPM control.",
      primaryActionLabel: "Request Distributor Quote",
      primaryActionTarget: "inquiry",
      visualStyle: "editorial",
      heroLayout: "split",
      density: "airy",
      composition,
      creative,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "FO-64 Anodized Aluminum Detail",
        assetId: "product",
        alt: "Close-up of CNC anodized aluminum chassis and precision dial",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Hardware & packaging specification",
        table: {
          columns: ["Specification", "FO-64 Standard Retail", "ODM Custom Options"],
          rows: [
            ["Chassis", "CNC Unibody 6061-T6 Aluminum", "Custom anodize & laser logo"],
            ["Burr Geometry", "64 mm DLC-coated flat steel", "SSP cast / high-uniformity burrs"],
            ["Motor & Noise", "300W Brushless DC · 48 dB", "110V US / 230V EU / 100V JP"],
            ["Retention", "< 0.1 g single-dose", "Integrated ionizer chute"],
            ["Compliance", "ETL · CE · FCC · LFGB · RoHS", "PSE & KC regional filings"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-consumer-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "Industrial Design, CMF & Boutique ODM — Forma Objects",
    presentation: {
      navigationLabel: "ID & ODM Lab",
      headline: "CNC prototyping to global crowdfunding & retail scale.",
      summary:
        "In-house industrial designers, 5-axis CNC anodizing partners, and acoustic testing labs help hardware brands ship flagship-grade products without multi-year delays.",
      primaryActionLabel: "Start ODM Review",
      primaryActionTarget: "inquiry",
      visualStyle: "editorial",
      heroLayout: "split",
      density: "airy",
      composition,
      creative,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Forma Objects hardware studio",
        assetId: "hero",
        alt: "Forma Objects precision aluminum coffee and audio devices",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Boutique hardware manufacturing metrics",
        refs: fref("cf1", "cf2"),
        items: [
          { title: "MOQ 200 Units", body: "Low-volume pilot batches for specialty retail and launch drops", refs: fref("cf2") },
          { title: "35-Day Tooling", body: "CNC-first enclosures minimize injection mold lead times", refs: fref("cf2") },
          { title: "ETL / CE / FCC", body: "Pre-certified power modules accelerate multi-region retail entry", refs: fref("cf1") },
        ],
      },
    ],
  };

  return {
    brandName: "Forma Objects",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-consumer",
        revision: 1,
        name: "Forma Objects",
        templateId: "furniture",
        language: "en",
        storefrontTheme: null,
        brandColor: "#c2460e",
        productIds: ["p-fo64"],
        buyerProfile: { buyingJourney: "visual-selection", targetBuyers: "Specialty retail buyers & DTC hardware ODM brands" },
        designDirection: { visualStyle: "editorial", density: "airy", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/fo-64-precision-grinder", type: "product", title: "FO-64 Grinder" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "ID & ODM Lab" },
          ],
          strategy: {
            navigation: [
              { label: "Objects", nodeKeys: ["product"] },
              { label: "ID & ODM", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-fo64",
          name: "FO-64 Flat-Burr Espresso Grinder",
          category: "Desktop Hardware",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "cf1", subjectType: "organization", type: "company.certification", value: "ETL · CE · FCC · RoHS · LFGB", status: "confirmed", revision: 1 },
        { id: "cf2", subjectType: "organization", type: "company.moq", value: "MOQ 200 units · 35-day custom CMF", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/consumer-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/consumer-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function buildAutoDemo(): DemoBundle {
  const pagesMeta: DemoPageSummary[] = [
    { key: "home", path: "/", label: { en: "Tier-1 OEM Home", zh: "汽配旗舰首页" } },
    {
      key: "product",
      path: "/products/kr-600-monoblock-caliper",
      label: { en: "Forged Component", zh: "锻造总成详情" },
    },
    {
      key: "oem",
      path: "/oem-manufacturing",
      label: { en: "IATF & PPAP", zh: "IATF 产线与 PPAP" },
    },
  ];

  const composition = {
    version: "v1" as const,
    typography: "sans" as const,
    palette: "obsidian" as const,
    navigation: "catalogue" as const,
    productLayout: "cards" as const,
    surface: "contrast" as const,
    headerStyle: "editorial" as const,
    radius: "sharp" as const,
    pack: "precision" as const,
  };

  const creative: CreativeDesign = {
    version: "creative-v1",
    conceptName: "Motorsport Carbon Slate & Caliper Crimson",
    moodSummary:
      "High-velocity motorsport engineering identity pairing forged dark carbon hero drama with Barlow Condensed technical headlines and disciplined caliper-red callouts.",
    tokens: {
      bgCanvas: "#F3F4F6",
      bgSurface: "#FFFFFF",
      bgContrast: "#0D1117",
      inkPrimary: "#0F141B",
      inkSecondary: "#45505F",
      inkOnContrast: "#F3F5F8",
      accent: "#C42525",
      accentInk: "#FFFFFF",
      hairline: "#D5DBE3",
      displayFont: "barlow-condensed",
      bodyFont: "barlow",
      monoFont: "jetbrains-mono",
      radiusPx: 2,
      sectionGapPx: 84,
    },
    bespokeCss: `
      .b2b-hero h1 { letter-spacing: -0.015em; text-transform: uppercase; }
      .compliance-item { border-top: 2px solid var(--accent); }
      .bento-index { color: var(--accent); }
    `,
  };

  const homePage: SnapshotPage = {
    id: "demo-auto-home",
    nodeKey: "home",
    path: "/",
    type: "home",
    title: "Kronos Drivetrain — IATF 16949 Forged EV Powertrain & Chassis Assemblies",
    metaDescription:
      "IATF 16949 Tier-1 forged aluminum brake calipers, EV helical reduction gears, and CNC liquid-cooled stator housings with full PPAP Level 3.",
    presentation: {
      navigationLabel: "Home",
      headline: "Forged billet precision for 800V EV & motorsport chassis.",
      summary:
        "Monoblock 6-piston brake calipers, precision-ground EV helical gears, and 5-axis forged 7075 suspension arms delivered with full IATF 16949 & PPAP Level 3 packages.",
      primaryActionLabel: "Submit RFQ & 3D STEP",
      primaryActionTarget: "inquiry",
      inquiryHeading: "Upload drawings or target annual volume for Tier-1 RFQ",
      inquiryLead:
        "Provide 3D CAD, alloy spec, and GD&T callouts to receive DFM feedback, forging tooling schedule, and PPAP sample timeline within 48 hours.",
      visualStyle: "industrial",
      heroLayout: "full-bleed",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "hero-media",
        type: "image",
        heading: "Forged Billet Caliper & EV Helical Gear Assembly",
        assetId: "hero",
        alt: "Precision CNC forged billet aluminum 6-piston brake caliper, carbon-ceramic rotor, and EV helical gear shaft on dark carbon bench",
      },
      {
        key: "iatf-strip",
        type: "compliance-strip",
        heading: "Automotive Tier-1 quality & launch readiness",
        refs: fref("au1", "au2"),
        items: [
          { title: "IATF 16949:2016 Certified", body: "Audited automotive QMS from raw billet ultrasonic check to laser-etched VIN-lot packing.", refs: fref("au1") },
          { title: "Full PPAP Level 3", body: "Control plans, PFMEA, MSA, and CpK ≥ 1.67 capability studies delivered with every launch.", refs: fref("au1") },
          { title: "100% Zeiss CMM & Gear Scan", body: "DIN Class 5 involute profile inspection and helium leak testing on cooling jackets.", refs: fref("au2") },
          { title: "15-Day Soft-Tool Prototype", body: "Rapid 5-axis billet samples for dynamometer and winter chassis validation.", refs: fref("au2") },
        ],
      },
      {
        key: "auto-bento",
        type: "bento-grid",
        heading: "Core EV powertrain & performance chassis programs",
        items: [
          {
            title: "KR-600 Forged 6-Piston Monoblock Caliper",
            body: "6082-T6 forged monoblock body with titanium thermal pistons, 32% lighter than cast iron equivalents.",
            assetId: "product",
            alt: "CNC-machined forged aluminum EV stator housing and suspension arm",
            href: "/products/kr-600-monoblock-caliper",
          },
          {
            title: "EV 20,000 RPM Helical Reduction Gear",
            body: "20MnCr5 case-hardened HRC 60–62 precision ground to DIN Class 5 low-NVH profile.",
          },
          {
            title: "Liquid-Cooled E-Axle Stator Housing",
            body: "Thin-wall die-cast + 5-axis finish machined jacket, 100% helium leak checked at 3.5 bar.",
          },
          {
            title: "Forged 7075-T6 Control Arm",
            body: "Closed-die forged double-wishbone links verified to 1,000,000-cycle fatigue bench tests.",
          },
        ],
      },
      {
        key: "auto-scenarios",
        type: "application-scenarios",
        heading: "Vehicle programs engineered for serial scale",
        items: [
          {
            title: "800V Electric Drive Axles",
            body: "Low-NVH gears and thermally efficient aluminum motor housings for high-RPM e-drive platforms.",
            assetId: "product",
            alt: "EV motor housing and suspension assembly",
          },
          {
            title: "Performance OEM & Track Aftermarket",
            body: "Lightweight unsprung-mass braking and forged suspension upgrades built for endurance heat.",
            assetId: "hero",
            alt: "Forged billet brake caliper and rotor",
          },
        ],
      },
    ],
  };

  const productPage: SnapshotPage = {
    id: "demo-auto-product",
    nodeKey: "product",
    path: "/products/kr-600-monoblock-caliper",
    type: "product",
    productId: "p-kr600",
    title: "KR-600 Forged 6-Piston Monoblock Caliper — Kronos Drivetrain",
    presentation: {
      navigationLabel: "KR-600 Caliper",
      headline: "KR-600 forged monoblock caliper.",
      summary:
        "Closed-die forged 6082-T6 aluminum monoblock machined in a single 5-axis setup for ultra-stiff pedal response and 2.85 kg unsprung weight.",
      primaryActionLabel: "Request PPAP & Quote",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "pdp-media",
        type: "image",
        heading: "Forged Aluminum EV & Chassis Hardware",
        assetId: "product",
        alt: "Forged aluminum EV motor housing and precision suspension assembly",
      },
      {
        key: "pdp-specs",
        type: "specs",
        heading: "Metallurgical & dimensional tolerances",
        table: {
          columns: ["Specification", "KR-600 Monoblock", "Verification Standard"],
          rows: [
            ["Alloy & Temper", "Forged EN AW-6082-T6 / 7075", "100% Ultrasonic + Spectrometer"],
            ["Bore Concentricity", "±0.005 mm single-setup 5-axis", "Zeiss Contura CMM CpK ≥ 1.67"],
            ["Pressure Proof Test", "220 bar hydraulic proof", "100% end-of-line automated bench"],
            ["Surface Treatment", "Hard Anodize Type III (45 um)", "ASTM B117 1,000-hr salt spray"],
            ["Launch Package", "APQP / PPAP Level 3 + IMDS", "IATF 16949:2016"],
          ],
        },
      },
    ],
  };

  const oemPage: SnapshotPage = {
    id: "demo-auto-oem",
    nodeKey: "oem",
    path: "/oem-manufacturing",
    type: "solution",
    title: "IATF 16949 Forging, 5-Axis CNC & PPAP Launch — Kronos Drivetrain",
    presentation: {
      navigationLabel: "IATF & PPAP",
      headline: "Vertical forging, 5-axis machining & zero-PPM dispatch.",
      summary:
        "3,000-ton hydraulic forging presses, automated palletized 5-axis CNC cells, and dedicated metrology labs supporting 250,000+ automotive assemblies annually.",
      primaryActionLabel: "Book Tier-1 Audit",
      primaryActionTarget: "inquiry",
      visualStyle: "industrial",
      heroLayout: "split",
      density: "balanced",
      composition,
      creative,
    },
    blocks: [
      {
        key: "oem-media",
        type: "image",
        heading: "Forged drivetrain & brake assemblies",
        assetId: "hero",
        alt: "Kronos forged brake caliper and EV helical gear assembly",
      },
      {
        key: "oem-metrics",
        type: "metrics",
        heading: "Audited automotive production benchmarks",
        refs: fref("au1", "au2"),
        items: [
          { title: "IATF 16949", body: "Full APQP, PFMEA, Control Plan, and PPAP Level 3 submissions", refs: fref("au1") },
          { title: "CpK ≥ 1.67", body: "SPC-monitored critical bores and DIN Class 5 gear profiles", refs: fref("au2") },
          { title: "15-Day Samples", body: "5-axis billet validation samples before hard forging dies", refs: fref("au2") },
        ],
      },
    ],
  };

  return {
    brandName: "Kronos Drivetrain",
    pages: pagesMeta,
    snapshot: {
      site: {
        id: "demo-site-auto",
        revision: 1,
        name: "Kronos Drivetrain",
        templateId: "machinery",
        language: "en",
        storefrontTheme: null,
        brandColor: "#c42525",
        productIds: ["p-kr600"],
        buyerProfile: { buyingJourney: "technical-selection", targetBuyers: "EV OEMs, Tier-1 integrators & motorsport brands" },
        designDirection: { visualStyle: "industrial", density: "balanced", composition, creative },
        plan: {
          nodes: [
            { key: "home", path: "/", type: "home", title: "Home" },
            { key: "product", path: "/products/kr-600-monoblock-caliper", type: "product", title: "KR-600 Caliper" },
            { key: "oem", path: "/oem-manufacturing", type: "solution", title: "IATF & PPAP" },
          ],
          strategy: {
            navigation: [
              { label: "Components", nodeKeys: ["product"] },
              { label: "IATF & PPAP", nodeKeys: ["oem"] },
            ],
          },
        },
      },
      pages: [homePage, productPage, oemPage],
      products: [
        {
          id: "p-kr600",
          name: "KR-600 Forged 6-Piston Monoblock Caliper",
          category: "EV & Chassis",
          assetIds: ["product"],
        },
      ],
      facts: [
        { id: "au1", subjectType: "organization", type: "company.certification", value: "IATF 16949:2016 · PPAP Level 3", status: "confirmed", revision: 1 },
        { id: "au2", subjectType: "organization", type: "company.capacity", value: "CpK ≥ 1.67 · 15-day billet samples", status: "confirmed", revision: 1 },
      ],
      settings: { canonicalBaseUrl: "https://demo.globalsite.invalid" },
      assets: {
        hero: { path: "/assets/skills/auto-hero.webp", width: 1600, height: 900 },
        product: { path: "/assets/skills/auto-product.webp", width: 1200, height: 900 },
      },
      createdAt: "2026-12-11T00:00:00Z",
    },
    ...compileDemoCreative(creative),
  };
}

function getDemoBundle(skillId: ShippedSkillId): DemoBundle {
  const cached = demoCache.get(skillId);
  if (cached) return cached;
  let built: DemoBundle;
  switch (skillId) {
    case "industrial-flagship":
      built = buildFlagshipDemo();
      break;
    case "industrial-precision":
      built = buildPrecisionDemo();
      break;
    case "home-atelier":
      built = buildAtelierDemo();
      break;
    case "architectural-monolith":
      built = buildMonolithDemo();
      break;
    case "medtech-clinical":
      built = buildMedtechDemo();
      break;
    case "energy-grid":
      built = buildEnergyDemo();
      break;
    case "consumer-flagship":
      built = buildConsumerDemo();
      break;
    case "auto-components":
      built = buildAutoDemo();
      break;
  }
  demoCache.set(skillId, built);
  return built;
}

export function renderSkillDemoCss(skillId: string): string {
  const shipped = getShippedSkill(skillId);
  ensure(shipped, 404, "SKILL_NOT_FOUND");
  const bundle = getDemoBundle(shipped.manifest.id);
  return bundle.creativeCss ?? "/* standard skill pack stylesheet */\n";
}

export function renderSkillLiveDemo(
  skillId: string,
  pageKey: DemoPageKey = "home",
): SkillDemoResult {
  const shipped = getShippedSkill(skillId);
  ensure(shipped, 404, "SKILL_NOT_FOUND");
  const bundle = getDemoBundle(shipped.manifest.id);
  const meta =
    bundle.pages.find((p) => p.key === pageKey) ?? bundle.pages[0];
  const pageDoc =
    bundle.snapshot.pages.find((p) => p.path === meta.path) ??
    bundle.snapshot.pages[0];
  // Rendered with the exact production static renderer; strips scripts, external links,
  // and the public cookie consent dialog so the client wraps it strictly via trustedPreview()
  // inside sandbox="allow-same-origin".
  const html = renderStaticPage(bundle.snapshot, pageDoc)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*>/gi, "")
    .replace(/<section class="gs-cookie"[\s\S]*?<\/section>/gi, "")
    .replace(
      "</head>",
      '<meta name="robots" content="noindex,nofollow"></head>',
    );
  return {
    skillId: shipped.manifest.id,
    brandName: bundle.brandName,
    pageKey: meta.key,
    path: meta.path,
    ...(bundle.creativeHash ? { creativeHash: bundle.creativeHash } : {}),
    pages: bundle.pages,
    html,
  };
}
