// Fictional commercial values for the isolated S38 fixture only. The same
// rows drive the catalog, draft tables and their synthetic candidate citations.
export const fixtureName = "Verona Brewtech";
export const fixtureNotice =
  "Private demonstration. Verona Brewtech, the catalogue and its procurement terms are fictional. Photos illustrate equipment or settings; they do not show Verona products, customers or facilities.";
export const siteFlags = {
  storefrontTheme: "precision-industrial",
  storefrontRecipe: "coffee-home-v1",
  demoMode: true,
  demoOnly: true,
} as const;

export const categoryLabels = {
  machines: "Espresso Machines",
  grinders: "Grinders",
  accessories: "Water & Accessories",
} as const;
export type Category = keyof typeof categoryLabels;
export const productSkus = [
  "arc-one",
  "arc-dual",
  "arc-trio",
  "serein-64",
  "serein-83",
  "frame-filter",
  "rail-kit",
] as const;
export type Sku = (typeof productSkus)[number];
export const angles = ["front", "angle", "detail"] as const;
export const contextMediaIds = [
  "home-hero",
  "scene-cafe",
  "scene-hotel",
  "scene-chain",
  "qc-assembly",
  "qc-inspection",
  "qc-packing",
] as const;
export type MediaId =
  | (typeof contextMediaIds)[number]
  | `${Sku}-${(typeof angles)[number]}`;
export const neededMediaIds: MediaId[] = [
  ...contextMediaIds,
  ...productSkus.flatMap((sku) =>
    angles.map((angle): MediaId => `${sku}-${angle}`),
  ),
];

export type Spec = {
  code: string;
  label: string;
  value: string;
  unit?: string;
  type: string;
};
const spec = (
  code: string,
  label: string,
  value: string,
  unit?: string,
): Spec => ({
  code,
  label,
  value,
  ...(unit ? { unit } : {}),
  type: `product.specifications.${code}`,
});
const detail = (
  code: string,
  label: string,
  value: string,
  unit?: string,
): Spec => ({
  ...spec(code, label, value, unit),
  type: `product.${code}`,
});
const terms = (pack: string, moq: string, lead: string): Spec[] => [
  detail("packaging", "Packaging", pack),
  detail("moq", "Minimum order", moq, "units"),
  detail("leadTime", "Indicative lead time", lead, "days"),
];
const material = (value: string) => detail("material", "Construction", value);
const qa = (question: string, answer: string) => ({
  question,
  answer,
  detail: "",
});
export { qa };

