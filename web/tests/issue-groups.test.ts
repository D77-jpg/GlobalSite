import assert from "node:assert/strict";
import { test } from "node:test";
import { groupIssues } from "../src/sites/issue-groups.ts";

test("identical evidence warnings collapse to one group", () => {
  const groups = groupIssues([
    { code: "UNSOURCED_NUMBER", token: "97767858" },
    { code: "UNSOURCED_NUMBER", token: "1.0" },
    { code: "UNSOURCED_NUMBER", token: "1.0" },
    { code: "UNSOURCED_NUMBER", token: "zero" },
    { code: "IMAGE_ALT_REQUIRED", excerpt: "hero" },
  ]);
  assert.deepEqual(groups, [
    {
      code: "UNSOURCED_NUMBER",
      count: 4,
      tokens: ["97767858", "1.0", "zero"],
    },
    { code: "IMAGE_ALT_REQUIRED", count: 1, tokens: ["hero"] },
  ]);
});

test("a single issue keeps its own evidence value", () => {
  assert.deepEqual(groupIssues([{ code: "UNSOURCED_NUMBER", token: "1998" }]), [
    { code: "UNSOURCED_NUMBER", count: 1, tokens: ["1998"] },
  ]);
});
