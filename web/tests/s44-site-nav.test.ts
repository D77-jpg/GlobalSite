// S44: one navigation source for the site workspace.
// The site sections used to be declared three times (sidebar, toolbar segmented
// control, toolbar buttons) plus a "More" popover, which is why the same five
// destinations had three different names. These tests pin the single list.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SITE_NAV,
  SITE_NAV_FOLDER,
  SITE_NAV_GROUPS,
  isSiteNavActive,
  siteNavHref,
} from "../src/sites/site-nav";

const SITE = "a".repeat(24);

test("site navigation declares every destination exactly once", () => {
  const keys = SITE_NAV.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(
    [...keys].sort(),
    [
      "business",
      "canvas",
      "design",
      "guide",
      "inquiry",
      "interview",
      "pages",
      "planning",
      "publishing",
      "quality",
      "runs",
      "settings",
    ],
  );
  for (const item of SITE_NAV) {
    assert.ok(item.label.zh.length > 0 && item.label.en.length > 0);
    assert.ok(Object.hasOwn(SITE_NAV_GROUPS, item.group));
  }
});

test("S45 folds every site destination into one complete-management folder", () => {
  // The one-stop workspace is the primary entry; folding must not drop entries.
  assert.equal(SITE_NAV_FOLDER.zh.length > 0, true);
  assert.equal(SITE_NAV_FOLDER.en.length > 0, true);
  assert.equal(SITE_NAV.length, 12);
  for (const item of SITE_NAV) {
    // Each entry still resolves to a real deep link when the folder opens.
    const href = siteNavHref(item, SITE);
    assert.ok(href.startsWith(`/sites/${SITE}`), href);
  }
});

test("site navigation links resolve to real routes", () => {
  assert.equal(siteNavHref(SITE_NAV[0], SITE), `/sites/${SITE}?tab=guide`);
  const byKey = Object.fromEntries(SITE_NAV.map((i) => [i.key, i]));
  assert.equal(siteNavHref(byKey.canvas, SITE), `/sites/${SITE}/canvas`);
  assert.equal(
    siteNavHref(byKey.publishing, SITE),
    `/sites/${SITE}/publishing`,
  );
  assert.equal(
    siteNavHref(byKey.inquiry, SITE),
    `/sites/${SITE}/inquiry-settings`,
  );
});

test("active state follows the route, not a second tab list", () => {
  const byKey = Object.fromEntries(SITE_NAV.map((i) => [i.key, i]));
  const root = `/sites/${SITE}`;
  assert.equal(isSiteNavActive(byKey.guide, root, "guide"), true);
  assert.equal(isSiteNavActive(byKey.settings, root, "settings"), true);
  assert.equal(isSiteNavActive(byKey.settings, root, "guide"), false);
  // The page editor owns its own route and highlights the pages entry.
  assert.equal(
    isSiteNavActive(byKey.pages, `/pages/${"b".repeat(24)}`, "guide"),
    true,
  );
  assert.equal(isSiteNavActive(byKey.canvas, `/sites/${SITE}/canvas`, "guide"), true);
  assert.equal(
    isSiteNavActive(byKey.publishing, `/sites/${SITE}/publishing`, "guide"),
    true,
  );
  assert.equal(
    isSiteNavActive(byKey.inquiry, `/sites/${SITE}/inquiry-settings`, "guide"),
    true,
  );
});