type FixtureProduct = {
  sku: Sku;
  category: Category;
  name: string;
  headline: string;
  summary: string;
  pitch: string;
  application: string;
  advice: string;
  specs: Spec[];
  faq: ReturnType<typeof qa>[];
};
export const fixtureProducts: FixtureProduct[] = [
  {
    sku: "arc-one",
    category: "machines",
    name: "Arc-1",
    headline: "Arc-1 compact espresso station",
    summary:
      "A compact plumbed espresso machine for a focused menu, a narrow counter and a barista working close to the pass.",
    pitch:
      "Keep the espresso workflow close to hand on a compact bar where weighing, brewing and milk preparation share the same counter.",
    application: "Compact cafés, tasting bars and dedicated espresso corners",
    advice:
      "Plot the grinder, scale and knock box beside the machine before checking the counter depth. Mark the water shutoff and cleanout route so daily shutdown does not involve shifting the equipment.",
    specs: [
      spec("groups", "Brew groups", "1 brew group", "brew groups"),
      spec("power", "Connected load", "2.4 kW", "kW"),
      spec("voltage", "Supply voltage", "220–240 V, single-phase", "V"),
      spec("dimensions", "Dimensions (W × D × H)", "440 × 520 × 435 mm", "mm"),
      spec("netWeight", "Net weight", "34 kg", "kg"),
      spec("boilerVolume", "Steam boiler volume", "5 L", "L"),
      spec("waterInlet", "Water connection", "G3/8 inlet and gravity drain"),
      material("Brushed stainless-steel panels and powder-coated chassis"),
      ...terms(
        "Reinforced carton with molded pulp corner blocks",
        "4 units",
        "18–24 business days",
      ),
    ],
    faq: [
      qa(
        "What clearance should a compact bar leave around Arc-1?",
        "Measure the envelope with cups, waste bin and grinder in place, not just the cabinet cutout. Leave a working path behind the machine for hoses and allow room at the sides to wipe panels and remove the drip tray.",
      ),
      qa(
        "Can Arc-1 share a water treatment line?",
        "Plan the line with the installer before sizing the treatment kit. Confirm pressure and flow at the machine during simultaneous demand, then locate the shutoff where bar staff can close it without reaching across hot equipment.",
      ),
    ],
  },
  {
    sku: "arc-dual",
    category: "machines",
    name: "Arc-2",
    headline: "Arc-2 for the shared service bar",
    summary:
      "A plumbed espresso platform for a bar where brewing and steaming move in parallel during the busiest part of service.",
    pitch:
      "Give a busy service team separate work zones for extraction and steaming so the milk pitcher no longer crosses the dosing area.",
    application:
      "Hotel breakfast bars, staffed service counters and high-traffic cafés",
    advice:
      "Sketch where pitchers land during peak service and reserve a free handoff zone for drinks. Review circuit protection, drain access and the equipment route from the receiving door with the site team before ordering.",
    specs: [
      spec("groups", "Brew groups", "2 brew groups", "brew groups"),
      spec("power", "Connected load", "3.6 kW", "kW"),
      spec("voltage", "Supply voltage", "220–240 V, single-phase", "V"),
      spec("dimensions", "Dimensions (W × D × H)", "720 × 565 × 470 mm", "mm"),
      spec("netWeight", "Net weight", "57 kg", "kg"),
      spec("boilerVolume", "Steam boiler volume", "10 L", "L"),
      spec("waterInlet", "Water connection", "G3/8 inlet and gravity drain"),
      material("Satin stainless-steel panels with removable steel side covers"),
      ...terms(
        "Protective carton on a strapped export pallet",
        "8 units",
        "24–30 business days",
      ),
    ],
    faq: [
      qa(
        "Where should the grinder sit beside Arc-2?",
        "Put the grinder beside the dosing space and keep the steaming side clear of bean refills and waste handling. Mock up the counter with portafilters and pitchers so operators can complete a drink without crossing the cup pickup zone.",
      ),
      qa(
        "What should facilities verify before connecting Arc-2?",
        "Ask the site electrician to review the exact nameplate and isolator location for the selected version. Have the plumbing contractor check pressure, drain fall and filter accessibility with the equipment in its final counter position.",
      ),
    ],
  },
  {
    sku: "arc-trio",
    category: "machines",
    name: "Arc-3",
    headline: "Arc-3 for a wide production bar",
    summary:
      "A wide espresso platform for multi-operator service bars where separate work zones matter more than saving counter width.",
    pitch:
      "Design a wide service line around parallel brewing stations and position the cup pass clear of the steam and rinse areas.",
    application:
      "Flagship cafés, high-volume counters and prototype chain layouts",
    advice:
      "Lay out staff movement at a full-scale mock counter before fixing the position. Have a qualified installer review the electrical service and the lifting contractor check the route, landing space and counter structure.",
    specs: [
      spec("groups", "Brew groups", "3 brew groups", "brew groups"),
      spec("power", "Connected load", "6.2 kW", "kW"),
      spec("voltage", "Supply voltage", "380–415 V, 3-phase", "V"),
      spec("dimensions", "Dimensions (W × D × H)", "990 × 605 × 495 mm", "mm"),
      spec("netWeight", "Net weight", "81 kg", "kg"),
      spec("boilerVolume", "Steam boiler volume", "15 L", "L"),
      spec("waterInlet", "Water connection", "G3/8 inlet and gravity drain"),
      material("Stainless-steel service panels and reinforced steel frame"),
      ...terms(
        "Blocked export crate with control guards and pallet base",
        "6 units",
        "32–38 business days",
      ),
    ],
    faq: [
      qa(
        "How should a rollout team compare Arc-3 with a narrower station?",
        "Compare the busiest service window against counter width, operator positions and pickup traffic. Draw both footprints onto the same layout and keep the model that improves handoffs without forcing the grinder, knock box or cups into the walking lane.",
      ),
      qa(
        "What should a receiving crew plan for Arc-3?",
        "Check the packed footprint and unloading route before dispatch, including lift access and any threshold changes. Set aside a clear staging area so the crew can inspect the crate and move the machine without blocking an operating bar.",
      ),
    ],
  },
  {
    sku: "serein-64",
    category: "grinders",
    name: "Serein-64",
    headline: "Serein-64 for the house espresso",
    summary:
      "A flat-burr grinder for a counter that prioritizes a repeatable house recipe, easy changeover and space for weighing shots.",
    pitch:
      "Make the house espresso recipe repeatable while keeping the hopper accessible and leaving enough counter area for a scale and tamper.",
    application:
      "House espresso recipes, compact bars and staffed training counters",
    advice:
      "Trial the intended roast and dose at the actual bar temperature. Include refill clearance above the hopper and enough bench space to remove burrs during cleaning without disturbing the machine next to it.",
    specs: [
      spec("burrDiameter", "Burr diameter", "64 mm", "mm"),
      spec("power", "Motor rating", "350 W", "W"),
      spec("voltage", "Supply voltage", "220–240 V, single-phase", "V"),
      spec("hopperVolume", "Hopper fill weight", "0.95 kg", "kg"),
      spec("dimensions", "Dimensions (W × D × H)", "215 × 335 × 545 mm", "mm"),
      spec("netWeight", "Net weight", "9.8 kg", "kg"),
      spec(
        "adjustment",
        "Grind adjustment",
        "Stepless collar with mechanical scale",
      ),
      material("Cast aluminum body with hardened-steel flat burrs"),
      ...terms(
        "Single carton with hopper nested in a protective sleeve",
        "12 units",
        "14–20 business days",
      ),
    ],
    faq: [
      qa(
        "Which checks matter when choosing Serein-64 for a house blend?",
        "Dial in the blend at the dose and roast age you use during service. Ask the test barista to record adjustment effort, flow at the basket and how much bench time is needed to clear the chute after a change.",
      ),
      qa(
        "Will a low shelf clear the Serein-64 hopper?",
        "Measure from the counter to the underside of the shelf, then allow room to remove the lid and tilt a refill bag. Check the same clearance again with any rubber mat, tray or riser included in the final layout.",
      ),
    ],
  },
  {
    sku: "serein-83",
    category: "grinders",
    name: "Serein-83",
    headline: "Serein-83 for a busy dosing bench",
    summary:
      "A large flat-burr grinder for a dedicated dosing station where operators need a clear refill path and room to adjust recipes.",
    pitch:
      "Set up a dedicated dosing station with room to weigh, adjust the fit of the portafilter and refill beans without interrupting the brew bar.",
    application: "Dedicated espresso benches and multi-bean programme counters",
    advice:
      "Ask the team to compare adjustment, set-up time and the final espresso at target use. Keep space above the hopper and place scales where the barista can read them without blocking the portafilter fork.",
    specs: [
      spec("burrDiameter", "Burr diameter", "83 mm", "mm"),
      spec("power", "Motor rating", "450 W", "W"),
      spec("voltage", "Supply voltage", "220–240 V, single-phase", "V"),
      spec("hopperVolume", "Hopper fill weight", "1.4 kg", "kg"),
      spec("dimensions", "Dimensions (W × D × H)", "245 × 390 × 605 mm", "mm"),
      spec("netWeight", "Net weight", "13.6 kg", "kg"),
      spec(
        "adjustment",
        "Grind adjustment",
        "Stepless worm drive with reference dial",
      ),
      material("Cast aluminum housing with hardened-steel flat burrs"),
      ...terms(
        "Reinforced carton with immobilized motor body and separate hopper tray",
        "10 units",
        "20–27 business days",
      ),
    ],
    faq: [
      qa(
        "Should Serein-83 occupy the main or the secondary coffee position?",
        "Put the grinder where its target recipe is busiest, rather than choosing by counter symmetry. Watch how the team reaches the dosing fork, weighs the basket and refills beans, then keep the lower traffic coffee away from that main movement.",
      ),
      qa(
        "What should the purchaser include in a burr service plan?",
        "Record the grinder reference, burr material and replacement part at handover, and agree who may remove the burr carrier. Keep the post-service recipe target nearby so the supervisor can verify adjustment and cup results after servicing.",
      ),
    ],
  },
  {
    sku: "frame-filter",
    category: "accessories",
    name: "Frame Filter",
    headline: "Frame Filter for accessible water service",
    summary:
      "A passive inline filtration set for a plumbed espresso station with space to reach both the shutoff and the cartridge.",
    pitch:
      "Keep water treatment independent of the machine footprint, with a service zone for cartridge removal and a shutoff within the installer’s access path.",
    application:
      "Incoming water treatment for plumbed commercial espresso stations",
    advice:
      "Use a current water analysis and machine manufacturer limits to choose treatment rather than buying by filter length. Draw the cartridge removal path and check it remains clear after hoses, waste lines and cleaning supplies are in place.",
    specs: [
      spec("workingPressure", "Operating pressure", "2–6 bar", "bar"),
      spec("flowRate", "Service flow", "3 L/min", "L/min"),
      spec("inletOutlet", "Inlet and outlet", "G3/8 female ports"),
      spec(
        "dimensions",
        "Assembly dimensions (W × D × H)",
        "135 × 120 × 420 mm",
        "mm",
      ),
      spec("netWeight", "Dry assembly weight", "1.8 kg", "kg"),
      spec(
        "cartridge",
        "Media stack",
        "Activated carbon and ion-exchange resin",
      ),
      spec("mount", "Mounting pattern", "Slotted vertical wall bracket"),
      material("Glass-filled polypropylene head with stainless mounting strap"),
      ...terms(
        "Divided carton with sealed cartridge and capped fittings",
        "18 units",
        "12–16 business days",
      ),
    ],
    faq: [
      qa(
        "Can Frame Filter be selected using hardness alone?",
        "Use the machine maker’s water requirements alongside a current test of the incoming supply. Hardness helps pick a treatment approach, but chlorine, alkalinity and pressure also affect the specification. Ask the installer to validate the resulting water condition.",
      ),
      qa(
        "Where should a replacement cartridge be stored?",
        "Keep unused cartridges sealed, dry and separate from cleaning concentrates. Have the service team log the seated cartridge and the flush check at installation, and make sure the replacement can be exchanged without removing other equipment.",
      ),
    ],
  },
  {
    sku: "rail-kit",
    category: "accessories",
    name: "Rail Kit",
    headline: "Rail Kit for a tidier drink pass",
    summary:
      "A passive stainless rail and drip insert for equipment benches where the cup staging area needs a defined, wipeable edge.",
    pitch:
      "Separate the small tools and spare cups from the active dosing space, using a removable rail and insert at the pass.",
    application:
      "Cup staging, bar-top organization and fixed station retrofits",
    advice:
      "Check hole centres and the underside of the mounting surface before releasing a purchase order. Leave open space for removing the drip insert, and place tools so the rail does not become a handhold for heavy loads.",
    specs: [
      spec("length", "Rail length", "450 mm", "mm"),
      spec("mountCenters", "Mounting centres", "400 mm", "mm"),
      spec(
        "dimensions",
        "Assembled dimensions (W × D × H)",
        "450 × 85 × 38 mm",
        "mm",
      ),
      spec("netWeight", "Net weight", "1.2 kg", "kg"),
      spec("mount", "Mounting hardware", "M5 screws and backing washers"),
      spec("tray", "Insert style", "Removable perforated drip insert"),
      spec("finish", "Surface finish", "Directional satin brush"),
      material(
        "Brushed stainless-steel rail, reinforced brackets and silicone pads",
      ),
      ...terms(
        "Flat-packed carton with labelled fastener pouch and edge guards",
        "24 units",
        "9–13 business days",
      ),
    ],
    faq: [
      qa(
        "What needs measuring before retrofitting the Rail Kit?",
        "Measure hole spacing and confirm that fasteners can pass through the counter with room underneath for washers. Tape the rail outline on the working surface and check whether trays, hands and utensils still clear it during service.",
      ),
      qa(
        "How should the drip insert fit into a cleaning routine?",
        "Include the insert on the shutdown checklist so staff lift it out, wash the perforations and dry the seat before refitting it. Keep a separate cloth for the rail so visible coffee residue is not carried onto cups.",
      ),
    ],
  },
];

