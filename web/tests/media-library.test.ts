import assert from "node:assert/strict";
import test from "node:test";
import {
  groupMedia,
  loadMedia,
  mediaCaption,
  pendingRawAssets,
  type MediaAsset,
  type MediaCategory,
} from "../src/spatial/media-library";

function fixture(
  id: string,
  mediaCategory: MediaCategory = "campaign",
): MediaAsset {
  const pdf = mediaCategory === "document";
  return {
    id,
    fileName: pdf ? "Model-91.pdf" : "Model-" + id + ".png",
    mediaCategory,
    kind: pdf ? "document" : "image",
    mime: pdf ? "application/pdf" : "image/png",
    bytes: 100,
    width: null,
    height: null,
  };
}

test("same-name generated files keep distinct captions across searches", () => {
  const fileName = "AI-concept-campaign-auto123e.png";
  const items = ["a", "b"].map((id) => ({ ...fixture(id), fileName }));
  const all = groupMedia(items, "", "all").sections[0].rows;
  assert.deepEqual(
    all.map((a) => mediaCaption(a, true)),
    ["AI 场景 01", "AI 场景 02"],
  );
  const result = groupMedia(items, "AI 场景 02", "campaign").sections[0].rows;
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "b");
  assert.equal(mediaCaption(result[0], false), "AI scenes 02");
  assert.equal(
    mediaCaption({ ...all[0], mediaCategory: "image" }, true),
    fileName,
  );
  assert.equal(
    mediaCaption(
      { ...all[0], mediaCategory: "logo", fileName: "AI-logo-wide.png" },
      false,
    ),
    "Wide logo 01",
  );
});

test("media overview samples groups across pages without hiding search matches", async () => {
  const images = Array.from({ length: 100 }, (_, i) => fixture(String(i)));
  const paths: string[] = [];
  const items = await loadMedia(
    async (path) => {
      paths.push(path);
      return paths.length === 1
        ? { items: images, hasMore: true, nextCursor: "cursor" }
        : {
            items: [
              images[99],
              fixture("pdf", "document"),
              fixture("s", "studio"),
            ],
            hasMore: false,
            nextCursor: null,
          };
    },
    () => false,
  );
  assert.deepEqual(paths, [
    "/assets?limit=100",
    "/assets?limit=100&cursor=cursor",
  ]);
  assert.ok(items);
  const overview = groupMedia(items, "", "all");
  assert.equal(overview.count, 102);
  assert.deepEqual(
    overview.sections.map((g) => [g.key, g.total, g.rows.length]),
    [
      ["campaign", 100, 4],
      ["studio", 1, 1],
      ["document", 1, 1],
    ],
  );
  assert.equal(groupMedia(items, "", "campaign").sections[0].rows.length, 100);
  assert.equal(
    groupMedia(items, " MODEL ", "all").sections[0].rows.length,
    100,
  );
  assert.equal(
    groupMedia(items, "91", "document").sections[0].rows[0].id,
    "pdf",
  );
  assert.equal(groupMedia(items, "pdf", "studio").sections.length, 0);
  assert.equal(groupMedia(items, "棚拍", "all").count, 1);
  assert.equal(groupMedia(items, "scenes", "all").count, 100);
  assert.equal(groupMedia(images, "", "document").selected, "all");
  assert.equal(groupMedia([], "", "all").sections.length, 0);
});

test("cancelled and broken pagination cannot report a partial library as complete", async () => {
  let calls = 0;
  const read = async () => {
    calls++;
    return { items: [fixture("a")], hasMore: true, nextCursor: "repeated" };
  };
  assert.equal(await loadMedia(read, () => calls > 0), undefined);
  assert.equal(calls, 1);
  await assert.rejects(
    loadMedia(read, () => false),
    /INVALID_MEDIA_CURSOR/,
  );
  assert.equal(calls, 3);
  await assert.rejects(
    loadMedia(
      async () => {
        throw new Error("rate limited");
      },
      () => false,
    ),
    /rate limited/,
  );
});

test("pendingRawAssets excludes RAW originals that already have purified derivatives", () => {
  const raw1: MediaAsset = { ...fixture("r1", "image"), purifyStatus: "raw" };
  const raw2: MediaAsset = { ...fixture("r2", "image"), purifyStatus: "raw" };
  const pdfRaw: MediaAsset = { ...fixture("doc1", "document"), purifyStatus: "raw" };
  const clean1: MediaAsset = {
    ...fixture("c1", "image"),
    purifyStatus: "purified",
    sourceAssetId: "r1",
  };
  const { pendingIds, purifiedSourceIds } = pendingRawAssets([clean1, raw1, raw2, pdfRaw]);
  assert.deepEqual(pendingIds, ["r2"]);
  assert.equal(purifiedSourceIds.has("r1"), true);
  assert.equal(purifiedSourceIds.has("r2"), false);
});
