import type { PageInput } from "../../validators/sites.validator";

type Finding = {
  code: "repetition";
  severity: "warning";
  blockKey: string | null;
  recommendation: string;
};

type Kind = "claim" | "sentence";
type Occurrences = { kind: Kind; keys: Set<string | null>; label: string };
const normalize = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const words = (s: string) => s.replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
const placeholders =
  /^(?:contact our team for confirmed details|contact us|request a quote|联系我们确认详情)$/i;

// Require a unit or a labelled figure. A product code, table row number,
// dimensionless ID or a bare year does not in itself constitute a repeated claim.
const amount =
  /(?<![a-z\d_.-])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(%|°[cf]|[kmgt]?wh|[km]?w|[km]?v|rpm|m[²³23]|mm|cm|km|m|kg|mg|g|ml|litres?|liters?|bar|mpa|psi|tons?|tonnes?|days?|weeks?|months?|years?|hours?|hrs?|minutes?|units?|pcs|pieces?|sets?|件|台|套|年|天|周|个月|小时|吨|公斤|千克|毫米|平方米|万件|万台)(?![a-z0-9])/gu;
const labelled =
  /(?:\b(iso|iatf|iec|moq|founded in|since|minimum order(?: quantity)?)\b|起订量|成立于)\s*[:#-]?\s*(\d+(?:,\d{3})*)(?![\w.-])/giu;

export function repetitionFindings(page: PageInput): Finding[] {
  const seen = new Map<string, Occurrences>();
  function record(kind: Kind, label: string, key: string | null) {
    const id = kind + "|" + label;
    let entry = seen.get(id);
    if (!entry) {
      entry = { kind, label, keys: new Set() };
      seen.set(id, entry);
    }
    entry.keys.add(key);
  }
  function scan(value: string | undefined, key: string | null) {
    if (!value) return;
    const normalized = normalize(value);
    for (const raw of normalized.split(
      /(?:[!?。！？؛;]+|(?<!\d)\.|\.(?!\d))/u,
    )) {
      const sentence = words(raw);
      if (!sentence || placeholders.test(sentence)) continue;
      for (const match of raw.matchAll(amount)) {
        const unit = match[3].replace(
          /^(day|week|month|year|hour|minute|unit|set|piece|ton|tonne)s$/,
          "$1",
        );
        const decimal = match[2]?.replace(/0+$/, "");
        const number =
          match[1].replaceAll(",", "") + (decimal ? "." + decimal : "");
        const suffix = raw
          .slice((match.index ?? 0) + match[0].length)
          .match(
            /^\s*(?:\/|per\s+)(day|month|year|hour|min|h|d|年|天|月)/,
          )?.[1];
        const scope =
          unit === "%"
            ? raw.match(
                /\b(purity|efficiency|uptime|yield|accuracy|humidity|recovery)\b|纯度|良率|湿度|效率/u,
              )?.[0]
            : undefined;
        record(
          "claim",
          number +
            " " +
            unit +
            (suffix ? "/" + suffix : "") +
            (scope ? " " + scope : ""),
          key,
        );
      }
      for (const m of raw.matchAll(labelled)) {
        const name = m[1] ?? (m[0].startsWith("起订") ? "moq" : "since");
        record(
          "claim",
          name.replace(/^minimum order.*$/, "moq") +
            " " +
            m[2].replaceAll(",", ""),
          key,
        );
      }
      const tokens = sentence.split(" ");
      const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(
        sentence,
      );
      if (
        (cjk && sentence.length >= 12) ||
        (tokens.length >= 4 && sentence.length >= 20)
      ) {
        const pattern = sentence.replace(/\d+(?:[.,]\d+)?/g, "#");
        record("sentence", pattern, key);
        // Catch boilerplate leads even when each ending names a different model.
        if (cjk && pattern.length >= 20)
          record("sentence", pattern.slice(0, 12) + "…", key);
        else if (tokens.length >= 9)
          record(
            "sentence",
            pattern.split(" ").slice(0, 6).join(" ") + "…",
            key,
          );
      }
    }
  }
  scan(page.presentation?.headline, null);
  scan(page.presentation?.summary, null);
  for (const b of page.blocks) {
    scan(b.heading, b.key);
    scan(b.body, b.key);
    for (const i of b.items ?? []) {
      scan(i.title, b.key);
      scan(i.body, b.key);
      if (/^\d[\d,.]*$/.test(i.body.trim()))
        scan(i.title + " " + i.body, b.key);
    }
    for (const faq of b.faq ?? []) {
      scan(faq.question, b.key);
      scan(faq.answer, b.key);
      scan(faq.detail, b.key);
    }
    for (const column of b.table?.columns ?? []) scan(column, b.key);
    for (const row of b.table?.rows ?? []) {
      for (const [index, cell] of row.entries()) {
        scan(cell, b.key);
        if (/^\d[\d,.]*$/.test(cell.trim())) {
          scan((b.table?.columns[index] ?? "") + " " + cell, b.key);
          if (index === 1) scan(row[0] + " " + cell, b.key);
        }
      }
    }
  }
  const findings: Finding[] = [];
  const groups = new Set<string>();
  for (const { kind, keys, label } of [...seen.values()]
    .filter((x) => x.keys.size >= 3)
    .sort((a, b) => b.keys.size - a.keys.size)) {
    const list = [...keys];
    const group = kind + JSON.stringify(list);
    if (groups.has(group)) continue;
    groups.add(group);
    const location = list
      .slice(0, 4)
      .map((k) => k ?? "hero")
      .join(", ");
    // No unrestricted page text in instructions. Only matched numeric units
    // and schema-bounded block keys are useful to the reviewer.
    const subject =
      kind === "claim"
        ? "Numeric claim " + label.slice(0, 36)
        : "Sentence pattern";
    findings.push({
      code: "repetition",
      severity: "warning",
      blockKey: list[1],
      recommendation:
        subject +
        " appears in " +
        keys.size +
        " sections (" +
        location +
        "). Keep it in the strongest evidence section. Give the other blocks distinct buyer questions, preserving required specifications, confirmed values and references.",
    });
    if (findings.length >= 3) break;
  }
  return findings;
}
