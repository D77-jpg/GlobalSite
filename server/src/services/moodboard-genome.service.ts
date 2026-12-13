import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import * as v from "../validators/sites.validator";
import type { AgentSnapshotSite, AgentSnapshotProduct } from "./agents/types";

const text = z
  .string()
  .trim()
  .min(2)
  .max(160)
  .regex(/^[^<>{}:/\\]+$/);
const signals = z.array(text).min(3).max(40);
const decisions = z.array(text).min(2).max(6);
export const tradeArchetypeSchema = z.strictObject({
  id: v.tradeArchetypeId,
  label: text,
  signals,
  buyerConcerns: decisions,
  proof: decisions,
  sections: decisions,
  conversionHook: text,
});
export const visualMovementSchema = z
  .strictObject({
    id: v.visualMovementId,
    signals,
    ...v.artDirection.pick({
      surfaceStyle: true,
      gridRatio: true,
      headerBehavior: true,
      rhythmCadence: true,
      lightingMood: true,
    }).shape,
    typography: v.composition.shape.typography,
    palette: v.composition.shape.palette,
    typeMood: text,
    colorMood: text,
    accentRange: z.array(z.string().regex(/^#[0-9a-f]{6}$/)).length(2),
    headers: z.array(v.composition.shape.headerStyle.unwrap()).min(2).max(6),
    heroes: z.array(v.presentation.shape.heroLayout).min(2).max(8),
  })
  .refine(
    (m) =>
      new Set(m.headers).size === m.headers.length &&
      new Set(m.heroes).size === m.heroes.length,
  );
const unique = (rows: { id: string }[]) =>
  new Set(rows.map((r) => r.id)).size === rows.length;
export const tradeLibrarySchema = z
  .array(tradeArchetypeSchema)
  .length(12)
  .refine(unique);
export const visualLibrarySchema = z
  .array(visualMovementSchema)
  .length(10)
  .refine(unique);
function load(file: "trade-archetypes" | "visual-movements"): unknown {
  return JSON.parse(
    readFileSync(
      path.resolve(__dirname, "../../agent-skills/genomes", file + ".json"),
      "utf8",
    ),
  );
}
export const tradeArchetypes = tradeLibrarySchema.parse(
  load("trade-archetypes"),
);
export const visualMovements = visualLibrarySchema.parse(
  load("visual-movements"),
);
type Trade = z.infer<typeof tradeArchetypeSchema>;
type Movement = z.infer<typeof visualMovementSchema>;
type ArtDirection = z.infer<typeof v.artDirection>;
type Company = Pick<AgentSnapshotSite, "id" | "name"> &
  Partial<AgentSnapshotSite>;
type Product = Pick<
  AgentSnapshotProduct,
  "name" | "category" | "material" | "application" | "description"
>;
export type Moodboard = {
  artDirection: ArtDirection;
  headerStyle: Movement["headers"][number];
  heroLayout: Movement["heroes"][number];
  typography: Movement["typography"];
  palette: Movement["palette"];
  typeMood: string;
  colorMood: string;
};
export type GenomePair = {
  trade: Trade;
  primary: Moodboard;
  alternate: Moodboard;
};

function normalize(value = "") {
  return (
    " " +
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim() +
    " "
  );
}
function hits(haystack: string, signals: string[]) {
  return signals.reduce((sum, s) => {
    const key = normalize(s);
    const found = /\p{Script=Han}/u.test(s)
      ? haystack.includes(key.trim())
      : haystack.includes(key) || haystack.includes(key.trimEnd() + "s ");
    return sum + (found ? (key.trim().includes(" ") ? 2 : 1) : 0);
  }, 0);
}

// Consume counts only. No URL, copy, heading, product image or executable
// instruction from a reference enters a moodboard.
const structureSchema = z.object({
  structure: z.object({
    navigation: z.array(z.unknown()).max(24),
    sections: z
      .array(
        z.object({
          images: z.number().nonnegative(),
          words: z.number().nonnegative(),
        }),
      )
      .max(24),
  }),
});
function structureSignals(references: unknown[]) {
  const signals = new Set<string>();
  for (const ref of references.slice(0, 3)) {
    const result = structureSchema.safeParse(ref);
    if (!result.success) continue;
    const { navigation, sections } = result.data.structure;
    if (navigation.length >= 8) signals.add("catalogue multi-sku");
    if (sections.filter((s) => s.images >= 2).length >= 2)
      signals.add("collection gallery");
    if (sections.filter((s) => s.words >= 80).length >= 2)
      signals.add("technical precision");
  }
  return [...signals].sort().join(" ");
}
function identity(site: Company) {
  return JSON.stringify([
    site.id,
    normalize(site.name),
    (site.targetMarkets ?? []).map(normalize).sort(),
  ]);
}
function digest(seed: string) {
  return createHash("sha256").update(seed).digest();
}
function rank(seed: string, id: string) {
  return digest(seed + "|" + id).readUInt32BE(0) / 2 ** 32;
}
function profile(site: Company, products: Product[], references: unknown[]) {
  const buyer = site.buyerProfile;
  const strategy = site.plan?.strategy;
  const categories = normalize(
    products.flatMap((p) => [p.name, p.category]).join(" "),
  );
  const usage = normalize(
    products
      .flatMap((p) => [p.application, p.material, p.description])
      .join(" "),
  );
  const brief = normalize(
    [
      site.businessBrief,
      strategy?.offering,
      ...(strategy?.decisionFactors ?? []),
    ].join(" "),
  );
  const customers = normalize(
    [
      buyer?.businessModel,
      buyer?.primaryAction,
      ...(buyer?.buyerNeeds ?? []),
      ...(buyer?.audiences ?? []),
    ].join(" "),
  );
  const market = normalize((site.targetMarkets ?? []).join(" "));
  const structure = normalize(structureSignals(references));
  return { categories, usage, brief, customers, market, structure };
}

function selectTrade(site: Company, inputs: ReturnType<typeof profile>) {
  const { categories, usage, brief, customers, market, structure } = inputs;
  const fallback =
    site.buyerProfile?.businessModel === "manufacturer"
      ? "custom-manufacturing"
      : site.plan?.strategy?.buyingJourney === "visual-selection"
        ? "consumer-channel"
        : "standard-components";
  const score = (t: Trade) =>
    9 * hits(categories, t.signals) +
    5 * hits(brief, t.signals) +
    3 * hits(customers, t.signals) +
    2 * hits(usage, t.signals) +
    hits(market, t.signals) +
    hits(structure, t.signals) +
    4 * hits(normalize(site.skillId ?? ""), t.signals) +
    (t.id === fallback ? 0.25 : 0);
  return tradeArchetypes
    .map((t) => ({ t, score: score(t) }))
    .sort((a, b) => b.score - a.score)[0].t;
}

function pick<T extends string>(pool: T[], byte: number, avoid?: T) {
  const available = pool.filter((p) => p !== avoid);
  return available[byte % available.length];
}
// Keep suggestions inside the chosen movement's palette. The model can
// prioritize an explicit brand color, and the CSS compiler still checks contrast.
function accent([start, end]: string[], seed: Buffer) {
  return (
    "#" +
    [1, 3, 5]
      .map((i, n) => {
        const from = parseInt(start.slice(i, i + 2), 16);
        const to = parseInt(end.slice(i, i + 2), 16);
        return Math.round(from + ((to - from) * seed[n + 2]) / 255)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}
function board(
  m: Movement,
  trade: Trade,
  seed: string,
  first?: Moodboard,
): Moodboard {
  const bytes = digest(seed + "|" + m.id);
  const {
    surfaceStyle,
    gridRatio,
    headerBehavior,
    rhythmCadence,
    lightingMood,
    typography,
    palette,
    typeMood,
    colorMood,
  } = m;
  return {
    artDirection: {
      version: "genomes-v1",
      tradeArchetype: trade.id,
      visualMovement: m.id,
      surfaceStyle,
      gridRatio,
      headerBehavior,
      rhythmCadence,
      lightingMood,
      accentHint: accent(m.accentRange, bytes),
    },
    headerStyle: pick(m.headers, bytes[0], first?.headerStyle),
    heroLayout: pick(m.heroes, bytes[1], first?.heroLayout),
    typography,
    palette,
    typeMood,
    colorMood,
  };
}

export function matchMoodboards(
  site: Company,
  products: Product[],
  references: unknown[] = [],
  used: string[] = [],
): GenomePair {
  const inputs = profile(site, products, references);
  const trade = selectTrade(site, inputs);
  const seed = identity(site);
  const avoid = new Set([
    ...used,
    site.designDirection?.artDirection?.visualMovement,
  ]);
  const tone = Object.values(inputs).join(" ");
  const sorted = visualMovements
    .map((m) => ({
      m,
      score:
        rank(seed, m.id) +
        Math.min(0.45, hits(tone, m.signals) * 0.12) -
        (avoid.has(m.id) ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score);
  const a = sorted[0].m;
  const candidates = sorted.filter(
    ({ m }) =>
      m.surfaceStyle !== a.surfaceStyle &&
      m.rhythmCadence !== a.rhythmCadence &&
      m.gridRatio !== a.gridRatio &&
      m.lightingMood !== a.lightingMood &&
      m.typography !== a.typography &&
      m.palette !== a.palette,
  );
  const second =
    candidates.find(
      ({ m }) => !avoid.has(m.id) && m.headerBehavior !== a.headerBehavior,
    ) ?? candidates[0];
  if (!second) throw new Error("GENOME_CONTRAST_REQUIRED");
  const primary = board(a, trade, seed);
  return { trade, primary, alternate: board(second.m, trade, seed, primary) };
}
