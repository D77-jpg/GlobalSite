import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildImagePrompt } from "../src/services/image-studio.service";
import { packSkillGuidance, siteSkillProfile } from "../src/services/site-skill-profile";
import { renderStaticPage, type Snapshot } from "../src/services/static-template.service";

const P1 = "1".repeat(24);
const P2 = "2".repeat(24);

function sampleSnapshot(pack?: "flagship" | "precision"): Snapshot {
  return {
    site: {
      name: "Keller Flow Systems",
      language: "en",
      templateId: "adaptive",
      buyerProfile: { targetAudience: "OEM skid builders" },
      designDirection: {
        composition: {
          version: "v1",
          typography: "sans",
          palette: "obsidian",
          navigation: "catalogue",
          productLayout: "gallery",
          surface: "light",
          headerStyle: "minimal",
          radius: "sharp",
          ...(pack ? { pack } : {}),
        },
      },
    },
    products: [
      { id: P1, name: "KV-3000 Ball Valve", category: "Ball valves", assetIds: [] },
      { id: P2, name: "KV-900 Sanitary Valve", category: "Sanitary valves", assetIds: [] },
    ],
    facts: [
      {
        id: "f1",
        subjectType: "organization",
        type: "company.certification",
        value: "ISO 9001:2015 and PED 2014/68/EU",
        status: "confirmed",
      },
      {
        id: "f2",
        subjectType: "organization",
        type: "company.capacity",
        value: "38,000 CNC valve assemblies per year across 14 five-axis machining centers",
        status: "confirmed",
      },
      {
        id: "f3",
        subjectType: "organization",
        type: "company.email",
        value: "private@keller.example.invalid",
        status: "confirmed",
      },
      {
        id: "f4",
        subjectType: "organization",
        type: "company.leadTime",
        value: "UNCONFIRMED 3-day rush claim",
        status: "candidate",
      },
      {
        id: "pf1",
        subjectType: "product",
        subjectId: P1,
        type: "product.spec.pressureRating",
        value: "PN63 / Class 600",
        status: "confirmed",
      },
      {
        id: "pf2",
        subjectType: "product",
        subjectId: P1,
        type: "product.spec.bodyMaterial",
        value: "ASTM A351 CF8M 316L",
        status: "confirmed",
      },
      {
        id: "pf3",
        subjectType: "product",
        subjectId: P2,
        type: "product.spec.pressureRating",
        value: "PN16 hygienic loop",
        status: "confirmed",
      },
      {
        id: "pf4",
        subjectType: "product",
        subjectId: P2,
        type: "product.spec.bodyMaterial",
        value: "316L electropolished Ra <= 0.4 um",
        status: "confirmed",
      },
      {
        id: "pf5",
        subjectType: "product",
        subjectId: P2,
        type: "product.spec.unverified",
        value: "CANDIDATE_DO_NOT_SHOW",
        status: "candidate",
      },
    ],
    pages: [
      {
        id: "home1",
        type: "home",
        path: "/",
        title: "Keller Flow Systems",
        presentation: {
          headline: "Stainless valves, matched to the line.",
          summary: "Precision stainless valves built for process plants.",
        },
        blocks: [],
        refs: [],
      },
      {
        id: "prod1",
        type: "product",
        productId: P1,
        path: "/ball-valves/kv-3000",
        title: "KV-3000 Ball Valve",
        blocks: [],
        refs: [],
      },
      {
        id: "prod2",
        type: "product",
        productId: P2,
        path: "/sanitary-valves/kv-900",
        title: "KV-900 Sanitary Valve",
        blocks: [],
        refs: [],
      },
    ],
    assets: {},
    settings: { canonicalBaseUrl: "https://kellerflow.example" },
    createdAt: "2026-12-10T00:00:00Z",
  };
}

