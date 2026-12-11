import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { AppError, ensure } from "../errors";
import {
  AgentRun,
  AuditLog,
  Organization,
  OrganizationSkillEntitlement,
  Site,
} from "../models";
import { runIdentity, tenantContext } from "../models/tenant-context";
import { assertSiteEditable } from "./publication-lock.service";

/**
 * S49-2: Allowlisted, versioned, 5-in-1 Industry Skill Registry & Entitlement Engine.
 *
 * Security invariant: only reviewed skill bundle directories pinned in
 * `SHIPPED_SKILL_IDS` under `server/agent-skills/registry/` are ever loaded.
 * No dynamic remote URLs, user file paths, or code execution.
 */
export const SHIPPED_SKILL_IDS = [
  "industrial-flagship",
  "industrial-precision",
  "home-atelier",
  "architectural-monolith",
  "medtech-clinical",
  "energy-grid",
  "consumer-flagship",
  "auto-components",
] as const;

export type ShippedSkillId = (typeof SHIPPED_SKILL_IDS)[number];
export type SkillCategory =
  | "industrial"
  | "medtech_energy"
  | "consumer_home"
  | "architecture";
export type SkillTier = "free" | "pro" | "addon";
export type SkillUnlockReason =
  | "included_free"
  | "included_plan"
  | "entitlement_active"
  | "pro_plan_required"
  | "addon_required";

const bilingualText = z
  .object({
    en: z.string().trim().min(1).max(240),
    zh: z.string().trim().min(1).max(240),
  })
  .strict();

const skillManifestSchema = z
  .object({
    id: z.enum(SHIPPED_SKILL_IDS),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    pack: z.enum(["precision", "atelier", "monolith", "flagship"]),
    category: z.enum([
      "industrial",
      "medtech_energy",
      "consumer_home",
      "architecture",
    ]),
    storefrontTheme: z
      .enum([
        "precision-industrial",
        "editorial-brand",
        "wholesale-catalog",
        "flagship-editorial",
      ])
      .nullable(),
    tier: z.enum(["free", "pro", "addon"]),
    addonPriceUsd: z.number().int().positive().max(9999).nullable(),
    benchmarkRef: z.string().trim().min(1).max(80),
    copyRulesFile: z.string().trim().min(1).max(160),
    rtlReady: z.boolean(),
    supportedLanguages: z.array(z.string().trim().min(2).max(8)).min(1),
    recommendedForJourneys: z.array(
      z.enum([
        "technical-selection",
        "configured-sourcing",
        "visual-selection",
        "consultation",
      ]),
    ),
    name: bilingualText,
    tagline: bilingualText,
    industries: z.array(bilingualText).min(1).max(6),
    highlights: z.array(bilingualText).min(1).max(6),
  })
  .strict();

const skillBlueprintSchema = z.object({
  schemaVersion: z.string(),
  maxHomeBlocks: z.number().int().min(3).max(12),
  targetHomeWords: z.tuple([z.number().int(), z.number().int()]),
  toneCadence: z.array(z.string()).min(1),
  pageBlueprints: z.record(z.string(), z.record(z.string(), z.unknown())),
  headerGenomePool: z.array(z.string()).optional(),
  heroGenomePool: z.array(z.string()).optional(),
  industryDecisionModules: z.array(z.string()).optional(),
  benchmarkAnchors: z.array(z.string()).optional(),
});