export const companyFacts = {
  name: { type: "company.name", value: fixtureName },
  email: {
    type: "company.email",
    value: "rfq@verona-brewtech.example.invalid",
  },
  address: {
    type: "company.address",
    value: "Fictional showroom · no visitor address",
  },
  founded: { type: "company.founded", value: "2012" },
  markets: { type: "company.exportCountries", value: "18 markets" },
  samples: {
    type: "company.samples",
    value: "10–14 business days",
    unit: "days",
  },
  testing: {
    type: "company.qc.testing",
    value:
      "Before packing, run the unit with water, inspect the water circuit and record the test against the unit.",
  },
  inspection: {
    type: "company.qc.inspection",
    value:
      "Identify the ordered configuration on the checklist and record the results of the visual and functional checks.",
  },
  packing: {
    type: "company.qc.packaging",
    value:
      "At packing, reconcile accessories with the order and protect body panels and protruding controls.",
  },
  oem: {
    type: "company.oem",
    value:
      "Panel branding is available on request, subject to configuration review.",
  },
} as const;

export const featuredSkus: Sku[] = [
  "arc-dual",
  "arc-trio",
  "serein-83",
  "frame-filter",
];
export const productPath = (p: FixtureProduct) =>
  `/products/${p.category}/${p.sku}`;

