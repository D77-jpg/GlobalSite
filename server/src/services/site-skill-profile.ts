import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { AppError } from "../errors";
import {
  getShippedSkill,
  getShippedSkillByPack,
} from "./skill-registry.service";

export type DesignPack = "precision" | "atelier" | "monolith" | "flagship";
const ALLOWED_PACKS = new Set<string>(["precision", "atelier", "monolith", "flagship"]);

/**
 * S45 T3 + S49-2: deterministic industry-to-pack mapping used at `design` queue & prompt
 * time so two directions receive contrasting, allowlisted pack rules before
 * `site.designDirection` exists. Honors explicit `site.skillId` from the S49-2 Skill Registry.
 */
export function recommendedDesignPacks(site: {
  skillId?: string | null;
  storefrontTheme?: string | null;
  plan?: { strategy?: { buyingJourney?: string | null } | null } | null;
}): {
  primary: DesignPack | null;
  alternate: DesignPack | null;
  packs: DesignPack[];
} {
  const dedupe = (list: Array<DesignPack | null>): DesignPack[] => {
    const out: DesignPack[] = [];
    for (const p of list) {
      if (p && !out.includes(p)) out.push(p);
    }
    return out;
  };
  if (site.skillId) {
    const bundle = getShippedSkill(site.skillId);
    if (bundle) {
      const primary = bundle.manifest.pack;
      const alternate: DesignPack =
        primary === "flagship"
          ? "precision"
          : primary === "precision"
            ? "flagship"
            : primary === "atelier"
              ? "flagship"
              : "flagship";
      return { primary, alternate, packs: dedupe([primary, alternate]) };
    }
  }
  if (site.storefrontTheme === "flagship-editorial") {
    return { primary: "flagship", alternate: "precision", packs: ["flagship", "precision"] };
  }
  if (site.storefrontTheme === "precision-industrial") {
    return { primary: "precision", alternate: "flagship", packs: ["precision", "flagship"] };
  }
  if (site.storefrontTheme === "editorial-brand") {
    return { primary: "atelier", alternate: "flagship", packs: ["atelier", "flagship"] };
  }
  const journey = site.plan?.strategy?.buyingJourney;
  if (journey === "technical-selection") {
    return {
      primary: "flagship",
      alternate: "precision",
      packs: dedupe(["flagship", "precision"]),
    };
  }
  if (journey === "configured-sourcing") {
    // Primary: clean light cobalt base composition (no pack); Alternate: dark graphite precision pack.
    return {
      primary: null,
      alternate: "precision",
      packs: dedupe([null, "precision"]),
    };
  }
  if (journey === "visual-selection") {
    return {
      primary: "atelier",
      alternate: "flagship",
      packs: dedupe(["atelier", "flagship"]),
    };
  }
  if (journey === "consultation") {
    return {
      primary: "flagship",
      alternate: "monolith",
      packs: dedupe(["flagship", "monolith"]),
    };
  }
  return { primary: null, alternate: null, packs: [] };
}

/**
 * S37 §4.1 + S49-2: loads reviewed, allowlisted style-pack or Skill Registry guidance.
 * Never accepts arbitrary paths or remote URLs.
 */
export function packSkillGuidance(packOrSkillId?: string | null): string {
  if (!packOrSkillId) return "";
  try {
    const bySkill = getShippedSkill(packOrSkillId);
    if (bySkill) return bySkill.copyRules;
    if (!ALLOWED_PACKS.has(packOrSkillId)) return "";
    const byPack = getShippedSkillByPack(packOrSkillId);
    if (byPack) return byPack.copyRules;
    const file = path.resolve(
      __dirname,
      "../../agent-skills/packs/" + packOrSkillId + ".md",
    );
    if (!fs.existsSync(file)) return "";
    const text = fs.readFileSync(file, "utf8").trim();
    if (!text || Buffer.byteLength(text) > 4000) return "";
    return text;
  } catch {
    return "";
  }
}

