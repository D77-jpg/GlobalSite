// Adapted from E:\D77\International Trade\社媒素材中心\BrandFlow_Studio\app\crawler_engine.py
// Rewritten in Node.js/TypeScript with sharp 64-bit dHash, pinned public-IPv4 SSRF guardrails,
// strict response byte/time caps, and multi-tenant storage metering.
import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import mongoose from "mongoose";
import sharp from "sharp";
import { z } from "zod";
import { AppError, ensure } from "../errors";
import {
  Asset,
  AssetHarvestJob,
  AuditLog,
  Product,
  Task,
} from "../models";
import type { AssetSourceKind } from "../models/types";
import { fenceTask } from "./product-import.service";
import { store } from "./storage.service";
import { publicIpv4 } from "./website/public-web";

const MIN_IMAGE_BYTES = 18_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const MIN_IMAGE_HEIGHT = 450;
const MAX_ASPECT_RATIO = 2.6;
const DHASH_HAMMING_THRESHOLD = 5;
const REQUEST_TIMEOUT_MS = 16_000;

const HARVEST_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const assetHarvestInput = z
  .object({
    sourceMode: z.enum(["shopify", "web_search", "direct_url"]),
    keywords: z.string().trim().max(300).optional().default(""),
    domains: z.array(z.string().trim().min(1).max(180)).max(8).optional().default([]),
    directUrls: z
      .array(z.string().trim().min(1).max(1200))
      .max(20)
      .optional()
      .default([]),
    productId: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(30).optional().default(12),
    minWidth: z.coerce.number().int().min(600).max(2400).optional().default(1000),
    exclusions: z.string().trim().max(600).optional().default(""),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.sourceMode === "shopify" && data.domains.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["domains"],
        message: "At least one Shopify store domain is required",
      });
    }
    if (data.sourceMode === "web_search" && !data.keywords.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["keywords"],
        message: "Search keywords are required",
      });
    }
    if (data.sourceMode === "direct_url" && data.directUrls.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["directUrls"],
        message: "At least one public image or product URL is required",
      });
    }
  });

export type AssetHarvestInput = z.infer<typeof assetHarvestInput>;

export type PublicFetchResult = {
  status: number;
  url: string;
  contentType: string;
  body: Buffer;
};

export type PublicFetcher = (
  url: string,
  options?: {
    accept?: string;
    referer?: string;
    maxBytes?: number;
    timeoutMs?: number;
  },
) => Promise<PublicFetchResult>;

export function sanitizeSlug(input: string, maxLen = 20): string {
  const cleaned = (input || "item")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  return cleaned.slice(0, maxLen) || "item";
}

