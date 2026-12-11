import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

async function main() {
  const { SHIPPED_SKILL_IDS, listShippedSkills } = await import(
    "../server/src/services/skill-registry.service.ts"
  );
  const { renderSkillDemoCss, renderSkillLiveDemo } = await import(
    "../server/src/services/skill-demo.service.ts"
  );

  const bundles = listShippedSkills();
  if (bundles.length !== SHIPPED_SKILL_IDS.length) {
    throw new Error(
      `Skill count mismatch: loaded ${bundles.length}, expected ${SHIPPED_SKILL_IDS.length}`,
    );
  }

  let demoCount = 0;
  for (const bundle of bundles) {
    const { manifest, copyRules, bundleHash } = bundle;
    const copyBytes = Buffer.byteLength(copyRules, "utf8");
    if (copyBytes > 4000) {
      throw new Error(
        `${manifest.id} copyRules exceeds 4000B budget (${copyBytes}B)`,
      );
    }
    const packCssPath = path.join(
      root,
      "server/builder",
      `pack-${manifest.pack}.css`,
    );
    if (!fs.existsSync(packCssPath)) {
      throw new Error(`${manifest.id} missing pack CSS: ${packCssPath}`);
    }
    const demoCss = renderSkillDemoCss(manifest.id);
    if (/@import|url\(/i.test(demoCss)) {
      throw new Error(`${manifest.id} demo.css contains forbidden @import or url()`);
    }
    for (const pageKey of ["home", "product", "oem"]) {
      const demo = renderSkillLiveDemo(manifest.id, pageKey);
      if (/<script\b/i.test(demo.html)) {
        throw new Error(`${manifest.id}/${pageKey} demo contains <script>`);
      }
      if (!demo.html.includes(`pack-${manifest.pack}`)) {
        throw new Error(
          `${manifest.id}/${pageKey} demo missing pack-${manifest.pack} class`,
        );
      }
      demoCount++;
    }
    console.log(
      `[OK] ${manifest.id}@${manifest.version} (${manifest.tier}/${manifest.category}) | pack=${manifest.pack} | copy=${copyBytes}B | hash=${bundleHash.slice(0, 12)} | 3 live demos verified`,
    );
  }

  console.log(
    `\nSkill Factory Gate PASSED: ${bundles.length} bundles, ${demoCount} live demos verified.`,
  );
}

main().catch((err) => {
  console.error("Skill Factory Gate FAILED:", err);
  process.exit(1);
});