/**
 * S49-C1: Distills a Skill bundle's structured blueprint.json + art_direction.json
 * into a concise runtime Creative Director brief so the Agent consumes all 5 parts
 * of the Skill bundle (not just copyRules .md) while retaining full creative freedom.
 */
export function skillBlueprintDirective(packOrSkillId?: string | null): string {
  if (!packOrSkillId) return "";
  const bundle =
    getShippedSkill(packOrSkillId) ?? getShippedSkillByPack(packOrSkillId);
  if (!bundle) return "";
  const { manifest, blueprint, artDirection } = bundle;
  const pageSummary = Object.entries(blueprint.pageBlueprints)
    .slice(0, 6)
    .map(([kind, cfg]) => {
      const hero =
        typeof (cfg as any).hero === "string"
          ? `hero=${(cfg as any).hero}`
          : typeof (cfg as any).surface === "string"
            ? `surface=${(cfg as any).surface}`
            : "";
      return hero ? `${kind}(${hero})` : kind;
    })
    .join(", ");
  const lenses = Object.keys(artDirection.lenses).join("/");
  const genomeDirectives = [
    blueprint.headerGenomePool?.length
      ? `headerGenomePool=[${blueprint.headerGenomePool.join("|")}]`
      : "",
    blueprint.heroGenomePool?.length
      ? `heroGenomePool=[${blueprint.heroGenomePool.join("|")}]`
      : "",
    blueprint.industryDecisionModules?.length
      ? `industryDecisionModules=[${blueprint.industryDecisionModules.join(", ")}]`
      : "",
    blueprint.benchmarkAnchors?.length
      ? `benchmarkPatternAnchors=[${blueprint.benchmarkAnchors.join(", ")}]`
      : "",
  ]
    .filter(Boolean)
    .join("; ");
  return [
    `Active Skill Blueprint [${manifest.id}@${manifest.version}]:`,
    `maxHomeBlocks=${blueprint.maxHomeBlocks}, targetHomeWords=${blueprint.targetHomeWords[0]}-${blueprint.targetHomeWords[1]}, toneCadence=[${blueprint.toneCadence.join(" -> ")}].`,
    genomeDirectives ? `Modular Genome & Decision Modules (S51): ${genomeDirectives}.` : "",
    pageSummary ? `Page role differentiation: ${pageSummary}.` : "",
    `3-lens photography baseline (${lenses}); default palette reference=${artDirection.defaultPalette}.`,
    `Pick a fresh combination from headerGenomePool x heroGenomePool + original creative tokens so two companies in the same sector never look cloned—treat this Skill as industry taste & conversion mastery, NEVER as a rigid clone template.`,
  ]
    .filter(Boolean)
    .join(" ");
}

// Reviewed, pinned guidance shipped with the application. No dynamic remote skills,
// file paths from users, third-party scripts or unbounded code execution.
export function siteSkillProfile(
  pack?: string | null | ReadonlyArray<string | null | undefined>,
) {
  try {
    const base = fs.readFileSync(
      path.resolve(__dirname, "../../agent-skills/brand-site.md"),
      "utf8",
    );
    if (!base.trim() || Buffer.byteLength(base) > 17000)
      throw new Error("INVALID_PROFILE");
    const rawList = Array.isArray(pack) ? pack : [pack];
    const uniquePacks: string[] = [];
    for (const item of rawList) {
      if (!item) continue;
      const resolvedPack =
        getShippedSkill(item)?.manifest.pack ??
        (ALLOWED_PACKS.has(item) ? item : null);
      if (resolvedPack && !uniquePacks.includes(resolvedPack)) {
        uniquePacks.push(resolvedPack);
      }
    }
    const extras = uniquePacks
      .map((p) => packSkillGuidance(p))
      .filter(Boolean);
    const guidance = extras.length
      ? base.trimEnd() + "\n\n" + extras.join("\n\n") + "\n"
      : base;
    return {
      version: "brand-site-v4",
      hash: createHash("sha256").update(guidance).digest("hex"),
      guidance,
    };
  } catch {
    throw new AppError(409, "AGENT_SKILLS_UNAVAILABLE");
  }
}
