import { ensure } from "../errors";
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
  pages: DemoPageSummary[];
  html: string;
};

type DemoBundle = {
  brandName: string;
  pages: DemoPageSummary[];
  snapshot: Snapshot;
};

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
        key: "craft-metrics",
        type: "metrics",
        heading: "Trade & bespoke production standards",
        items: [
          { title: "100% FSC Timber", body: "Kiln-dried to 8–10% moisture content for climate stability across EU & North America" },
          { title: "5-Day Swatch Kit", body: "12 oak stains, travertine cuts, and bouclé fabrics shipped worldwide" },
          { title: "MOQ 15 Pieces", body: "Flexible contract batch sizes with custom branding & export crating" },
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
        designDirection: { visualStyle: "editorial", density: "airy", composition },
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
        key: "perf-metrics",
        type: "metrics",
        heading: "Certified envelope performance",
        items: [
          { title: "0.92 W/m²K", body: "Whole-curtain thermal transmittance Ucw with triple low-iron glazing" },
          { title: "±3.2 kPa", body: "Verified structural wind-load resistance & ±25 mm inter-story seismic drift" },
          { title: "EN 13501 A1", body: "Non-combustible mineral cladding assemblies for high-rise compliance" },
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
        items: [
          { title: "EN 13830 CE Marked", body: "Full factory production control audited for European curtain-wall standards." },
          { title: "CWCT & ASTM E1105 Mock-Up", body: "Full-scale air, water, and structural chamber testing before mass fabrication." },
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
        designDirection: { visualStyle: "architectural", density: "balanced", composition },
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
  }
  demoCache.set(skillId, built);
  return built;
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
    pages: bundle.pages,
    html,
  };
}
