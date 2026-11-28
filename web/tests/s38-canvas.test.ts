import assert from "node:assert/strict";
import test from "node:test";
import {
  canvasProductBlockKey,
  canvasTarget,
  isTargetTheSame,
  pageDraft,
  sameDraft,
  storefrontPath,
  type PageRow,
} from "../src/canvas/draft.ts";
import { safeReturnTo } from "../src/navigation.ts";

const productId = "a".repeat(24);
const product = {
  id: "b".repeat(24),
  type: "product",
  productId,
  path: "/products/test",
} as PageRow;
const ref = { factId: "c".repeat(24), revision: 2 };
const item = {
  title: "One",
  href: product.path,
  body: "An original pitch",
  refs: [ref],
  alt: "",
  assetId: null,
};
const home: PageRow = {
  id: "d".repeat(24),
  siteId: "e".repeat(24),
  nodeKey: "home",
  path: "/",
  type: "home",
  productId: null,
  status: "draft",
  revision: 7,
  hash: "fixture",
  issues: [],
  title: "An SEO title",
  metaDescription: "A canonical SEO description",
  presentation: {
    headline: "Old headline",
    summary: "Summary",
    navigationLabel: "Home",
    primaryActionLabel: "Ask for pricing",
    visualStyle: "industrial",
  },
  refs: [ref],
  blocks: [
    {
      key: canvasProductBlockKey,
      type: "product-grid",
      heading: "Catalog",
      body: "",
      alt: "",
      assetId: null,
      table: null,
      items: [item],
    },
    {
      key: "intro-text",
      type: "text",
      heading: "About",
      body: "An original paragraph",
      alt: "",
      assetId: null,
      table: null,
    },
  ],
};

test("canvas edits one whitelist text field without touching SEO, other blocks or refs", () => {
  const baseline = pageDraft(home);
  const target = canvasTarget("headline", baseline, [home, product]);
  assert.equal(target?.kind, "text");
  if (target?.kind !== "text") throw new Error("Missing fixture target");
  const changed = target.change(baseline, "A sharper headline");
  assert.equal(changed.presentation?.headline, "A sharper headline");
  assert.equal(changed.presentation?.visualStyle, "industrial");
  assert.equal(changed.title, home.title);
  assert.equal(changed.blocks, baseline.blocks);
  assert.equal(changed.refs, baseline.refs);
  assert.equal(sameDraft(baseline, changed), false);
  assert.equal(sameDraft(baseline, pageDraft(home)), true);
  assert.equal(
    isTargetTheSame(target, canvasTarget("headline", changed, [])),
    false,
  );
  assert.equal(
    canvasTarget("headline", { ...baseline, presentation: undefined }, []),
    null,
  );
  assert.equal(canvasTarget("presentation:href", baseline, []), null);
  assert.equal(canvasTarget("block:intro-text:href", baseline, []), null);
});

test("card pitch points at an exact and unique current-page item, not the product SKU", () => {
  const baseline = pageDraft(home);
  const key = "product:" + productId + ":pitch";
  const target = canvasTarget(key, baseline, [home, product]);
  if (target?.kind !== "text") throw new Error("Missing fixture target");
  const changed = target.change(baseline, "A distinct trade pitch");
  assert.equal(changed.blocks[0]?.items?.[0]?.body, "A distinct trade pitch");
  assert.equal(changed.blocks[0]?.items?.[0]?.refs, item.refs);
  assert.equal(changed.blocks[1], baseline.blocks[1]);
  assert.equal(baseline.blocks[0]?.items?.[0]?.body, item.body);
  assert.equal(canvasTarget(key, baseline, [home]), null);
  assert.equal(
    canvasTarget(
      key,
      { ...baseline, blocks: [{ ...baseline.blocks[0], items: [item, item] }] },
      [product],
    ),
    null,
  );
});

test("canvas deep link survives sign-in without extending the origin allowlist", () => {
  const path = `/sites/${home.siteId}/canvas?page=${home.id}`;
  assert.equal(safeReturnTo(path, "https://test.example.invalid"), path);
  assert.equal(
    safeReturnTo("//elsewhere.invalid" + path, "https://test.example.invalid"),
    "/",
  );
  assert.equal(storefrontPath("/"), "/");
  assert.equal(storefrontPath("/products/test/"), product.path);
});
