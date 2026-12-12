import { test } from "node:test";
import assert from "node:assert/strict";
import { publishCheckSummary, publishingMessages } from "../src/publishing-i18n";
test("the publish summary counts checks and never treats missing data as a pass", () => {
  const checks = [false, false, false, true, true].map((ok) => ({ ok }));
  assert.equal(publishCheckSummary(checks, true), "2 / 5 项通过");
  assert.equal(publishCheckSummary(checks, false), "2 / 5 passed");
  assert.equal(publishCheckSummary([{ ok: true }], false), "1 / 1 passed");
  assert.equal(publishCheckSummary([{ ok: false }], false), "0 / 1 passed");
  assert.equal(publishCheckSummary([{ ok: null }, ...checks], true), "检查未完成");
  assert.equal(publishCheckSummary([], false), "Incomplete");
});

test("publishing controls, status and errors have both Chinese and English text", () => {
  for (const [key, values] of Object.entries(publishingMessages)) {
    assert.equal(values.length, 2, key);
    assert(
      values.every((v) => typeof v === "string" && v.length > 0),
      key,
    );
  }
});
