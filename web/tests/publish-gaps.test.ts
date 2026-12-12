import { test } from "node:test";
import assert from "node:assert/strict";
import {
  groupBuyerGaps,
  manualGapInput,
  saveGapFact,
  confirmGapFact,
  type BuyerGap,
  type GapFact,
} from "../src/spatial/publish-gaps";

const admin = { role: "admin", demoOnly: false } as const;
const editor = { role: "editor", demoOnly: false } as const;
const company: BuyerGap = {
  type: "company.address",
  subjectId: null,
  severity: "recommended",
};
const product: BuyerGap = {
  type: "product.moq",
  subjectId: "a".repeat(24),
  severity: "required",
};
const candidate: GapFact = {
  id: "b".repeat(24),
  revision: 7,
  status: "candidate",
};
const confirmed: GapFact = { ...candidate, status: "confirmed", revision: 8 };

test("readiness groups retain missing subjects, required first, without modifying server data", () => {
  const second = { ...product, subjectId: "c".repeat(24) };
  const rows = [company, product, second];
  assert.deepEqual(groupBuyerGaps(rows), [
    { type: product.type, items: [product, second], required: true },
    { type: company.type, items: [company], required: false },
  ]);
  assert.equal(rows[0], company);
  assert.deepEqual(groupBuyerGaps([]), []);
});

test("company facts omit subjectId and trim the manual value and source", () => {
  assert.deepEqual(manualGapInput(company, " Office 8  ", " Directory "), {
    subjectType: "organization",
    type: "company.address",
    value: "Office 8",
    source: {
      kind: "manual",
      quote: "Directory",
      label: "Buyer readiness quick fill",
    },
  });
});

test("direct confirmation follows creation and uses exactly the returned revision", async () => {
  const requests: unknown[] = [];
  const result = await saveGapFact(
    async (path, body) => {
      requests.push([path, body]);
      return requests.length === 1 ? candidate : confirmed;
    },
    admin,
    product,
    " 100 ",
    " Price sheet ",
    true,
  );
  assert.deepEqual(requests, [
    [
      "/facts",
      {
        subjectType: "product",
        subjectId: product.subjectId,
        type: "product.moq",
        value: "100",
        source: {
          kind: "manual",
          quote: "Price sheet",
          label: "Buyer readiness quick fill",
        },
      },
    ],
    ["/facts/" + candidate.id + "/confirm", { revision: 7 }],
  ]);
  assert.deepEqual(result, { fact: confirmed, confirmationFailed: false });
});

test("candidate-only saves stay pending, viewer, demo and non-fact gaps cannot write", async () => {
  const requests: string[] = [];
  const post = async (path: string) => {
    requests.push(path);
    return candidate;
  };
  for (const access of [admin, editor]) {
    const result = await saveGapFact(
      post,
      access,
      company,
      "Office",
      "Source",
      false,
    );
    assert.equal(result.fact.status, "candidate");
  }
  await assert.rejects(
    saveGapFact(post, editor, product, "10", "Source", true),
  );
  await assert.rejects(
    saveGapFact(
      post,
      { ...admin, demoOnly: true },
      company,
      "Office",
      "Source",
      true,
    ),
  );
  await assert.rejects(
    saveGapFact(
      post,
      { ...admin, role: "viewer" },
      company,
      "Office",
      "Source",
      false,
    ),
  );
  for (const gap of [
    { ...product, type: "product.images" },
    { ...company, type: "products" },
    { ...product, subjectId: null },
  ]) {
    await assert.rejects(
      saveGapFact(post, admin, gap, "Value", "Source", true),
    );
  }
  await assert.rejects(saveGapFact(post, admin, product, "10", "  ", true));
  await assert.rejects(saveGapFact(post, admin, product, " ", "Quote", true));
  await assert.rejects(
    saveGapFact(post, admin, product, "A".repeat(1201), "Quote", true),
  );
  await assert.rejects(confirmGapFact(post, editor, candidate));
  await assert.rejects(
    confirmGapFact(post, admin, { ...candidate, demoOnly: true }),
  );
  await assert.rejects(
    confirmGapFact(post, admin, {
      ...candidate,
      source: { kind: "demo-fixture" },
    }),
  );
  await assert.rejects(confirmGapFact(post, admin, confirmed));
  assert.deepEqual(requests, ["/facts", "/facts"]);
});

test("a failed transition preserves the candidate and never repeats its creation", async () => {
  const paths: string[] = [];
  const result = await saveGapFact(
    async (path) => {
      paths.push(path);
      if (path !== "/facts") throw new Error("REVISION_CONFLICT");
      return candidate;
    },
    admin,
    product,
    "10",
    "Quote",
    true,
  );
  assert.deepEqual(result, { fact: candidate, confirmationFailed: true });
  await confirmGapFact(
    async (path, body) => {
      paths.push(path);
      assert.deepEqual(body, { revision: 7 });
      return confirmed;
    },
    admin,
    result.fact,
  );
  assert.deepEqual(paths, [
    "/facts",
    ...Array(2).fill("/facts/" + candidate.id + "/confirm"),
  ]);
});