const skillArtDirectionSchema = z.object({
  schemaVersion: z.string(),
  defaultPalette: z.string(),
  lenses: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const skillGuardrailsSchema = z.object({
  schemaVersion: z.string(),
  viewports: z.array(
    z.object({
      label: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  ),
  maxHorizontalOverflowPx: z.number().min(0),
  requireFullBleedHomeHero: z.boolean(),
  requireLeftAlignedDesktopHomeHero: z.boolean(),
  requireHiddenEmptyQuoteBar: z.boolean(),
  requireZeroEllipsisTrustBar: z.boolean(),
  minSingleProductCardWidthRatio: z.number().min(0).max(1),
  minBreadcrumbBottomPaddingPx: z.number().min(0),
  forbidPreviewInvalidFooter: z.boolean(),
});

export type SkillManifest = z.infer<typeof skillManifestSchema>;
export type SkillBlueprint = z.infer<typeof skillBlueprintSchema>;
export type SkillArtDirection = z.infer<typeof skillArtDirectionSchema>;
export type SkillGuardrails = z.infer<typeof skillGuardrailsSchema>;

export type LoadedSkillBundle = {
  manifest: SkillManifest;
  blueprint: SkillBlueprint;
  artDirection: SkillArtDirection;
  guardrails: SkillGuardrails;
  copyRules: string;
  bundleHash: string;
};

const REGISTRY_ROOT = path.resolve(__dirname, "../../agent-skills/registry");
const SKILLS_ROOT = path.resolve(__dirname, "../../agent-skills");

let cachedBundles: Map<string, LoadedSkillBundle> | null = null;

function readJsonStrict(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function loadAllSkillBundles(): Map<string, LoadedSkillBundle> {
  if (cachedBundles) return cachedBundles;
  const map = new Map<string, LoadedSkillBundle>();
  for (const id of SHIPPED_SKILL_IDS) {
    const dir = path.resolve(REGISTRY_ROOT, id);
    if (!dir.startsWith(REGISTRY_ROOT + path.sep)) {
      throw new AppError(500, "SKILL_REGISTRY_CORRUPT");
    }
    const manifest = skillManifestSchema.parse(
      readJsonStrict(path.join(dir, "manifest.json")),
    );
    ensure(manifest.id === id, 500, "SKILL_REGISTRY_CORRUPT");
    const blueprint = skillBlueprintSchema.parse(
      readJsonStrict(path.join(dir, "blueprint.json")),
    );
    const artDirection = skillArtDirectionSchema.parse(
      readJsonStrict(path.join(dir, "art_direction.json")),
    );
    const guardrails = skillGuardrailsSchema.parse(
      readJsonStrict(path.join(dir, "guardrails.json")),
    );
    const copyPath = path.resolve(dir, manifest.copyRulesFile);
    ensure(
      copyPath.startsWith(SKILLS_ROOT + path.sep) && fs.existsSync(copyPath),
      500,
      "SKILL_REGISTRY_CORRUPT",
    );
    const copyRules = fs.readFileSync(copyPath, "utf8").trim();
    ensure(
      copyRules.length > 0 && Buffer.byteLength(copyRules) <= 4000,
      500,
      "SKILL_REGISTRY_CORRUPT",
    );
    const bundleHash = createHash("sha256")
      .update(
        JSON.stringify({ manifest, blueprint, artDirection, guardrails }) +
          "\n" +
          copyRules,
      )
      .digest("hex");
    map.set(id, {
      manifest,
      blueprint,
      artDirection,
      guardrails,
      copyRules,
      bundleHash,
    });
  }
  cachedBundles = map;
  return map;
}

export function getShippedSkill(skillId: string): LoadedSkillBundle | null {
  return loadAllSkillBundles().get(skillId) ?? null;
}

export function getShippedSkillByPack(pack: string): LoadedSkillBundle | null {
  for (const bundle of loadAllSkillBundles().values()) {
    if (bundle.manifest.pack === pack) return bundle;
  }
  return null;
}

export function listShippedSkills(): LoadedSkillBundle[] {
  return [...loadAllSkillBundles().values()];
}

export type SkillEntitlementRow = {
  skillId: string;
  status: string;
  source?: string;
  expiresAt?: Date | string | null;
};

export function resolveSkillAccess(
  manifest: SkillManifest,
  orgPlan: "trial" | "starter" | "growth",
  entitlements: ReadonlyArray<SkillEntitlementRow>,
  now = new Date(),
): { unlocked: boolean; unlockReason: SkillUnlockReason } {
  const activeGrant = entitlements.find(
    (row) =>
      row.skillId === manifest.id &&
      row.status === "active" &&
      (!row.expiresAt || new Date(row.expiresAt).getTime() > now.getTime()),
  );
  if (activeGrant) {
    return { unlocked: true, unlockReason: "entitlement_active" };
  }
  if (manifest.tier === "free") {
    return { unlocked: true, unlockReason: "included_free" };
  }
  if (manifest.tier === "pro") {
    if (orgPlan === "starter" || orgPlan === "growth") {
      return { unlocked: true, unlockReason: "included_plan" };
    }
    return { unlocked: false, unlockReason: "pro_plan_required" };
  }
  return { unlocked: false, unlockReason: "addon_required" };
}

export function selfServeSkillUnlockAllowed(): boolean {
  if (process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK === "true") return true;
  if (process.env.ALLOW_SELF_SERVE_SKILL_UNLOCK === "false") return false;
  return process.env.NODE_ENV !== "production";
}

const SKILL_HERO_ASSETS: Record<ShippedSkillId, string> = {
  "industrial-flagship": "/assets/skills/flagship-hero.webp",
  "industrial-precision": "/assets/skills/precision-hero.webp",
  "home-atelier": "/assets/skills/atelier-hero.webp",
  "architectural-monolith": "/assets/skills/monolith-hero.webp",
  "medtech-clinical": "/assets/skills/medtech-hero.webp",
  "energy-grid": "/assets/skills/energy-hero.webp",
  "consumer-flagship": "/assets/skills/consumer-hero.webp",
  "auto-components": "/assets/skills/auto-hero.webp",
};

function summarizeBundle(
  bundle: LoadedSkillBundle,
  access: { unlocked: boolean; unlockReason: SkillUnlockReason },
) {
  const { manifest, blueprint, artDirection, guardrails, bundleHash } = bundle;
  return {
    id: manifest.id,
    version: manifest.version,
    pack: manifest.pack,
    category: manifest.category,
    previewHeroPath: SKILL_HERO_ASSETS[manifest.id],
    storefrontTheme: manifest.storefrontTheme,
    tier: manifest.tier,
    addonPriceUsd: manifest.addonPriceUsd,
    benchmarkRef: manifest.benchmarkRef,
    rtlReady: manifest.rtlReady,
    supportedLanguages: manifest.supportedLanguages,
    recommendedForJourneys: manifest.recommendedForJourneys,
    name: manifest.name,
    tagline: manifest.tagline,
    industries: manifest.industries,
    highlights: manifest.highlights,
    bundleHash: bundleHash.slice(0, 12),
    unlocked: access.unlocked,
    unlockReason: access.unlockReason,
    blueprintSummary: {
      maxHomeBlocks: blueprint.maxHomeBlocks,
      targetHomeWords: blueprint.targetHomeWords,
      pageTypes: Object.keys(blueprint.pageBlueprints),
    },
    artDirectionSummary: {
      defaultPalette: artDirection.defaultPalette,
      lenses: Object.keys(artDirection.lenses),
    },
    guardrailsSummary: {
      viewports: guardrails.viewports,
      requireFullBleedHomeHero: guardrails.requireFullBleedHomeHero,
      requireZeroEllipsisTrustBar: guardrails.requireZeroEllipsisTrustBar,
    },
  };
}

async function currentOrgPlanAndEntitlements() {
  const orgId = tenantContext()?.organizationId;
  ensure(orgId, 401, "AUTH_REQUIRED");
  const [org, entitlements] = await Promise.all([
    runIdentity(() =>
      Organization.findById(orgId).select("plan").lean<{ plan?: string }>(),
    ),
    OrganizationSkillEntitlement.find({ status: "active" })
      .select("skillId status source expiresAt")
      .lean<SkillEntitlementRow[]>(),
  ]);
  const plan =
    org?.plan === "starter" || org?.plan === "growth" ? org.plan : "trial";
  return { plan: plan as "trial" | "starter" | "growth", entitlements };
}

export async function listOrganizationSkills() {
  const { plan, entitlements } = await currentOrgPlanAndEntitlements();
  const items = listShippedSkills().map((bundle) =>
    summarizeBundle(
      bundle,
      resolveSkillAccess(bundle.manifest, plan, entitlements),
    ),
  );
  return {
    plan,
    selfServeUnlockEnabled: selfServeSkillUnlockAllowed(),
    items,
  };
}

export async function getOrganizationSkillDetail(skillId: string) {
  const bundle = getShippedSkill(skillId);
  ensure(bundle, 404, "SKILL_NOT_FOUND");
  const { plan, entitlements } = await currentOrgPlanAndEntitlements();
  const access = resolveSkillAccess(bundle.manifest, plan, entitlements);
  return {
    plan,
    selfServeUnlockEnabled: selfServeSkillUnlockAllowed(),
    skill: {
      ...summarizeBundle(bundle, access),
      blueprint: bundle.blueprint,
      artDirection: bundle.artDirection,
      guardrails: bundle.guardrails,
    },
  };
}

export async function setOrganizationSkillEntitlement(
  skillId: string,
  action: "grant" | "revoke",
  actorId: string,
  notes?: string,
) {
  ensure(selfServeSkillUnlockAllowed(), 403, "BILLING_CHECKOUT_REQUIRED");
  const bundle = getShippedSkill(skillId);
  ensure(bundle, 404, "SKILL_NOT_FOUND");
  const status = action === "grant" ? "active" : "revoked";
  await mongoose.connection.transaction(async (session) => {
    await OrganizationSkillEntitlement.findOneAndUpdate(
      { skillId },
      {
        $set: {
          skillId,
          source: "admin_grant",
          status,
          grantedBy: actorId,
          grantedAt: new Date(),
          ...(notes ? { notes } : {}),
        },
      },
      { upsert: true, new: true, session },
    );
    await AuditLog.create(
      [
        {
          action:
            action === "grant"
              ? "skill.entitlement.granted"
              : "skill.entitlement.revoked",
          actorId,
          targetId: skillId,
        },
      ],
      { session },
    );
  });
  return getOrganizationSkillDetail(skillId);
}

export async function selectSiteSkill(
  siteId: string,
  input: { skillId: string; revision: number },
  actorId: string,
) {
  const bundle = getShippedSkill(input.skillId);
  ensure(bundle, 404, "SKILL_NOT_FOUND");
  const { plan, entitlements } = await currentOrgPlanAndEntitlements();
  const access = resolveSkillAccess(bundle.manifest, plan, entitlements);
  ensure(access.unlocked, 403, "SKILL_ENTITLEMENT_REQUIRED");

  let result: any;
  await mongoose.connection.transaction(async (session) => {
    const before = await Site.findById(siteId).session(session);
    ensure(before, 404, "NOT_FOUND");
    ensure(before.revision === input.revision, 409, "REVISION_CONFLICT");
    if (
      before.skillId === bundle.manifest.id &&
      (!bundle.manifest.storefrontTheme ||
        before.storefrontTheme === bundle.manifest.storefrontTheme)
    ) {
      result = before;
      return;
    }
    await assertSiteEditable(siteId, session);
    ensure(
      !(await AgentRun.exists({ siteId, active: true }).session(session)),
      409,
      "STEP_BUSY",
    );
    const saved = await Site.findOneAndUpdate(
      { _id: siteId, revision: input.revision },
      {
        $set: {
          skillId: bundle.manifest.id,
          ...(bundle.manifest.storefrontTheme
            ? { storefrontTheme: bundle.manifest.storefrontTheme }
            : {}),
        },
        $inc: { revision: 1 },
      },
      { session, new: true },
    );
    ensure(saved, 409, "REVISION_CONFLICT");
    await AuditLog.create(
      [
        {
          action: "site.skill.selected",
          actorId,
          targetId: siteId,
        },
      ],
      { session },
    );
    result = saved;
  });
  return result;
}
