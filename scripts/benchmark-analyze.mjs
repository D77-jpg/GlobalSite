#!/usr/bin/env node
/**
 * Offline B2B benchmark validator & quantitative aggregator (S39c).
 * Validates copy-free benchmark profiles against site_profile.schema.json
 * and computes module frequencies, conversion medians, and visual clusters.
 *
 * Usage:
 *   node scripts/benchmark-analyze.mjs [dir]
 * Default dir: docs/benchmarks/v0.1-industrial
 */
import fs from "node:fs";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

const targetDir = path.resolve(
  process.argv[2] || "docs/benchmarks/v0.1-industrial",
);
const schemaPath = path.join(targetDir, "site_profile.schema.json");
const csvPath = path.join(targetDir, "benchmark_sites.csv");
const profilesDir = path.join(targetDir, "profiles");
const outPath = path.join(targetDir, "summary.json");

const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

const csvLines = fs
  .readFileSync(csvPath, "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .filter(Boolean);
const csvIds = new Set(csvLines.map((line) => line.split(",")[0].trim()));

const files = fs
  .readdirSync(profilesDir)
  .filter((f) => f.endsWith(".json"))
  .sort();

const profiles = [];
const errors = [];

for (const file of files) {
  const full = path.join(profilesDir, file);
  const data = JSON.parse(fs.readFileSync(full, "utf8"));
  if (!validate(data)) {
    errors.push({ file, errors: validate.errors });
  }
  if (!csvIds.has(data.siteId)) {
    errors.push({ file, errors: [`siteId '${data.siteId}' missing from CSV`] });
  }
  profiles.push(data);
}

for (const id of csvIds) {
  if (!profiles.some((p) => p.siteId === id)) {
    errors.push({ file: `${id}.json`, errors: ["missing profile file"] });
  }
}

if (errors.length > 0) {
  console.error("Benchmark validation FAILED:");
  for (const e of errors) {
    console.error(`- ${e.file}:`, JSON.stringify(e.errors, null, 2));
  }
  process.exit(1);
}

function median(nums) {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2))
    : sorted[mid];
}

function avg(nums) {
  if (!nums.length) return 0;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
}

