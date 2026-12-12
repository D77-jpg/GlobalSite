import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  renderStaticPage,
  type Snapshot,
  type SnapshotBlock,
} from "../src/services/static-template.service";
import { buildStatic } from "../src/services/static-builder.service";

function questions(key: string, count: number): SnapshotBlock {
  return {
    key,
    type: "faq",
    heading: "Buying questions",
    faq: Array.from({ length: count }, (_, i) => ({
      question: `How do I request ${key} option ${i + 1}?`,
      answer: "Share your project requirements with the team.",
      detail: "Include your drawings & measurements.",
    })),
  };
}

function sample(pack?: string): Snapshot {
  return {
    site: {
      name: "Example Works",
      templateId: "adaptive",
      language: "en",
      buyerProfile: { businessModel: "wholesale" },
      designDirection: {
        composition: {
          version: "v1",
          typography: "technical",
          palette: "obsidian",
          navigation: "catalogue",
          productLayout: "cards",
          radius: "sharp",
          ...(pack ? { pack } : {}),
        },
      },
    },
    pages: [
      {
        type: "home",
        path: "/",
        title: "Industrial equipment",
        metaDescription: "Buying advice for industrial equipment.",
        presentation: { primaryActionTarget: "inquiry" },
        blocks: [
          questions("short", 4),
          questions("long", 5),
          questions("more", 7),
        ],
      },
    ],
    facts: [],
    assets: {},
    settings: { canonicalBaseUrl: "https://example.invalid" },
    createdAt: "2026-12-12T00:00:00Z",
  };
}

test("S63: only the first question of each long FAQ opts in, with one native disclosure per answer", () => {
  for (const pack of ["precision", "flagship", "atelier", "monolith"]) {
    const s = sample(pack);
    const html = renderStaticPage(s, s.pages[0]);
    const disclosures =
      html.match(/<details[^>]*><summary>How do I request[^]*?<\/details>/g) ??
      [];
    assert.equal(disclosures.length, 16, pack);
    assert.deepEqual(
      disclosures.flatMap((d, i) =>
        d.startsWith("<details data-mobile-faq>") ? [i] : [],
      ),
      [4, 9],
      pack,
    );
    for (const item of disclosures) {
      assert.doesNotMatch(item, /<details[^>]*\bopen\b/);
      assert.match(item, /<p>Include your drawings &amp; measurements\.<\/p>/);
    }
  }
});

test("S63: no pack keeps the original FAQ markup and exact stylesheet and script bytes", async () => {
  const s = sample();
  const html = renderStaticPage(s, s.pages[0]);
  assert.match(
    html,
    /<details><summary>How do I request long option 1\?<\/summary>/,
  );
  assert.doesNotMatch(html, /data-mobile-faq/);
  const { files } = await buildStatic(s);
  const original = (name: string) =>
    readFile(path.resolve(__dirname, "../builder", name));
  const compact = (buf: Buffer) =>
    buf
      .toString()
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^[ \t]+/gm, "")
      .replace(/\r?\n+/g, "\n")
      .trim();
  const expected = (
    await Promise.all(["site.css", "composition.css"].map(original))
  )
    .map(compact)
    .join("\n");
  assert.equal(
    Buffer.from(files["assets/site.css"]).equals(Buffer.from(expected)),
    true,
  );
  assert.equal(
    Buffer.from(files["assets/inquiry.js"]).equals(
      await original("inquiry.js"),
    ),
    true,
  );
});
