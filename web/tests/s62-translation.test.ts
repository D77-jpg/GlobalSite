import assert from "node:assert/strict";
import { test } from "node:test";
import {
  translationProgress,
  translationRequest,
  translationStates,
} from "../src/spatial/locale-translation";

const site = { id: "target", status: "draft", isLocaleClone: true };
const run = { id: "a", siteId: site.id, step: "translate", status: "queued" };

test("S62 clone-only, fresh consent, read-only roles and busy guards", () => {
  assert.equal(translationRequest(site, "viewer", true), null);
  assert.equal(translationRequest(site, "admin", false), null);
  for (const patch of [
    { demoOnly: true },
    { status: "archived" },
    { isLocaleClone: false },
  ])
    assert.equal(
      translationRequest({ ...site, ...patch }, "editor", true),
      null,
    );
  for (const status of ["queued", "running"])
    assert.equal(
      translationRequest(site, "editor", true, { ...run, status }),
      null,
    );
  assert.deepEqual(translationRequest(site, "editor", true), {
    path: "/sites/target/translate-drafts",
    body: { consent: true },
    resume: false,
  });
});

test("S62 frozen retry scope and actual page completion counts", () => {
  const paused = { ...run, status: "paused" };
  assert.equal(translationRequest(site, "admin", false, paused), null);
  assert.equal(
    translationRequest(site, "editor", true, { ...paused, siteId: "other" }),
    null,
  );
  assert.equal(
    translationRequest(site, "admin", true, paused)?.path,
    "/agent-runs/a/retry",
  );
  assert.equal(
    translationRequest(site, "admin", true, {
      ...run,
      status: "failed",
      errorCode: "SOURCE_CHANGED",
    })?.resume,
    false,
  );
  assert.equal(
    translationProgress({
      steps: [{ status: "succeeded" }, { status: "pending" }],
    }),
    "1/2",
  );
  assert.match(translationStates.succeeded[0], /人工审核/);
  assert.match(translationStates.succeeded[1], /review/);
});
