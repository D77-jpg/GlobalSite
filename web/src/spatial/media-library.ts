export const categoryNames = {
  image: ["普通图片", "Images"],
  campaign: ["AI 场景", "AI scenes"],
  "still-life": ["AI 静物", "AI still life"],
  detail: ["AI 细节", "AI details"],
  concept: ["AI 创意", "AI concepts"],
  studio: ["棚拍图", "Studio"],
  logo: ["品牌标识", "Logos"],
  document: ["文档", "Documents"],
  certificate: ["证书", "Certificates"],
} as const;

export type MediaCategory = keyof typeof categoryNames;
export type MediaFilter = MediaCategory | "all";
export type MediaAsset = {
  id: string;
  fileName: string;
  mime: string;
  kind: string;
  mediaCategory: MediaCategory;
  bytes: number;
  width: number | null;
  height: number | null;
  sourceKind?: string;
  sourceDomain?: string | null;
  purifyStatus?: "none" | "raw" | "purified";
  purifyMode?: string | null;
  sourceAssetId?: string | null;
};

type MediaPage = {
  items: MediaAsset[];
  hasMore: boolean;
  nextCursor: string | null;
};

type MediaEntry = MediaAsset & { position: number };

// Generator batches can share a filename. Number before filtering so a search
// result has the same caption as it does in the full group.
export function mediaCaption(asset: MediaEntry, zh: boolean) {
  const { mediaCategory, fileName, position } = asset;
  if (["image", "document", "certificate"].includes(mediaCategory))
    return fileName;
  let label: string = categoryNames[mediaCategory][zh ? 0 : 1];
  if (mediaCategory === "logo") {
    if (fileName === "AI-logo-square.png")
      label = zh ? "方形标识" : "Square logo";
    if (fileName === "AI-logo-wide.png") label = zh ? "横版标识" : "Wide logo";
  }
  return `${label} ${String(position).padStart(2, "0")}`;
}

// Only metadata is paged here. Thumbnails are loaded by the visible groups.
export async function loadMedia(
  read: (url: string) => Promise<MediaPage>,
  cancelled: () => boolean,
) {
  const items = new Map<string, MediaAsset>();
  const seen = new Set<string>();
  let url = "/assets?limit=100";
  while (!cancelled()) {
    const page = await read(url);
    if (cancelled()) return;
    for (const item of page.items) {
      // Support a rolling update where an older API still serves the list.
      const mediaCategory = Object.hasOwn(categoryNames, item.mediaCategory)
        ? item.mediaCategory
        : item.kind === "certificate"
          ? "certificate"
          : item.mime === "application/pdf" || item.kind === "document"
            ? "document"
            : "image";
      items.set(item.id, { ...item, mediaCategory });
    }
    if (!page.hasMore) return [...items.values()];
    const cursor = page.nextCursor;
    if (!cursor || seen.has(cursor)) throw new Error("INVALID_MEDIA_CURSOR");
    seen.add(cursor);
    url = "/assets?limit=100&cursor=" + encodeURIComponent(cursor);
  }
}

export function groupMedia(
  items: MediaAsset[],
  search: string,
  filter: MediaFilter,
) {
  const q = search.trim().toLowerCase();
  const categories = Object.keys(categoryNames) as MediaCategory[];
  const groups = categories.map((key) => ({
    key,
    total: 0,
    matches: [] as MediaEntry[],
  }));
  const index = new Map(groups.map((g) => [g.key, g]));
  let count = 0;
  for (const item of items) {
    const key = item.mediaCategory;
    const group = index.get(key)!;
    const entry = { ...item, position: ++group.total };
    if (q) {
      const fields = [
        item.fileName,
        item.kind,
        item.mime,
        ...categoryNames[key],
        mediaCaption(entry, true),
        mediaCaption(entry, false),
      ];
      if (!fields.some((field) => field.toLowerCase().includes(q))) continue;
    }
    group.matches.push(entry);
    count++;
  }
  const filters = groups.filter((group) => group.total > 0);
  const selected =
    filter !== "all" && index.get(filter)?.total ? filter : "all";
  const visible = filters.filter(
    (group) =>
      group.matches.length && (selected === "all" || selected === group.key),
  );
  const overview = !q && visible.length > 1;
  const sections = visible.map(({ key, matches }) => ({
    key,
    total: matches.length,
    rows: overview ? matches.slice(0, 4) : matches,
  }));
  return { filters, selected, sections, count } as const;
}

/**
 * Returns RAW image asset IDs that do NOT yet have a purified derivative
 * referencing them via `sourceAssetId`, preventing duplicate batch billing.
 */
export function pendingRawAssets(items: MediaAsset[]) {
  const purifiedSourceIds = new Set<string>();
  for (const item of items) {
    if (item.purifyStatus === "purified" && item.sourceAssetId) {
      purifiedSourceIds.add(item.sourceAssetId);
    }
  }
  const pendingIds = items
    .filter(
      (a) =>
        a.mime.startsWith("image/") &&
        a.purifyStatus === "raw" &&
        !purifiedSourceIds.has(a.id),
    )
    .map((a) => a.id);
  return { pendingIds, purifiedSourceIds };
}
