import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { renderStaticPage } from "../src/services/static-template.service";
import { buildStatic, unpack } from "../src/services/static-builder.service";

import { reviewPage } from "../src/services/review-page.service";
import { fixture, furnished } from "./s65d-fixture";
const digest = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
test("S65-D immutable main baseline", async () => {
  const s = fixture();
  const html = s.pages.map((p) => renderStaticPage(s, p)).join("\n");
  const { files } = await buildStatic(s);
  // Frozen before editing, from main 3347793. Includes home and all six inner route types.
  assert.equal(
    digest(html),
    "240d7ebcf331ed2c836b47cdc51cf6e8d012072cee10f2849276b65a51f9f48a",
  );
  assert.equal(
    digest(files["assets/site.css"]),
    "612e5db5f2740787b17a8c96b60431861c876f6f57de4f54d4230e66991a227a",
  );
  assert.equal(
    digest(
      Object.keys(files)
        .sort()
        .filter((k) => k.endsWith(".html"))
        .map((k) => Buffer.from(files[k]).toString())
        .join("\n"),
    ),
    "57c434c8355857fb5680970a83cb4d8a3c53290bfbb595c6ee8e7a58f09726c6",
  );
  assert.equal(files["assets/storefront-interact.js"], undefined);
  assert.equal(files["assets/editorial-v2.css"], undefined);
});

