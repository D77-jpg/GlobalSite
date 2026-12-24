import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyBespokeSlotEdit,
  bespokeSectionRewriteInput,
  bespokeSlotPatchInput,
  listBespokeEditableSlots,
  readTrustedInteractRuntime,
} from "../src/services/bespoke-edit.service";

const ASSET_A = "660000000000000000000001";
const ASSET_B = "660000000000000000000002";

const SAMPLE_HTML = [
  `<section data-section-id="hero" class="nk-hero">`,
  `  <h1 data-editable="hero.title" class="display-xl">Original Title</h1>`,
  `  <p data-editable="hero.lead" class="lead-copy">Crafted in marine aluminum.</p>`,
  `  <img data-editable="hero.photo" src="asset://${ASSET_A}" alt="Bench view" class="hero-img" />`,
  `</section>`,
  `<section data-section-id="specs" class="nk-specs">`,
  `  <h2>Technical Specifications</h2>`,
  `</section>`,
].join("\n");

test("S66-D: listBespokeEditableSlots discovers text and image data-editable slots accurately", () => {
  const slots = listBespokeEditableSlots(SAMPLE_HTML);
  assert.equal(slots.length, 3);
  assert.deepEqual(slots[0], {
    key: "hero.title",
    tag: "h1",
    kind: "text",
    text: "Original Title",
  });
  assert.deepEqual(slots[1], {
    key: "hero.lead",
    tag: "p",
    kind: "text",
    text: "Crafted in marine aluminum.",
  });
  assert.deepEqual(slots[2], {
    key: "hero.photo",
    tag: "img",
    kind: "asset",
    assetId: ASSET_A,
    alt: "Bench view",
  });
});

test("S66-D: applyBespokeSlotEdit edits ONLY targeted slot losslessly and escapes HTML characters", () => {
  const editedText = applyBespokeSlotEdit(SAMPLE_HTML, {
    slotKey: "hero.title",
    text: "Architectural <Seating> & Bench",
  });
  assert.ok(editedText);
  assert.ok(editedText.includes('class="display-xl">Architectural &lt;Seating&gt; &amp; Bench</h1>'));
  // Sibling slots and sections stay byte-identical
  assert.ok(editedText.includes('<p data-editable="hero.lead" class="lead-copy">Crafted in marine aluminum.</p>'));
  assert.ok(editedText.includes('<section data-section-id="specs" class="nk-specs">'));

  const editedImg = applyBespokeSlotEdit(editedText, {
    slotKey: "hero.photo",
    assetId: ASSET_B,
    alt: 'Updated "Studio" Shot',
  });
  assert.ok(editedImg);
  assert.ok(editedImg.includes(`src="asset://${ASSET_B}"`));
  assert.ok(editedImg.includes('alt="Updated &quot;Studio&quot; Shot"'));
  assert.ok(editedImg.includes('class="hero-img"'));

  // Non-existent slot returns null
  assert.equal(
    applyBespokeSlotEdit(SAMPLE_HTML, { slotKey: "missing.slot", text: "Nope" }),
    null,
  );
});

test("S66-D: Zod input validators enforce strict consent and slot schemas", () => {
  assert.equal(
    bespokeSlotPatchInput.safeParse({
      revision: 2,
      slotKey: "hero.title",
      text: "Clean Headline",
    }).success,
    true,
  );
  assert.equal(
    bespokeSlotPatchInput.safeParse({
      revision: 2,
      slotKey: "hero.title",
    }).success,
    false,
  );
  assert.equal(
    bespokeSectionRewriteInput.safeParse({
      revision: 2,
      instruction: "Make spacing tighter",
      consent: true,
    }).success,
    true,
  );
  assert.equal(
    bespokeSectionRewriteInput.safeParse({
      revision: 2,
      instruction: "Make spacing tighter",
      consent: false,
    }).success,
    false,
  );
});

test("S66-D: readTrustedInteractRuntime serves CSP-safe zero-tracking declarative kit with all 7 bindings", () => {
  const js = readTrustedInteractRuntime();
  assert.ok(js.includes("body.sf-site"), "preserves S65-D sf-site runtime");
  assert.ok(js.includes("body.bespoke-site"), "supports S66-D bespoke-site runtime");
  assert.ok(js.includes("data-gs-tabs"));
  assert.ok(js.includes("data-gs-accordion"));
  assert.ok(js.includes("data-gs-filter-group"));
  assert.ok(js.includes("data-gs-compare-item"));
  assert.ok(js.includes("data-gs-gallery"));
  assert.ok(js.includes("data-gs-lightbox"));
  assert.ok(js.includes("data-gs-reveal"));
  assert.ok(js.includes("data-gs-nav-toggle"));
  assert.ok(js.includes("data-gs-nav-drawer"));
  assert.ok(js.includes("data-gs-nav-close"));
  assert.ok(js.includes("gsPreviewPlay"));
  // Strict security invariants: zero eval, zero innerHTML, zero cookies/localStorage/fetch
  assert.equal(/\beval\s*\(/.test(js), false);
  assert.equal(/\binnerHTML\b/.test(js), false);
  assert.equal(/\bdocument\.cookie\b/.test(js), false);
  assert.equal(/\blocalStorage\b/.test(js), false);
  assert.equal(/\bfetch\s*\(/.test(js), false);
});