export function variantTable(p: FixtureProduct) {
  return {
    columns: ["Specification", "Value"],
    rows: p.specs.map((s) => [s.label, s.value]),
  };
}

export function catalogInput(p: FixtureProduct, assetIds: string[]) {
  return {
    sku: p.sku,
    name: p.name,
    category: categoryLabels[p.category],
    description: p.summary,
    material: p.specs.find((s) => s.code === "material")?.value,
    application: p.application,
    moq: p.specs.find((s) => s.code === "moq")?.value,
    leadTime: p.specs.find((s) => s.code === "leadTime")?.value,
    specs: p.specs.map((s) => ({
      code: s.code,
      name: s.label,
      value: s.value,
      ...(s.unit ? { unit: s.unit } : {}),
    })),
    specTable: variantTable(p),
    assetIds,
    status: "active",
  };
}

export type FactSeed = {
  key: string;
  type: string;
  value: string;
  unit?: string;
  sku?: Sku;
};
export const catalogFactSeeds: FactSeed[] = [
  ...Object.entries(companyFacts).map(([key, fact]) => ({ key, ...fact })),
  ...fixtureProducts.flatMap((p) => [
    ...p.specs.map(({ code, type, value, unit }) => ({
      key: `${p.sku}:${code}`,
      sku: p.sku,
      type,
      value,
      unit,
    })),
    {
      key: `${p.sku}:application`,
      sku: p.sku,
      type: "product.application",
      value: p.application,
    },
  ]),
];
