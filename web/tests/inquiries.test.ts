import { test } from "node:test";
import assert from "node:assert/strict";
import { inquiryViewState } from "../src/spatial/inquiry-view-state";
import { inquiryMessages } from "../src/inquiry-i18n";
import { safeReturnTo } from "../src/navigation";
test("inquiry labels and safe login links are bilingual and organization-neutral", () => {
  for (const [key, values] of Object.entries(inquiryMessages)) {
    assert.equal(values.length, 2, key);
    assert(
      values.every((v) => v.trim().length > 0),
      key,
    );
  }
  const id = "a".repeat(24);
  assert.equal(
    safeReturnTo("/inquiries/" + id, "https://fixture.invalid"),
    "/inquiries/" + id,
  );
  assert.equal(
    safeReturnTo(
      "https://attacker.invalid/inquiries/" + id,
      "https://fixture.invalid",
    ),
    "/",
  );
});

test("both inquiry settings notices describe what reaches platform AI and what is retained", () => {
  const [zh, en] = inquiryMessages.aiHint;
  assert.match(zh, /平台 AI 仅接收脱敏后的留言文本，不接收联系字段和附件/);
  assert.match(zh, /仍可能含个人信息.*疑似垃圾询盘会保留/);
  assert.match(
    en,
    /Platform AI receives only redacted message text, excluding contact fields and attachments/,
  );
  assert.match(en, /Personal details may remain.*Flagged inquiries are kept/);
});

test("the inbox separates first use, filters and request states", () => {
  const empty = {
    loading: false,
    error: false,
    visibleCount: 0,
    siteId: "",
    status: "",
    searchText: "  ",
  };
  assert.equal(inquiryViewState(empty), "empty");
  for (const filter of [{ siteId: "site" }, { status: "new" }, { searchText: "buyer" }]) {
    assert.equal(inquiryViewState({ ...empty, ...filter }), "no-match");
    assert.equal(inquiryViewState({ ...empty, ...filter, visibleCount: 1 }), "results");
  }
  assert.equal(inquiryViewState({ ...empty, loading: true }), "loading");
  assert.equal(inquiryViewState({ ...empty, loading: true, visibleCount: 1 }), "results");
  assert.equal(inquiryViewState({ ...empty, error: true, visibleCount: 1 }), "error");
});