function countBy(items) {
  const counts = {};
  for (const item of items) {
    counts[item] = (counts[item] || 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  );
}

function summarizeGroup(list) {
  const n = list.length;
  const pageTypes = ["home", "plp", "pdp", "aboutFactory", "contactRfq"];
  const pageBlockStats = {};

  for (const pt of pageTypes) {
    const blockCounts = {};
    for (const p of list) {
      const uniqueBlocks = new Set(p.pages[pt].blockSequence);
      for (const b of uniqueBlocks) {
        blockCounts[b] = (blockCounts[b] || 0) + 1;
      }
    }
    const entries = Object.entries(blockCounts)
      .map(([block, count]) => ({
        block,
        count,
        rate: Number(((count / n) * 100).toFixed(1)),
      }))
      .sort((a, b) => b.rate - a.rate || a.block.localeCompare(b.block));

    pageBlockStats[pt] = {
      medianSections: median(list.map((p) => p.pages[pt].totalSectionCount)),
      medianCtas: median(list.map((p) => p.pages[pt].ctaCountOnPage)),
      specTableRate: Number(
        (
          (list.filter((p) => p.pages[pt].hasComparisonOrSpecTable).length /
            n) *
          100
        ).toFixed(1),
      ),
      faqRate: Number(
        ((list.filter((p) => p.pages[pt].hasFaq).length / n) * 100).toFixed(1),
      ),
      coreSkeletonGe70: entries.filter((e) => e.rate >= 70),
      optional30To69: entries.filter((e) => e.rate >= 30 && e.rate < 70),
      allBlocks: entries,
    };
  }

  return {
    sampleCount: n,
    sites: list.map((p) => p.siteId),
    navigation: {
      medianTopNavItems: median(
        list.map((p) => p.informationArchitecture.topNavItemCount),
      ),
      medianClicksToTarget: median(
        list.map(
          (p) => p.informationArchitecture.maxClicksToCoreProductOrCapability,
        ),
      ),
      navStyleDistribution: countBy(
        list.map((p) => p.informationArchitecture.navStyle),
      ),
      headerRfqButtonRate: Number(
        (
          (list.filter((p) => p.informationArchitecture.hasHeaderRfqButton)
            .length /
            n) *
          100
        ).toFixed(1),
      ),
    },
    conversion: {
      medianRfqRequiredFields: median(
        list.map((p) => p.conversionMechanics.rfqFormRequiredFieldsCount),
      ),
      fileUploadInRfqRate: Number(
        (
          (list.filter((p) => p.conversionMechanics.supportsFileUploadInRfq)
            .length /
            n) *
          100
        ).toFixed(1),
      ),
      avgTrustProofsOnHome: avg(
        list.map((p) => p.conversionMechanics.trustProofCountOnHome),
      ),
      aboveTheFoldDesktopRate: Number(
        (
          (list.filter((p) => p.conversionMechanics.aboveTheFoldCtaDesktop)
            .length /
            n) *
          100
        ).toFixed(1),
      ),
      aboveTheFoldMobileRate: Number(
        (
          (list.filter((p) => p.conversionMechanics.aboveTheFoldCtaMobile)
            .length /
            n) *
          100
        ).toFixed(1),
      ),
      heroPrimaryCtaDistribution: countBy(
        list.map((p) => p.conversionMechanics.heroPrimaryCtaIntent),
      ),
      heroSecondaryCtaDistribution: countBy(
        list.map((p) => p.conversionMechanics.heroSecondaryCtaIntent),
      ),
      trustProofTypeFrequency: countBy(
        list.flatMap((p) => p.conversionMechanics.trustProofTypes),
      ),
      datasheetDownloadRate: Number(
        (
          (list.filter((p) => p.conversionMechanics.hasDatasheetOrCadDownload)
            .length /
            n) *
          100
        ).toFixed(1),
      ),
      showsLeadTimeOrMoqRate: Number(
        (
          (list.filter((p) => p.conversionMechanics.showsLeadTimeOrMoq).length /
            n) *
          100
        ).toFixed(1),
      ),
    },
    visualClusters: {
      typography: countBy(
        list.map((p) => p.visualSystem.mappedComposition.typography),
      ),
      palette: countBy(
        list.map((p) => p.visualSystem.mappedComposition.palette),
      ),
      radius: countBy(list.map((p) => p.visualSystem.mappedComposition.radius)),
      surface: countBy(
        list.map((p) => p.visualSystem.mappedComposition.surface),
      ),
      productLayout: countBy(
        list.map((p) => p.visualSystem.mappedComposition.productLayout),
      ),
      heroLayout: countBy(list.map((p) => p.visualSystem.heroLayout)),
      pack: countBy(
        list.map((p) => p.visualSystem.mappedComposition.pack || "none"),
      ),
      sectionToneAlternationRate: Number(
        (
          (list.filter((p) => p.visualSystem.sectionToneAlternation).length /
            n) *
          100
        ).toFixed(1),
      ),
    },
    smeAdaptability: {
      avgScoreOutOf5: avg(
        list.map((p) => p.materialDegradationAssessment.smeAdaptabilityScore),
      ),
      medianMinPhotosForHome: median(
        list.map(
          (p) => p.materialDegradationAssessment.minPhotosForCredibleHome,
        ),
      ),
      worksWithoutVideoRate: Number(
        (
          (list.filter(
            (p) => p.materialDegradationAssessment.worksWithoutVideoOr3d,
          ).length /
            n) *
          100
        ).toFixed(1),
      ),
    },
    antiPatternsObserved: countBy(
      list.flatMap((p) => p.antiPatternsObserved),
    ),
    pageBlockStats,
  };
}

const tracks = [...new Set(profiles.map((p) => p.classification.track))].sort();
const summary = {
  generatedAt: new Date().toISOString().slice(0, 10),
  cohort: path.basename(targetDir),
  totalSites: profiles.length,
  all: summarizeGroup(profiles),
  byTrack: Object.fromEntries(
    tracks.map((t) => [
      t,
      summarizeGroup(profiles.filter((p) => p.classification.track === t)),
    ]),
  ),
};

fs.writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(
  `OK: validated ${profiles.length} benchmark profiles -> ${path.relative(process.cwd(), outPath)}`,
);
