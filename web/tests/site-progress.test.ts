import assert from "node:assert/strict";
import test from "node:test";
import {
  contentProgress,
  publicationState,
} from "../src/spatial/site-progress";

test("approval, preview builds and public deployments are independent", () => {
  const site = {
    productIds: ["p"],
    planConfirmed: true,
    plan: { nodes: [{}, {}, {}] },
  };
  assert.equal(contentProgress(site, { total: 3, approved: 3 }), 100);
  assert.equal(contentProgress(site, { total: 2, approved: 2 }), 83);
  assert.equal(contentProgress(site, { total: 0, approved: 0 }), 50);
  assert.equal(publicationState("draft", []), "draft");
  assert.equal(publicationState("draft", [{ status: "failed" }]), "draft");
  assert.equal(
    publicationState("draft", [{ status: "failed" }, { status: "live" }]),
    "published",
  );
  assert.equal(publicationState("archived", [{ status: "live" }]), "archived");
});

test("unavailable or incomplete history is not a claim that the site is offline", () => {
  assert.equal(publicationState("draft"), "unknown");
  assert.equal(publicationState("draft", [{ status: "unknown" }]), "unknown");
  assert.equal(
    publicationState("draft", Array(100).fill({ status: "failed" })),
    "unknown",
  );
});
