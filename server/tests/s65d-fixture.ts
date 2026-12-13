import type {
  Snapshot,
  SnapshotPage,
} from "../src/services/static-template.service";
export function fixture(pack?: string): Snapshot {
  const composition = {
    version: "v1",
    typography: "technical",
    palette: "graphite",
    navigation: "catalogue",
    productLayout: "cards",
    ...(pack ? { pack } : {}),
  };
  const page = (type: string, path: string, title: string): SnapshotPage => ({
    type,
    path,
    title,
    metaDescription: title + " for commercial projects.",
    blocks: [],
  });
  const products = Array.from({ length: 4 }, (_, i) => ({
    name: "Forma " + (i + 1),
    id: String(i + 1),
    category: i < 2 ? "Countertop" : "Freestanding",
    assetIds: [] as string[],
  }));
  const pages: SnapshotPage[] = [
    page("home", "/", "Forma Studio"),
    page("category", "/models", "Our range"),
    ...products.map((p, i) => ({
      ...page("product", "/models/" + p.id, p.name),
      productId: p.id,
      blocks: [
        {
          type: "text",
          key: "use",
          heading: "Applications",
          body: "For a busy point of service.",
        },
        {
          type: "specs",
          key: "specs",
          heading: "Technical data",
          table: {
            columns: ["Property", "Value"],
            rows: [
              ["Width", i % 2 ? "640 mm" : "420 mm"],
              ["Finish", "Brushed steel"],
            ],
          },
        },
      ],
    })),
    page("factory", "/factory", "Inside the workshop"),
    page("customization", "/oem", "Custom projects"),
    page("about", "/about", "Studio and people"),
    page("certifications", "/records", "Documentation"),
  ];
  return {
    site: {
      name: "Forma Studio",
      templateId: "adaptive",
      language: "en",
      buyerProfile: { businessModel: "manufacturer" },
      designDirection: { composition },
    },
    pages,
    products,
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: "https://example.invalid" },
    createdAt: "2026-12-13T00:00:00Z",
  };
}
export function furnished(pack = "flagship") {
  const s = fixture(pack);
  Object.assign(s.site.designDirection!.composition!, {
    headerBehavior: "transparent-overlay",
    surfaceStyle: "hairline",
  });
  s.site.brandChannels = {
    whatsapp: "+10000000000",
    email: "sales@example.invalid",
  };
  for (const [i, product] of s.products!.entries()) {
    product.assetIds = ["photo" + i, "side"];
    s.pages[i + 2].blocks.unshift({
      type: "image",
      key: "hero",
      assetId: "photo" + i,
      alt: product.name,
    });
    s.assets["photo" + i] = {
      width: 1280,
      height: 850,
      path: "/assets/photo" + i + ".webp",
    };
  }
  s.assets.side = {
    path: "/assets/side.webp",
    width: 1280,
    height: 850,
    concept: true,
  };
  s.assets.pdf = {
    path: "/assets/forma.pdf",
    mime: "application/pdf",
    width: 0,
    height: 0,
  };
  const product = s.pages[2];
  product.presentation = {
    headline: "Forma One",
    summary: "A compact espresso station for a focused service counter.",
    primaryActionLabel: "Request a quote",
  };
  product.blocks.push({
    key: "sheet",
    heading: "Documents",
    type: "downloads",
    items: [
      {
        title: "Product sheet",
        body: "Product dimensions and operating conditions.",
        assetId: "pdf",
      },
    ],
  });
  s.facts = ["moq", "leadTime", "certifications", "moq", "moq", "moq"].map(
    (type, i) => ({
      id: "fact" + i,
      type: "product." + type,
      subjectId: i === 3 ? "2" : "1",
      subjectType: "product",
      revision: i === 4 ? 2 : 1,
      status: i === 5 ? "candidate" : "confirmed",
      value: [
        "24 sets",
        "6 weeks",
        "Test record",
        "Other product",
        "Old revision",
        "Private draft",
      ][i],
    }),
  );
  product.refs = s.facts.map((f) => ({ factId: f.id!, revision: 1 }));
  for (const p of s.pages.slice(6, 8))
    p.blocks = [
      {
        type: "features",
        heading: "Workshop capabilities",
        key: "capabilities",
        items: [
          {
            title: "Material selection",
            body: "Discuss the surface finish and cleaning process.",
            assetId: "side",
          },
          {
            title: "Assembly",
            body: "Review the sample against the agreed drawings.",
          },
        ],
      },
      {
        type: "process",
        key: "workflow",
        heading: "Sample to production",
        items: [
          { title: "Sampling", body: "Confirm the prototype." },
          { title: "Inspection", body: "Review the agreed checks." },
          { title: "Production", body: "Release the approved plan." },
        ],
      },
    ];
  for (const p of s.pages.slice(8))
    p.blocks = [
      {
        type: "text",
        heading: "Designing for café teams",
        key: "story",
        body: "Work begins at the service counter. Prototypes move between the studio and assembly bench as the team refines access and reach.",
      },
      {
        type: "certifications",
        key: "evidence",
        heading: "Quality records",
        items: [
          {
            title: "Inspection report",
            body: "Scope of workshop inspection.",
            assetId: "pdf",
            refs: [{ factId: "report", revision: 1 }],
          },
        ],
      },
    ];
  return s;
}
