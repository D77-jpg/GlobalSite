import sharp from "sharp";
import { readAsset } from "./storage.service";

/**
 * S68-A: Automatic Asset Photometry Analyzer.
 *
 * Measures exact dimensions, aspect ratio, overall luminance, and left-half
 * luminance for organization image assets so the Creative Director aligns
 * canvas polarity, scrim direction, and hero staging to the ACTUAL photographs
 * (preventing dark-cutout-on-light-paper mismatches and awkward aspect crops).
 */

export type AssetPhotometry = {
  assetId: string;
  width: number;
  height: number;
  aspectRatio: number;
  orientation: "widescreen" | "landscape" | "square" | "portrait";
  visualTone: "dark-moody" | "bright-clean" | "warm-natural";
  leftSideTone: "dark-left" | "bright-left" | "mid-left";
  avgLuminance: number;
  purifyStatus?: "none" | "raw" | "purified";
  purifyMode?: string;
};

const photometryCache = new Map<string, AssetPhotometry>();
const MAX_CACHE = 400;

export async function analyzeImageBufferPhotometry(
  assetId: string,
  buffer: Buffer,
): Promise<AssetPhotometry> {
  const meta = await sharp(buffer).metadata();
  const width = meta.width ?? 1200;
  const height = meta.height ?? 800;
  const aspectRatio = Number((width / Math.max(1, height)).toFixed(2));
  const orientation: AssetPhotometry["orientation"] =
    aspectRatio >= 1.45
      ? "widescreen"
      : aspectRatio >= 1.12
        ? "landscape"
        : aspectRatio >= 0.88
          ? "square"
          : "portrait";

  const stats = await sharp(buffer)
    .flatten({ background: "#ffffff" })
    .resize(96, 96, { fit: "inside" })
    .greyscale()
    .stats();
  const mean = stats.channels[0]?.mean ?? 128;

  const leftWidth = Math.max(1, Math.floor(width * 0.45));
  const leftStats = await sharp(buffer)
    .flatten({ background: "#ffffff" })
    .extract({ left: 0, top: 0, width: leftWidth, height: Math.max(1, height) })
    .resize(64, 64, { fit: "inside" })
    .greyscale()
    .stats();
  const leftMean = leftStats.channels[0]?.mean ?? mean;

  const visualTone: AssetPhotometry["visualTone"] =
    mean < 88 ? "dark-moody" : mean > 176 ? "bright-clean" : "warm-natural";
  const leftSideTone: AssetPhotometry["leftSideTone"] =
    leftMean < 96 ? "dark-left" : leftMean > 170 ? "bright-left" : "mid-left";

  return {
    assetId,
    width,
    height,
    aspectRatio,
    orientation,
    visualTone,
    leftSideTone,
    avgLuminance: Math.round(mean),
  };
}

/**
 * Inspects up to `limit` organization image assets (gracefully skipping missing
 * or non-image entries so unit tests without storage blobs never throw).
 */
export async function analyzeOrganizationAssetsPhotometry(
  assetIds: string[],
  limit = 12,
): Promise<AssetPhotometry[]> {
  const unique = [...new Set(assetIds.filter(Boolean))].slice(0, limit);
  const out: AssetPhotometry[] = [];
  for (const id of unique) {
    try {
      const { asset, body } = await readAsset(id);
      if (!asset.mime.startsWith("image/") || asset.mime === "image/svg+xml") {
        continue;
      }
      const purifyStatus: "none" | "raw" | "purified" =
        asset.purifyStatus === "raw" || asset.purifyStatus === "purified"
          ? asset.purifyStatus
          : "none";
      const purifyMode =
        typeof asset.purifyMode === "string" ? asset.purifyMode : undefined;
      const cacheKey = `${id}:${asset.sha256 ?? ""}:${purifyStatus}:${purifyMode ?? ""}`;
      const hit = photometryCache.get(cacheKey);
      if (hit) {
        out.push(hit);
        continue;
      }
      const measured: AssetPhotometry = {
        ...(await analyzeImageBufferPhotometry(id, body)),
        purifyStatus,
        ...(purifyMode ? { purifyMode } : {}),
      };
      if (photometryCache.size >= MAX_CACHE) {
        const firstKey = photometryCache.keys().next().value;
        if (firstKey) photometryCache.delete(firstKey);
      }
      photometryCache.set(cacheKey, measured);
      out.push(measured);
    } catch {
      // Non-fatal: missing blob or offline unit test fixture
    }
  }
  return out;
}