export function normalizeDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .split(/[/?#]/)[0]
    .toLowerCase();
  const parsed = safePublicHarvestUrl(`https://${cleaned}/`);
  return parsed.hostname.toLowerCase();
}

export function safePublicHarvestUrl(raw: string): URL {
  const trimmed = String(raw ?? "").trim();
  let url: URL;
  try {
    url = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
  } catch {
    throw new AppError(400, "URL_UNSAFE");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const unsafe =
    !["https:", "http:"].includes(url.protocol) ||
    Boolean(url.username) ||
    Boolean(url.password) ||
    (url.port !== "" && url.port !== "443" && url.port !== "80") ||
    isIP(host) !== 0 ||
    !host.includes(".") ||
    /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(host) ||
    url.href.length > 1200;
  ensure(!unsafe, 400, "URL_UNSAFE");
  url.hash = "";
  return url;
}

export function parseBlacklist(raw: string): string[] {
  return String(raw ?? "")
    .split(/[,，;\n]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

export function matchesBlacklist(
  text: string,
  blacklist: readonly string[],
): string | null {
  const hay = String(text ?? "").toLowerCase();
  for (const term of blacklist) {
    if (hay.includes(term)) return term;
  }
  return null;
}

/**
 * Computes a 64-bit perceptual difference hash (dHash) using sharp:
 * 9x8 grayscale Lanczos resize -> 8x8 horizontal gradient comparisons -> 16-char hex string.
 */
export async function computeImageDhash(buffer: Buffer): Promise<string> {
  const { data } = await sharp(buffer, {
    limitInputPixels: 25_000_000,
    failOn: "none",
  })
    .rotate()
    .grayscale()
    .resize(9, 8, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = 0n;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = data[row * 9 + col];
      const right = data[row * 9 + col + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export function hammingDistance(h1: string, h2: string): number {
  if (!/^[a-f0-9]{16}$/i.test(h1) || !/^[a-f0-9]{16}$/i.test(h2)) return 64;
  let xor = BigInt("0x" + h1) ^ BigInt("0x" + h2);
  let count = 0;
  while (xor > 0n) {
    xor &= xor - 1n;
    count++;
  }
  return count;
}

/**
 * SSRF-hardened pinned public-IPv4 fetcher.
 * Validates every hop (up to 3 redirects) via DNS public-IPv4 resolution, pins the IPv4
 * address on the TCP socket, sends zero cookies/auth, and enforces hard byte & time limits.
 */
export const fetchPublicResource: PublicFetcher = async (
  rawUrl,
  options = {},
) => {
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  let current = safePublicHarvestUrl(rawUrl);

  for (let hop = 0; hop <= 3; hop++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new AppError(504, "HARVEST_TIMEOUT");

    let addresses: Array<{ address: string; family: number }>;
    try {
      addresses = await Promise.race([
        dns.lookup(current.hostname, { all: true, family: 4 }),
        new Promise<never>((_, reject) => {
          const t = setTimeout(
            () => reject(new AppError(504, "HARVEST_TIMEOUT")),
            Math.min(remaining, 4500),
          );
          t.unref();
        }),
      ]);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, "HARVEST_DNS_FAILED");
    }

    if (!addresses.length || addresses.some((a) => !publicIpv4(a.address))) {
      throw new AppError(400, "URL_UNSAFE");
    }
    const pinnedIp = addresses[0].address;

    const hopResult = await new Promise<{
      status: number;
      location?: string;
      contentType: string;
      body: Buffer;
    }>((resolve, reject) => {
      const headers: Record<string, string> = {
        "User-Agent": HARVEST_UA,
        Accept: options.accept ?? "*/*",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "identity",
      };
      if (options.referer) headers.Referer = options.referer;

      const req = (current.protocol === "https:" ? httpsRequest : httpRequest)(
        current,
        {
          family: 4,
          agent: false,
          lookup: (_host, _opts, done) => done(null, pinnedIp, 4),
          headers,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const contentType = String(res.headers["content-type"] ?? "");
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.destroy();
            resolve({
              status,
              location: res.headers.location,
              contentType,
              body: Buffer.alloc(0),
            });
            return;
          }
          const chunks: Buffer[] = [];
          let total = 0;
          res.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > maxBytes) {
              res.destroy();
              reject(new AppError(413, "HARVEST_FILE_TOO_LARGE"));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => {
            resolve({
              status,
              contentType,
              body: Buffer.concat(chunks),
            });
          });
          res.on("error", () => reject(new AppError(502, "HARVEST_FETCH_FAILED")));
        },
      );

      req.setTimeout(Math.max(1000, deadline - Date.now()), () => {
        req.destroy();
        reject(new AppError(504, "HARVEST_TIMEOUT"));
      });
      req.on("error", () => reject(new AppError(502, "HARVEST_FETCH_FAILED")));
      req.end();
    });

    if (hopResult.location) {
      current = safePublicHarvestUrl(new URL(hopResult.location, current).href);
      continue;
    }

    return {
      status: hopResult.status,
      url: current.href,
      contentType: hopResult.contentType,
      body: hopResult.body,
    };
  }

  throw new AppError(502, "HARVEST_TOO_MANY_REDIRECTS");
};

export type CleanImageVerdict =
  | {
      ok: true;
      assetId: string;
      fileName: string;
      width: number;
      height: number;
      md5: string;
      dhash: string;
    }
  | {
      ok: false;
      reason:
        | "HTTP_ERROR"
        | "FILE_TOO_SMALL"
        | "DUPLICATE_MD5"
        | "INVALID_IMAGE"
        | "RESOLUTION_TOO_LOW"
        | "ASPECT_RATIO_EXTREME"
        | "DUPLICATE_DHASH"
        | "STORE_FAILED";
      detail: string;
    };

/**
 * 4-stage BrandFlow-style filter gate + JPEG normalization + tenant-scoped Asset storage.
 */
export async function evaluateAndStoreHarvestImage(params: {
  url: string;
  prefix: string;
  sourceKind: Extract<AssetSourceKind, "shopify" | "web_search" | "direct_url">;
  sourceDomain: string;
  minWidth: number;
  seenMd5: Set<string>;
  seenDhash: string[];
  referer?: string;
  fetcher?: PublicFetcher;
  storeFn?: typeof store;
}): Promise<CleanImageVerdict> {
  const fetcher = params.fetcher ?? fetchPublicResource;
  const storeFn = params.storeFn ?? store;

  let res: PublicFetchResult;
  try {
    res = await fetcher(params.url, {
      accept: "image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8",
      referer: params.referer,
      maxBytes: MAX_IMAGE_BYTES,
    });
  } catch (err) {
    return {
      ok: false,
      reason: "HTTP_ERROR",
      detail: err instanceof AppError ? err.code : "fetch_failed",
    };
  }

  if (res.status !== 200) {
    return { ok: false, reason: "HTTP_ERROR", detail: `HTTP ${res.status}` };
  }
  const raw = res.body;
  if (raw.length < MIN_IMAGE_BYTES) {
    return {
      ok: false,
      reason: "FILE_TOO_SMALL",
      detail: `size ${raw.length} < ${MIN_IMAGE_BYTES}`,
    };
  }

  const md5 = createHash("md5").update(raw).digest("hex");
  if (params.seenMd5.has(md5)) {
    return { ok: false, reason: "DUPLICATE_MD5", detail: "Exact MD5 duplicate" };
  }

  let width = 0;
  let height = 0;
  let normalizedJpeg: Buffer;
  let dhash: string;
  try {
    const img = sharp(raw, { limitInputPixels: 25_000_000, failOn: "error" });
    const meta = await img.metadata();
    if (!meta.width || !meta.height || (meta.pages ?? 1) !== 1) {
      return { ok: false, reason: "INVALID_IMAGE", detail: "Unsupported or animated image" };
    }
    // Account for EXIF orientation 5-8 which swaps width/height after rotate()
    const rotated = (meta.orientation ?? 1) >= 5 && (meta.orientation ?? 1) <= 8;
    width = rotated ? meta.height : meta.width;
    height = rotated ? meta.width : meta.height;

    if (width < params.minWidth || height < MIN_IMAGE_HEIGHT) {
      return {
        ok: false,
        reason: "RESOLUTION_TOO_LOW",
        detail: `${width}x${height} below ${params.minWidth}x${MIN_IMAGE_HEIGHT}`,
      };
    }
    const ratio = Math.max(width / Math.max(1, height), height / Math.max(1, width));
    if (ratio > MAX_ASPECT_RATIO) {
      return {
        ok: false,
        reason: "ASPECT_RATIO_EXTREME",
        detail: `Extreme aspect ratio ${width}x${height} (${ratio.toFixed(2)})`,
      };
    }

    dhash = await computeImageDhash(raw);
    for (const existing of params.seenDhash) {
      if (hammingDistance(dhash, existing) <= DHASH_HAMMING_THRESHOLD) {
        return {
          ok: false,
          reason: "DUPLICATE_DHASH",
          detail: "Perceptually similar image skipped (dHash)",
        };
      }
    }

    normalizedJpeg = await sharp(raw, { limitInputPixels: 25_000_000 })
      .rotate()
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 93, chromaSubsampling: "4:4:4" })
      .toBuffer();
  } catch {
    return { ok: false, reason: "INVALID_IMAGE", detail: "Failed image decode" };
  }

  const normalizedMd5 = createHash("md5").update(normalizedJpeg).digest("hex");
  if (params.seenMd5.has(normalizedMd5)) {
    return { ok: false, reason: "DUPLICATE_MD5", detail: "Normalized MD5 duplicate" };
  }

  const fileName = `${sanitizeSlug(params.prefix, 48)}_${width}x${height}_${md5.slice(0, 6)}.jpg`;
  try {
    const asset = await storeFn(
      normalizedJpeg,
      "image/jpeg",
      fileName,
      "image",
      undefined,
      false,
      {
        md5,
        dhash,
        sourceKind: params.sourceKind,
        sourceDomain: params.sourceDomain,
        purifyStatus: "raw",
      },
    );
    params.seenMd5.add(md5);
    params.seenMd5.add(normalizedMd5);
    params.seenDhash.push(dhash);
    return {
      ok: true,
      assetId: String(asset._id),
      fileName,
      width,
      height,
      md5,
      dhash,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "STORE_FAILED",
      detail: err instanceof AppError ? err.code : "storage_error",
    };
  }
}

export function harvestJobDto(job: any) {
  return {
    id: String(job._id),
    status: job.status,
    sourceMode: job.sourceMode,
    keywords: job.keywords ?? "",
    domains: job.domains ?? [],
    directUrls: job.directUrls ?? [],
    productId: job.productId ? String(job.productId) : null,
    limit: job.limit ?? 12,
    minWidth: job.minWidth ?? 1000,
    exclusions: job.exclusions ?? "",
    progress: job.progress ?? 0,
    stage: job.stage ?? "queued",
    stats: {
      scanned: Number(job.stats?.scanned ?? 0),
      blockedBlacklist: Number(job.stats?.blockedBlacklist ?? 0),
      skippedQualityOrDup: Number(job.stats?.skippedQualityOrDup ?? 0),
      saved: Number(job.stats?.saved ?? 0),
      errors: Number(job.stats?.errors ?? 0),
    },
    assetIds: (job.assetIds ?? []).map(String),
    logs: (job.logs ?? []).slice(-30),
    errorCode: job.errorCode ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export async function queueAssetHarvest(rawInput: unknown, actorId: string) {
  const input = assetHarvestInput.parse(rawInput);
  const normalizedDomains =
    input.sourceMode === "shopify"
      ? [...new Set(input.domains.map((d) => normalizeDomain(d)))]
      : [];
  const normalizedUrls =
    input.sourceMode === "direct_url"
      ? [...new Set(input.directUrls.map((u) => safePublicHarvestUrl(u).href))]
      : [];

  if (input.productId) {
    const exists = await Product.exists({
      _id: input.productId,
      status: { $ne: "archived" },
    });
    ensure(exists, 404, "NOT_FOUND");
  }

  let job: any;
  await mongoose.connection.transaction(async (session) => {
    [job] = await AssetHarvestJob.create(
      [
        {
          actorId,
          status: "queued",
          sourceMode: input.sourceMode,
          keywords: input.keywords,
          domains: normalizedDomains,
          directUrls: normalizedUrls,
          ...(input.productId ? { productId: input.productId } : {}),
          limit: input.limit,
          minWidth: input.minWidth,
          exclusions: input.exclusions,
          progress: 2,
          stage: "queued",
          stats: {
            scanned: 0,
            blockedBlacklist: 0,
            skippedQualityOrDup: 0,
            saved: 0,
            errors: 0,
          },
          assetIds: [],
          logs: ["Harvest job queued."],
        },
      ],
      { session },
    );
    await Task.create(
      [
        {
          kind: "catalog.harvest",
          operationId: "harvest:" + job._id,
          payload: { runId: String(job._id) } as any,
        },
      ],
      { session },
    );
    await AuditLog.create(
      [{ action: "asset.harvest.queued", actorId, targetId: String(job._id) }],
      { session },
    );
  });

  return harvestJobDto(job);
}

async function searchDuckDuckGoImages(
  query: string,
  maxCandidates: number,
  fetcher: PublicFetcher,
): Promise<Array<{ url: string; title: string; source: string }>> {
  const pageUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`;
  const pageRes = await fetcher(pageUrl, {
    accept: "text/html,application/xhtml+xml,*/*;q=0.8",
    maxBytes: MAX_TEXT_BYTES,
  });
  if (pageRes.status !== 200) return [];
  const html = pageRes.body.toString("utf8");
  const vqdMatch =
    html.match(/vqd=["']?([0-9-]+)["']?/i) ??
    html.match(/vqd=([0-9-]+)&/i);
  if (!vqdMatch) return [];

  const apiUrl = `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqdMatch[1])}&f=,,,,,&p=1`;
  const apiRes = await fetcher(apiUrl, {
    accept: "application/json,text/javascript,*/*;q=0.8",
    referer: "https://duckduckgo.com/",
    maxBytes: MAX_TEXT_BYTES,
  });
  if (apiRes.status !== 200) return [];
  const parsed = JSON.parse(apiRes.body.toString("utf8")) as {
    results?: Array<{ image?: string; title?: string; url?: string }>;
  };
  const out: Array<{ url: string; title: string; source: string }> = [];
  for (const item of (parsed.results ?? []).slice(0, maxCandidates)) {
    const imgUrl = String(item.image ?? "").trim();
    if (!imgUrl.startsWith("http")) continue;
    let source = "web";
    try {
      source = new URL(item.url || imgUrl).hostname.toLowerCase();
    } catch {
      /* ignore */
    }
    out.push({
      url: imgUrl,
      title: String(item.title ?? query).slice(0, 160),
      source,
    });
  }
  return out;
}

export async function processAssetHarvest(
  task: any,
  deps?: { fetcher?: PublicFetcher; storeFn?: typeof store },
) {
  const fetcher = deps?.fetcher ?? fetchPublicResource;
  const storeFn = deps?.storeFn ?? store;
  const job = await AssetHarvestJob.findById(task.payload.runId);
  ensure(job, 404, "NOT_FOUND");
  if (job.status === "complete") return harvestJobDto(job);

  const stats = {
    scanned: 0,
    blockedBlacklist: 0,
    skippedQualityOrDup: 0,
    saved: 0,
    errors: 0,
  };
  const logs: string[] = [];
  const savedAssetIds: string[] = [];

  const pushProgress = async (
    progress: number,
    stage: "probing" | "filtering" | "dedup" | "saving",
    message: string,
  ) => {
    logs.push(message.slice(0, 220));
    await AssetHarvestJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "running",
          progress: Math.max(0, Math.min(99, Math.round(progress))),
          stage,
          stats,
          assetIds: savedAssetIds,
          logs: logs.slice(-30),
        },
      },
    );
  };

  // Load org's existing MD5 & dHash fingerprints for cross-job deduplication
  const existingAssets = await Asset.find({
    status: "ready",
    mime: /^image\//,
  })
    .select("md5 dhash")
    .lean();
  const seenMd5 = new Set<string>();
  const seenDhash: string[] = [];
  for (const row of existingAssets) {
    if (typeof row.md5 === "string" && row.md5) seenMd5.add(row.md5);
    if (typeof row.dhash === "string" && row.dhash) seenDhash.push(row.dhash);
  }

  let productPrefix = "harvest";
  if (job.productId) {
    const prod = await Product.findById(job.productId)
      .select("sku name")
      .lean<{ sku?: string; name?: string } | null>();
    if (prod) productPrefix = sanitizeSlug(prod.sku || prod.name || "sku", 16);
  }

  const blacklist = parseBlacklist(job.exclusions ?? "");
  const kwList = String(job.keywords ?? "")
    .split(/[\n,;，；]+/)
    .map((k) => k.trim())
    .filter(Boolean);
  const kwTokens = kwList
    .flatMap((k) => k.split(/\s+/))
    .map((t) => t.toLowerCase())
    .filter((t) => t.length >= 2);
  const targetLimit = Math.max(1, Math.min(30, Number(job.limit || 12)));
  const minWidth = Math.max(600, Math.min(2400, Number(job.minWidth || 1000)));

  if (job.sourceMode === "shopify") {
    const domains: string[] = job.domains ?? [];
    await pushProgress(
      8,
      "probing",
      `Probing ${domains.length} benchmark Shopify catalog(s)...`,
    );

    for (let dIdx = 0; dIdx < domains.length; dIdx++) {
      if (savedAssetIds.length >= targetLimit) break;
      const domain = domains[dIdx];
      const endpoint = `https://${domain}/products.json?limit=250&page=1`;
      await pushProgress(
        10 + Math.round((dIdx * 18) / Math.max(1, domains.length)),
        "probing",
        `Probing ${domain}/products.json ...`,
      );
      let products: Array<{
        title?: string;
        product_type?: string;
        images?: Array<{ src?: string }>;
      }> = [];
      try {
        const res = await fetcher(endpoint, {
          accept: "application/json,*/*;q=0.8",
          referer: `https://${domain}/`,
          maxBytes: MAX_TEXT_BYTES,
        });
        if (res.status !== 200) {
          stats.errors++;
          logs.push(`[skip] ${domain} returned HTTP ${res.status}`);
          continue;
        }
        const parsed = JSON.parse(res.body.toString("utf8")) as {
          products?: typeof products;
        };
        products = Array.isArray(parsed.products) ? parsed.products : [];
      } catch (err) {
        stats.errors++;
        logs.push(
          `[error] ${domain}: ${err instanceof AppError ? err.code : "fetch_failed"}`,
        );
        continue;
      }

      const exact: typeof products = [];
      const partial: typeof products = [];
      for (const prod of products) {
        const title = String(prod.title ?? "").trim();
        const ptype = String(prod.product_type ?? "").trim();
        const hay = `${title} ${ptype}`.toLowerCase();
        stats.scanned++;
        if (matchesBlacklist(hay, blacklist)) {
          stats.blockedBlacklist++;
          continue;
        }
        if (!kwTokens.length || kwTokens.every((tok) => hay.includes(tok))) {
          exact.push(prod);
        } else if (kwTokens.some((tok) => hay.includes(tok))) {
          partial.push(prod);
        }
      }

      await pushProgress(
        28,
        "filtering",
        `${domain}: ${exact.length + partial.length} matched product(s), ${stats.blockedBlacklist} blocked by blacklist.`,
      );

      for (const prod of [...exact, ...partial]) {
        if (savedAssetIds.length >= targetLimit) break;
        const title = String(prod.title ?? "item");
        for (const img of (prod.images ?? []).slice(0, 3)) {
          if (savedAssetIds.length >= targetLimit) break;
          const src = String(img?.src ?? "").trim();
          if (!src) continue;
          const prefix = `${productPrefix}_${sanitizeSlug(domain.split(".")[0], 10)}_${sanitizeSlug(title, 16)}`;
          const verdict = await evaluateAndStoreHarvestImage({
            url: src,
            prefix,
            sourceKind: "shopify",
            sourceDomain: domain,
            minWidth,
            seenMd5,
            seenDhash,
            referer: `https://${domain}/`,
            fetcher,
            storeFn,
          });
          if (verdict.ok) {
            stats.saved++;
            savedAssetIds.push(verdict.assetId);
            const pct = Math.min(
              94,
              32 + Math.round((60 * savedAssetIds.length) / targetLimit),
            );
            await pushProgress(
              pct,
              "saving",
              `Saved (${savedAssetIds.length}/${targetLimit}): ${verdict.fileName}`,
            );
          } else {
            stats.skippedQualityOrDup++;
          }
        }
      }
    }
  } else if (job.sourceMode === "web_search") {
    await pushProgress(
      10,
      "probing",
      `Searching web HD images for: ${kwList.join(", ")} (>=${minWidth}px)...`,
    );
    const candidates: Array<{ url: string; title: string; source: string }> = [];
    for (const q of kwList.slice(0, 3)) {
      try {
        const found = await searchDuckDuckGoImages(
          q,
          Math.max(24, targetLimit * 3),
          fetcher,
        );
        candidates.push(...found);
      } catch (err) {
        stats.errors++;
        logs.push(
          `[search] ${q}: ${err instanceof AppError ? err.code : "search_failed"}`,
        );
      }
    }
    await pushProgress(
      26,
      "filtering",
      `Found ${candidates.length} candidate(s); running blacklist, quality & dHash gates...`,
    );

    for (let idx = 0; idx < candidates.length; idx++) {
      if (savedAssetIds.length >= targetLimit) break;
      const cand = candidates[idx];
      stats.scanned++;
      if (matchesBlacklist(`${cand.title} ${cand.url}`, blacklist)) {
        stats.blockedBlacklist++;
        continue;
      }
      const prefix = `${productPrefix}_${sanitizeSlug(cand.source.split(".")[0], 10)}_${String(idx).padStart(2, "0")}`;
      const verdict = await evaluateAndStoreHarvestImage({
        url: cand.url,
        prefix,
        sourceKind: "web_search",
        sourceDomain: cand.source,
        minWidth,
        seenMd5,
        seenDhash,
        fetcher,
        storeFn,
      });
      if (verdict.ok) {
        stats.saved++;
        savedAssetIds.push(verdict.assetId);
        const pct = Math.min(
          94,
          30 + Math.round((64 * savedAssetIds.length) / targetLimit),
        );
        await pushProgress(
          pct,
          "saving",
          `Saved (${savedAssetIds.length}/${targetLimit}): ${verdict.fileName}`,
        );
      } else {
        stats.skippedQualityOrDup++;
      }
    }
  } else {
    // direct_url mode: direct high-res image URLs or Shopify /products/<handle> pages
    const urls: string[] = (job.directUrls ?? []).slice(0, 20);
    await pushProgress(
      10,
      "probing",
      `Harvesting ${urls.length} direct URL(s) (>=${minWidth}px)...`,
    );

    for (let idx = 0; idx < urls.length; idx++) {
      if (savedAssetIds.length >= targetLimit) break;
      const targetUrl = urls[idx];
      stats.scanned++;
      if (matchesBlacklist(targetUrl, blacklist)) {
        stats.blockedBlacklist++;
        continue;
      }
      let host = "direct";
      let pathname = "";
      try {
        const u = new URL(targetUrl);
        host = u.hostname.toLowerCase();
        pathname = u.pathname;
      } catch {
        stats.errors++;
        continue;
      }

      // If user pasted a Shopify product page URL, auto-probe `<url>.json` for HD product plates
      const isShopifyProductPage =
        /\/products\/[^/]+$/i.test(pathname) &&
        !/\.(?:jpe?g|png|webp|gif|avif)$/i.test(pathname);
      if (isShopifyProductPage) {
        try {
          const jsonUrl = targetUrl.replace(/\/+$/, "") + ".json";
          const res = await fetcher(jsonUrl, {
            accept: "application/json,*/*;q=0.8",
            referer: `https://${host}/`,
            maxBytes: MAX_TEXT_BYTES,
          });
          if (res.status === 200) {
            const parsed = JSON.parse(res.body.toString("utf8")) as {
              product?: { title?: string; images?: Array<{ src?: string }> };
            };
            const title = parsed.product?.title ?? "product";
            for (const img of (parsed.product?.images ?? []).slice(0, 4)) {
              if (savedAssetIds.length >= targetLimit) break;
              if (!img?.src) continue;
              const verdict = await evaluateAndStoreHarvestImage({
                url: img.src,
                prefix: `${productPrefix}_${sanitizeSlug(title, 16)}`,
                sourceKind: "direct_url",
                sourceDomain: host,
                minWidth,
                seenMd5,
                seenDhash,
                referer: `https://${host}/`,
                fetcher,
                storeFn,
              });
              if (verdict.ok) {
                stats.saved++;
                savedAssetIds.push(verdict.assetId);
              } else {
                stats.skippedQualityOrDup++;
              }
            }
            await pushProgress(
              24 + Math.round((68 * (idx + 1)) / Math.max(1, urls.length)),
              "saving",
              `Processed product URL ${idx + 1}/${urls.length} (${savedAssetIds.length} saved)`,
            );
            continue;
          }
        } catch {
          // Fall through to direct image download attempt
        }
      }

      const verdict = await evaluateAndStoreHarvestImage({
        url: targetUrl,
        prefix: `${productPrefix}_url_${String(idx).padStart(2, "0")}`,
        sourceKind: "direct_url",
        sourceDomain: host,
        minWidth,
        seenMd5,
        seenDhash,
        fetcher,
        storeFn,
      });
      if (verdict.ok) {
        stats.saved++;
        savedAssetIds.push(verdict.assetId);
        await pushProgress(
          Math.min(94, 24 + Math.round((70 * (idx + 1)) / Math.max(1, urls.length))),
          "saving",
          `Saved (${savedAssetIds.length}/${targetLimit}): ${verdict.fileName}`,
        );
      } else {
        stats.skippedQualityOrDup++;
        logs.push(`[skip] ${host}: ${verdict.reason}`);
      }
    }
  }

  logs.push(
    `Complete: saved ${stats.saved}, blocked ${stats.blockedBlacklist}, skipped quality/dup ${stats.skippedQualityOrDup}, errors ${stats.errors}.`,
  );

  // Fence-checked transaction to finalize job and optionally bind assets to target Product
  await mongoose.connection.transaction(async (session) => {
    await fenceTask(task, session);
    if (job.productId && savedAssetIds.length > 0) {
      const prod = await Product.findById(job.productId).session(session);
      if (prod && prod.status !== "archived") {
        const existingIds = (prod.assetIds ?? []).map(String);
        const merged = [...new Set([...existingIds, ...savedAssetIds])].slice(0, 20);
        prod.assetIds = merged;
        prod.revision = (prod.revision ?? 1) + 1;
        await prod.save({ session });
      }
    }
    await AssetHarvestJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "complete",
          stage: "complete",
          progress: 100,
          stats,
          assetIds: savedAssetIds,
          logs: logs.slice(-30),
        },
        $unset: { errorCode: 1 },
      },
      { session },
    );
    await AuditLog.create(
      [
        {
          action: "asset.harvest.completed",
          actorId: job.actorId,
          targetId: String(job._id),
        },
      ],
      { session },
    );
  });

  const updated = await AssetHarvestJob.findById(job._id);
  return harvestJobDto(updated);
}