test("S49-1: flagship.md stays within 4000-byte skill budget and includes cross-page anti-repetition & 3-lens rules", () => {
  const raw = fs.readFileSync(
    path.resolve(__dirname, "../agent-skills/packs/flagship.md"),
    "utf8",
  );
  assert.ok(Buffer.byteLength(raw) <= 4000, `flagship.md byte length ${Buffer.byteLength(raw)} exceeds 4000`);
  const guidance = packSkillGuidance("flagship");
  assert.match(guidance, /Zero cross-page phrase recycling/i);
  assert.match(guidance, /3-lens visual/i);
  const profile = siteSkillProfile("flagship");
  assert.ok(profile.guidance.includes("Asymmetric left-text hero"));
});

test("S49-1: buildImagePrompt enforces 3-lens separation (dark campaign vs light-stone still-life vs daylight documentary)", () => {
  const hero = buildImagePrompt({
    subject: "Stainless steel three-piece industrial ball valve",
    composition: "campaign",
    palette: "obsidian",
  });
  const studio = buildImagePrompt({
    subject: "Stainless steel sanitary diaphragm valve",
    composition: "still-life",
    palette: "obsidian",
  });
  const workshop = buildImagePrompt({
    subject: "Five-axis CNC machining stainless valve body",
    composition: "detail",
    palette: "obsidian",
  });

  assert.match(hero, /right third/i);
  assert.match(hero, /left 45%/i);
  assert.match(hero, /chiaroscuro/i);

  assert.match(studio, /warm-alabaster|light architectural stone/i);
  assert.doesNotMatch(studio, /chiaroscuro/i);

  assert.match(workshop, /natural-daylight industrial documentary/i);
  assert.doesNotMatch(workshop, /chiaroscuro/i);
});

test("S49-1: flagship homepage renders verified trust bar & comparison matrix strictly from confirmed facts while unset pack stays unchanged", () => {
  const flagSnap = sampleSnapshot("flagship");
  const flagHtml = renderStaticPage(flagSnap, flagSnap.pages[0]);

  // Verified trust bar includes confirmed org standards & capacity, excludes candidate & email PII
  const trustBarMatch = flagHtml.match(/<section class="b2b-section flagship-trust-bar"[\s\S]*?<\/section>/);
  assert.ok(trustBarMatch, "expected flagship-trust-bar section");
  assert.match(trustBarMatch[0], /Certifications/);
  assert.doesNotMatch(trustBarMatch[0], /Verified Standards/);
  assert.doesNotMatch(trustBarMatch[0], /…|\.\.\./);
  assert.match(trustBarMatch[0], /ISO 9001:2015 and PED 2014\/68\/EU/);
  assert.match(trustBarMatch[0], /38,000 CNC valve assemblies per year<\/dd>/);
  assert.doesNotMatch(trustBarMatch[0], /UNCONFIRMED 3-day rush claim/);
  assert.doesNotMatch(trustBarMatch[0], /private@keller\.example\.invalid/);

  // Comparison matrix includes both models with links, add-to-inquiry buttons, confirmed specs only
  assert.match(flagHtml, /class="b2b-section flagship-compare-matrix"/);
  assert.match(flagHtml, /href="\/ball-valves\/kv-3000"/);
  assert.match(flagHtml, /href="\/sanitary-valves\/kv-900"/);
  assert.match(flagHtml, /PN63 \/ Class 600/);
  assert.match(flagHtml, /PN16 hygienic loop/);
  assert.match(flagHtml, new RegExp(`data-quote-add="${P1}"`));
  assert.doesNotMatch(flagHtml, /CANDIDATE_DO_NOT_SHOW/);

  // Unset pack must NOT emit flagship-only trust bar or comparison matrix
  const plainSnap = sampleSnapshot(undefined);
  const plainHtml = renderStaticPage(plainSnap, plainSnap.pages[0]);
  assert.doesNotMatch(plainHtml, /flagship-trust-bar/);
  assert.doesNotMatch(plainHtml, /flagship-compare-matrix/);
});