test("S65-D category filters and comparison derive exclusively from public model rows", () => {
  const s = furnished();
  s.products![0].category = 'Workshop "><img onerror=x>';
  s.pages[2].blocks[2].table!.rows.push([
    "Buying note",
    "Internal note: do not publish",
  ]);
  const html = renderStaticPage(s, s.pages[1]);
  assert.match(html, /sf-facets/);
  assert.match(html, /sf-compare/);
  assert.equal(html.match(/data-sf-model=/g)?.length, 4);
  assert.match(html, /data-sf-rows="[^"]*420 mm/);
  assert.doesNotMatch(html, /<img onerror|Internal note: do not publish/);
  assert.match(html, /data-view="list"/);
});
test("S65-D product gallery and purchasing panel respect revision, status, product and document scope", () => {
  const s = furnished();
  const p = s.pages[2];
  const html = renderStaticPage(s, p);
  for (const piece of [
    "sf-stage",
    "sf-lightbox",
    "sf-decision",
    "sf-terms",
    "24 sets",
    "6 weeks",
    "Test record",
    "420 mm",
    "sf-sheet",
    "/assets/forma.pdf",
    "https://wa.me/",
    "mailto:",
    "Overview",
    "Specs",
    "Compliance &amp; Docs",
    "Ordering",
  ])
    assert.ok(html.includes(piece), piece);
  assert.doesNotMatch(
    html,
    /Other product|Old revision|Private draft|<img[^>]*\.pdf/,
  );
  assert.equal(html.match(/data-pdp-thumb/g)?.length, 2);
  assert.ok(html.indexOf("sf-gallery") < html.indexOf("sf-decision"));
  assert.doesNotMatch(
    renderStaticPage(s, s.pages[3]),
    /sf-sheet|24 sets|6 weeks/,
  );
});
test("S65-D never borrows sibling photos and can surface a model's matrix without a specs block", () => {
  const s = furnished();
  const p = s.pages[3];
  p.blocks = p.blocks.filter((b) => b.type !== "image");
  s.products![1].assetIds = [];
  p.blocks.find((b) => b.type === "specs")!.type = "spec-matrix";
  const html = renderStaticPage(s, p);
  assert.doesNotMatch(html, /data-sf-gallery/);
  assert.match(html, /pdp-hero-specs[\s\S]*?640 mm/);
  const catalog = renderStaticPage(s, s.pages[1]);
  assert.match(catalog, /data-sf-model="Forma 2"[^>]+640 mm/);
});
test("S65-D workshop and editorial layouts reuse approved source fields and keep canvas anchors", () => {
  const s = furnished();
  for (const p of s.pages.slice(6, 8)) {
    const html = renderStaticPage(s, p, { canvas: true });
    assert.match(html, /capability-tabs/);
    assert.match(html, /engineering-diagram/);
    assert.match(html, /block:workflow:heading/);
    assert.match(html, /Sampling[\s\S]+Inspection[\s\S]+Production/);
    assert.doesNotMatch(html, /<script|\sstyle=/);
  }
  for (const p of s.pages.slice(8)) {
    const html = renderStaticPage(s, p);
    assert.match(html, /editorial-feature/);
    assert.match(html, /trust-dossier/);
    assert.match(html, /Inspection report/);
  }
});
test("S65-D static preview retains all panels, without scripts or hidden copy", () => {
  const s = furnished();
  const html = renderStaticPage(s, s.pages[2], { preview: true, canvas: true });
  assert.doesNotMatch(
    html,
    /<script|<style|\sstyle=|role="tab"|class="sf-panel"[^>]*hidden/,
  );
  assert.match(html, /data-canvas-field="block:hero:image"/);
  assert.match(html, /Applications/);
  assert.match(html, /Technical data/);
  assert.match(html, /Product dimensions/);
  const catalog = renderStaticPage(s, s.pages[1], {
    canvas: true,
    preview: true,
  });
  assert.match(catalog, /data-category-filter/);
  assert.match(catalog, /data-product-search/);
  assert.doesNotMatch(catalog, /<script|data-sf-model/);
  const noPack = fixture();
  noPack.site.designDirection!.composition!.headerBehavior =
    "transparent-overlay";
  assert.match(renderStaticPage(noPack, noPack.pages[1]), /sf-overlay/);
});
test("S65-D keeps a legacy pack-only home static and requires an explicit opt-in for its overlay", () => {
  const s = fixture("precision");
  s.pages = s.pages.slice(0, 1);
  assert.doesNotMatch(
    renderStaticPage(s, s.pages[0]),
    /sf-site|storefront-interact/,
  );
  s.site.designDirection!.composition!.headerBehavior = "transparent-overlay";
  const html = renderStaticPage(s, s.pages[0]);
  assert.match(html, /sf-overlay/);
  assert.match(html, /storefront-interact\.js/);
  assert.doesNotMatch(
    renderStaticPage(s, s.pages[0], { preview: true }),
    /<script/,
  );
});
test("S65-D precision leaves fallback headings free of forced Latin font preloads", () => {
  const s = fixture("precision");
  const preload = /rel="preload"[^>]+barlow-condensed-700/;
  assert.match(renderStaticPage(s, s.pages[0]), preload);
  for (const lang of ["ar", "zh", "ja"]) {
    s.site.language = lang;
    for (const page of [s.pages[0], s.pages[2]]) {
      const html = renderStaticPage(s, page);
      assert.doesNotMatch(html, preload);
      assert.match(html, /href="\/assets\/site\.css"/);
    }
  }
});
test("S65-D Astro packages the fixed interaction asset only for public builds with strict executable CSP", async () => {
  const s = fixture("precision");
  const { body } = await buildStatic(s);
  const files = unpack(body);
  const script = await fs.readFile(
    path.resolve(__dirname, "../builder/storefront-interact.js"),
  );
  assert.deepEqual(Buffer.from(files["assets/storefront-interact.js"]), script);
  assert.doesNotMatch(
    script.toString(),
    /\b(?:fetch|eval|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|cookie|innerHTML|outerHTML|insertAdjacentHTML|Function|importScripts)\b|https?:\/\//,
  );
  const html = Buffer.from(files["models/index.html"]).toString();
  assert.match(html, /script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(
    html,
    /unsafe-inline|unsafe-eval|<style|\sstyle=|\son\w+=/,
  );
  assert.match(
    html,
    /<script defer src="\/assets\/storefront-interact\.js"><\/script>/,
  );
  assert.doesNotMatch(
    html.replace(/<script type="application\/ld\+json">.*?<\/script>/g, ""),
    /<script(?![^>]*\ssrc=)/,
  );
  assert.match(html, /href="\/assets\/editorial-v2\.css"/);
  assert.ok(
    Buffer.from(files["assets/editorial-v2.css"]).includes(".sf-catalog"),
  );
  assert.ok(!Buffer.from(files["assets/site.css"]).includes(".sf-catalog"));
  assert.doesNotMatch(
    Buffer.from(files["index.html"]).toString(),
    /editorial-v2|storefront-interact/,
  );
  const shared = reviewPage(files, s.pages, 1);
  assert.match(shared.css, /\.sf-catalog/);
  assert.doesNotMatch(shared.html, /<script|storefront-interact/);
  const review = await buildStatic(s, undefined, "review");
  assert.equal(review.files["assets/storefront-interact.js"], undefined);
  assert.doesNotMatch(
    Buffer.from(review.files["models/index.html"]).toString(),
    /<script/,
  );
});
