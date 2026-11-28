// S38: exact spec cells derived from a single frozen FactSheet value. No model
// supplies the display label or number; approvals can run this same check.
export const COFFEE_SPEC_LABELS = {
  groups: "Brew groups",
  voltage: "Voltage",
  power: "Power",
  "boiler-capacity": "Boiler volume",
  material: "Material",
  "burr-diameter": "Burr diameter",
  moq: "MOQ",
  "lead-time": "Lead time",
} as const;

export type CoffeeSpecKey = keyof typeof COFFEE_SPEC_LABELS;

type FactValue = { type?: unknown; value?: unknown; unit?: unknown };
const aliases: Record<CoffeeSpecKey, string[]> = {
  groups: ["groups", "groupheads", "brewgroups"],
  voltage: ["voltage"],
  power: ["power", "inputpower", "ratedpower"],
  "boiler-capacity": ["boilercapacity", "boilervolume"],
  material: ["material"],
  "burr-diameter": ["burrdiameter", "burrsize"],
  moq: ["moq", "minimumorder", "minimumorderquantity"],
  "lead-time": ["leadtime", "productionleadtime"],
};
const unitCodes: Record<CoffeeSpecKey, string> = {
  groups: "(?:brew\\s+)?groups?|group\\s*heads?",
  voltage: "v(?:ac|dc)?|volts?",
  power: "kw|w|kilowatts?|watts?",
  "boiler-capacity": "ml|l|lit(?:re|er)s?|millilit(?:re|er)s?",
  material: "(?!)",
  "burr-diameter": "mm|millimet(?:re|er)s?",
  moq: "units?|pcs|pieces?|sets?|machines?",
  "lead-time": "(?:business\\s+)?days?|weeks?|months?|hours?",
};
const compact = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");
const typeOf = (value: unknown) => String(value ?? "").toLowerCase();
const scalar = /^\d+(?:[.,]\d+)*(?:\s*[-–—]\s*\d+(?:[.,]\d+)*)?$/;
const normalizeUnit = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b(?:business|brew)\s+/g, "")
    .replace(/\b(?:group\s*heads?|groups?)\b/g, "group")
    .replace(/\b(?:vac|vdc|volts?)\b/g, "v")
    .replace(/\bkilowatts?\b/g, "kw")
    .replace(/\bwatts?\b/g, "w")
    .replace(/\bmillilit(?:re|er)s?\b/g, "ml")
    .replace(/\blit(?:re|er)s?\b/g, "l")
    .replace(/\bmillimet(?:re|er)s?\b/g, "mm")
    .replace(/\b(?:pcs|pieces?|units?)\b/g, "unit")
    .replace(/s$/, "");

export function coffeeFactDisplayValue(fact: FactValue): string {
  const value = String(fact.value ?? "").trim();
  const unit = String(fact.unit ?? "").trim();
  // Append a separately recorded unit only to a bare number or range. A literal
  // such as “220–240 V, single phase” or “10–14 business days” is already whole.
  return unit && scalar.test(value) ? `${value} ${unit}` : value;
}

export function coffeeSpecValue(
  key: CoffeeSpecKey,
  fact: FactValue,
): string | null {
  const raw = coffeeFactDisplayValue(fact);
  if (!raw || raw.length > 300) return null;
  const type = typeOf(fact.type);
  const explicit = /^product\.(?:specifications?\.)?([a-z_-]+)$/.exec(type);
  const typed = explicit && aliases[key].includes(compact(explicit[1]));
  const generic = /^product\.specifications?$/.test(type);
  if (!typed && !generic) return null;
  const labelled = /^([a-z][a-z -]{1,45})\s*[:=]\s*(.+)$/i.exec(raw);
  if (labelled && !aliases[key].includes(compact(labelled[1]))) return null;
  const value = labelled?.[2] ?? raw;
  if (key === "material") {
    if ((!typed && !labelled) || fact.unit || !/[a-z]/i.test(value))
      return null;
    return raw;
  }
  // A naked length/volume cannot identify a burr/boiler, even when the unit is
  // legitimate. Generic specs need one named parameter (except unambiguous units).
  if (!typed && !labelled && !["groups", "voltage", "power"].includes(key))
    return null;
  const recordedUnit = String(fact.unit ?? "").trim();
  const units = unitCodes[key];
  if (recordedUnit && !new RegExp(`^(?:${units})$`, "i").test(recordedUnit))
    return null;
  const measure = /^(?:[\d.,]+(?:\s*[-–—]\s*[\d.,]+)?)\s*/.exec(value);
  if (!measure || !scalar.test(measure[0].trim())) return null;
  const inValue = new RegExp(`^(?:${units})\\b`, "i").exec(
    value.slice(measure[0].length),
  );
  if (!inValue) {
    // Orders and group counts may legitimately be stored as unitless integers.
    return !recordedUnit &&
      (key === "groups" || key === "moq") &&
      /^\d+$/.test(value)
      ? raw
      : null;
  }
  if (recordedUnit && normalizeUnit(recordedUnit) !== normalizeUnit(inValue[0]))
    return null;
  const tail = value.slice(measure[0].length + inValue[0].length).trim();
  // Avoid multiplexing unrelated specs/claims into a single public cell.
  if (
    tail &&
    !(
      key === "voltage" &&
      /^(?:[,;]\s*)?(?:single|three|[13])[- ]phase(?:\s+(?:ac|dc))?$/i.test(
        tail,
      )
    )
  )
    return null;
  return raw;
}
