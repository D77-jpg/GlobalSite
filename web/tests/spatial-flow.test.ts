import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCubicBezierPath,
  computeAnchorPoint,
  extractPageFactIds,
  resolveXrayCallouts,
  stepZoom,
  type SpatialFactItem,
  type SpatialPageItem,
} from "../src/spatial/spatial-flow";

test("computeAnchorPoint stays invariant across 75%, 100%, and 125% zoom", () => {
  // World origin in viewport at 100%: (100, 80), port center in world: (260, 140)
  const at100 = computeAnchorPoint(
    { left: 356, top: 216, width: 8, height: 8 },
    { left: 100, top: 80, width: 1200, height: 640 },
    100,
  );
  // At 75% scale, visual offset from world origin is 260*0.75 = 195, 140*0.75 = 105
  const at75 = computeAnchorPoint(
    { left: 200 + 195 - 3, top: 120 + 105 - 3, width: 6, height: 6 },
    { left: 200, top: 120, width: 900, height: 480 },
    75,
  );
  // At 125% scale, visual offset from world origin is 260*1.25 = 325, 140*1.25 = 175
  const at125 = computeAnchorPoint(
    { left: 50 + 325 - 5, top: 40 + 175 - 5, width: 10, height: 10 },
    { left: 50, top: 40, width: 1500, height: 800 },
    125,
  );
  assert.deepEqual(at100, { x: 260, y: 140 });
  assert.deepEqual(at75, { x: 260, y: 140 });
  assert.deepEqual(at125, { x: 260, y: 140 });
});

test("buildCubicBezierPath produces smooth horizontal-tangent curve between exact anchors", () => {
  const path = buildCubicBezierPath({ x: 248, y: 120 }, { x: 400, y: 280 });
  assert.match(path, /^M 248 120 C [0-9.]+ 120, [0-9.]+ 280, 400 280$/);
});

test("stepZoom clamps cleanly within 75% to 125%", () => {
  assert.equal(stepZoom(75, -1), 75);
  assert.equal(stepZoom(75, 1), 85);
  assert.equal(stepZoom(100, 1), 115);
  assert.equal(stepZoom(125, 1), 125);
  assert.equal(stepZoom(125, -1), 115);
});

test("extractPageFactIds collects unique references across page, blocks, and nested items", () => {
  const page: SpatialPageItem = {
    id: "p1",
    title: "Home",
    path: "/",
    status: "draft",
    revision: 2,
    refs: [{ factId: "f1" }],
    blocks: [
      {
        key: "hero",
        refs: [{ factId: "f2" }, { factId: "f1" }],
        items: [{ refs: [{ factId: "f3" }] }],
      },
    ],
  };
  assert.deepEqual(extractPageFactIds(page), ["f1", "f2", "f3"]);
});

test("resolveXrayCallouts separates confirmed vs pending facts and exposes confirm metadata", () => {
  const page: SpatialPageItem = {
    id: "p1",
    title: "Home",
    path: "/",
    status: "draft",
    revision: 1,
    refs: [{ factId: "f-brand" }, { factId: "f-lead" }],
    issues: [],
  };
  const facts: SpatialFactItem[] = [
    {
      id: "f-brand",
      scope: "company",
      key: "company_name",
      value: "Verona Brewtech",
      status: "confirmed",
      revision: 3,
    },
    {
      id: "f-lead",
      scope: "product",
      key: "lead_time",
      value: "9-13 days",
      status: "candidate",
      revision: 1,
    },
  ];
  const callouts = resolveXrayCallouts(
    page,
    facts,
    { ready: false, issues: [{ code: "UNAPPROVED_PAGES" }], pages: [] },
    "Verona Brewtech",
    true,
  );
  const confirmed = callouts.find((c) => c.factId === "f-brand");
  const pending = callouts.find((c) => c.factId === "f-lead");
  assert.equal(confirmed?.kind, "confirmed");
  assert.equal(pending?.kind, "pending");
  assert.equal(pending?.factRevision, 1);
  // Never fabricates SEO scores
  for (const c of callouts) {
    assert.ok(!/SEO\s*\d+/i.test(c.title + c.detail));
  }
});
