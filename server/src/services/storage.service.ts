// Adapted from GlobalCRM storage.service.ts @ a94a285; independent tenant storage.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import mongoose from "mongoose";
import sharp from "sharp";
import {
  Asset,
  Product,
  FactSheet,
  AgentRun,
  UsageBucket,
  Site,
  SiteBlock,
  PublishingSettings,
} from "../models";
import { tenantContext } from "../models/tenant-context";
import type {
  AssetPurifyStatus,
  AssetRow,
  AssetSourceKind,
} from "../models/types";
import { ensure, AppError } from "../errors";
import { config } from "../config";
import { reserve, settle } from "./usage.service";
import { s3Delete, s3Get, s3Put } from "./object-storage.service";
function location(key: string) {
  const org = tenantContext()?.organizationId;
  ensure(org, 403, "TENANT_REQUIRED");
  ensure(/^[a-f0-9-]{36}$/.test(key));
  const root = path.resolve(config.storage, org),
    target = path.resolve(root, key);
  ensure(path.dirname(target) === root);
  return { org, root, target };
}
async function writeObject(key: string, body: Buffer, mime: string) {
  const l = location(key);
  if (config.storageDriver === "s3") {
    await s3Put(l.org, key, body, mime);
    return;
  }
  await fs.mkdir(l.root, { recursive: true });
  await fs.writeFile(l.target, body, { flag: "wx" });
}
async function readObject(key: string, maxBytes: number) {
  const l = location(key);
  if (config.storageDriver === "s3") return s3Get(l.org, key, maxBytes);
  const stat = await fs.lstat(l.target);
  ensure(
    stat.isFile() && !stat.isSymbolicLink() && stat.size <= maxBytes,
    404,
    "NOT_FOUND",
  );
  return fs.readFile(l.target);
}
export async function deleteStoredObject(key: string) {
  const l = location(key);
  if (config.storageDriver === "s3") {
    await s3Delete(l.org, key);
    return;
  }
  await fs.rm(l.target, { force: true });
}
export function detectMime(b: Buffer) {
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  if (
    b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  if (b.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}
export type StoreAssetMeta = {
  md5?: string;
  dhash?: string;
  sourceKind?: AssetSourceKind;
  sourceDomain?: string;
  purifyStatus?: AssetPurifyStatus;
  purifyMode?: string;
  sourceAssetId?: string;
};

export async function store(
  body: Buffer,
  mime: string,
  fileName = "asset",
  kind?: string,
  crmImportKey?: string,
  generatedConcept = false,
  meta?: StoreAssetMeta,
) {
  ensure(
    body.length > 0 && body.length <= 10 * 1024 * 1024,
    413,
    "BODY_TOO_LARGE",
  );
  ensure(detectMime(body) === mime, 400, "FILE_INVALID");
  ensure(!kind || ["image", "document", "certificate"].includes(kind));
  const parts: { key: string; body: Buffer; mime: string; name: string }[] = [];
  let width: number | undefined, height: number | undefined;
  if (mime.startsWith("image/")) {
    try {
      const image = sharp(body, {
          limitInputPixels: 20_000_000,
          failOn: "error",
        }),
        m = await image.metadata();
      ensure(m.width && m.height && (m.pages ?? 1) === 1, 400, "FILE_INVALID");
      const format =
        mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpeg" : "webp";
      const canonical = await image
        .rotate()
        .resize({
          width: 2400,
          height: 2400,
          fit: "inside",
          withoutEnlargement: true,
        })
        .toFormat(format)
        .toBuffer({ resolveWithObject: true });
      width = canonical.info.width;
      height = canonical.info.height;
      parts.push({
        key: randomUUID(),
        body: canonical.data,
        mime,
        name: "original",
      });
      for (const [name, size] of [
        ["thumb", 320],
        ["webp", 1600],
      ] as const)
        parts.push({
          key: randomUUID(),
          body: await sharp(canonical.data)
            .resize({
              width: size,
              height: size,
              fit: "inside",
              withoutEnlargement: true,
            })
            .webp({ quality: 82 })
            .toBuffer(),
          mime: "image/webp",
          name,
        });
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(400, "FILE_INVALID");
    }
  } else parts.push({ key: randomUUID(), body, mime, name: "original" });
  ensure(
    parts.every((p) => p.body.length <= 10 * 1024 * 1024),
    413,
    "BODY_TOO_LARGE",
  );
  const original = parts[0],
    total = parts.reduce((n, p) => n + p.body.length, 0),
    op = original.key;
  await reserve("storage_bytes", total, op);
  let asset: any;
  try {
    for (const p of parts) {
      await writeObject(p.key, p.body, p.mime);
    }
    asset = await Asset.create({
      key: original.key,
      ...(generatedConcept ? { generatedConcept: true } : {}),
      bytes: original.body.length,
      ...(crmImportKey ? { crmImportKey } : {}),
      totalBytes: total,
      mime,
      sha256: createHash("sha256").update(original.body).digest("hex"),
      md5: meta?.md5 ?? createHash("md5").update(original.body).digest("hex"),
      ...(meta?.dhash ? { dhash: meta.dhash } : {}),
      sourceKind:
        meta?.sourceKind ?? (generatedConcept ? "ai_generated" : "upload"),
      ...(meta?.sourceDomain ? { sourceDomain: meta.sourceDomain.slice(0, 180) } : {}),
      purifyStatus: meta?.purifyStatus ?? "none",
      ...(meta?.purifyMode ? { purifyMode: meta.purifyMode.slice(0, 48) } : {}),
      ...(meta?.sourceAssetId ? { sourceAssetId: meta.sourceAssetId } : {}),
      fileName: [...fileName]
        .map((c) => (c.charCodeAt(0) < 32 || c === "\\" || c === "/" ? "_" : c))
        .join("")
        .slice(0, 160),
      kind: kind ?? (mime.startsWith("image/") ? "image" : "document"),
      width,
      height,
      variants: Object.fromEntries(
        parts
          .slice(1)
          .map((p) => [
            p.name,
            { key: p.key, bytes: p.body.length, mime: p.mime },
          ]),
      ),
    });
    await settle("storage_bytes", op, total);
    return asset;
  } catch (e) {
    if (asset) await Asset.deleteOne({ _id: asset._id });
    for (const p of parts) await deleteStoredObject(p.key).catch(() => {});
    await settle("storage_bytes", op, 0);
    throw e;
  }
}
// Presentation only. An uploaded file can have any name, including a generator's
// naming pattern. Only use composition names for system-generated concepts.
function mediaCategory(a: AssetRow) {
  if (a.kind === "certificate") return "certificate";
  if (a.mime === "application/pdf" || a.kind === "document") return "document";
  if (a.originKey?.startsWith("restage:")) return "studio";
  if (!a.generatedConcept || a.originKey?.startsWith("s38:verona-catalogue-v1:"))
    return "image";
  const name = a.fileName ?? "";
  if (/^AI-(?:concept-)?logo-/.test(name)) return "logo";
  if (name.startsWith("AI-concept-campaign-")) return "campaign";
  if (name.startsWith("AI-concept-still-life-")) return "still-life";
  if (name.startsWith("AI-concept-detail-")) return "detail";
  return "concept";
}

export function publicAsset(a: any) {
  return {
    id: String(a._id),
    fileName: a.fileName ?? "asset",
    kind: a.kind ?? "image",
    mediaCategory: mediaCategory(a),
    mime: a.mime,
    bytes: a.bytes,
    totalBytes: a.totalBytes ?? a.bytes,
    sha256: a.sha256,
    width: a.width ?? null,
    height: a.height ?? null,
    sourceKind: a.sourceKind ?? (a.generatedConcept ? "ai_generated" : "upload"),
    sourceDomain: a.sourceDomain ?? null,
    purifyStatus: a.purifyStatus ?? "none",
    purifyMode: a.purifyMode ?? null,
    sourceAssetId: a.sourceAssetId ? String(a.sourceAssetId) : null,
    createdAt: a.createdAt,
    url: "/api/v1/assets/" + a._id,
    thumbnailUrl: a.variants?.thumb
      ? "/api/v1/assets/" + a._id + "?variant=thumb"
      : null,
    webpUrl: a.variants?.webp
      ? "/api/v1/assets/" + a._id + "?variant=webp"
      : null,
  };
}
export async function readAsset(id: string, variant?: string) {
  const asset = await Asset.findOne({ _id: id, status: "ready" });
  ensure(asset, 404, "NOT_FOUND");
  ensure(!variant || ["thumb", "webp"].includes(variant));
  const part = variant ? asset.variants?.[variant] : undefined;
  ensure(!variant || part, 404, "NOT_FOUND");
  return {
    asset,
    body: await readObject(part?.key ?? asset.key, 10 * 1024 * 1024),
    mime: part?.mime ?? asset.mime,
  };
}
export async function removeAsset(id: string) {
  let asset: any;
  await mongoose.connection.transaction(async (session) => {
    asset = await Asset.findOne({
      _id: id,
      status: { $in: ["ready", "deleting"] },
    }).session(session);
    ensure(asset, 404, "NOT_FOUND");
    ensure(
      !(await Product.exists({ assetIds: id }).session(session)) &&
        !(await Site.exists({ logoId: id }).session(session)) &&
        !(await PublishingSettings.exists({
          "seoAnalytics.ogImageAssetId": id,
        }).session(session)) &&
        !(await SiteBlock.exists({
          $or: [{ assetId: id }, { "items.assetId": id }],
        }).session(session)) &&
        !(await FactSheet.exists({
          "source.kind": "asset",
          "source.refId": id,
          status: { $in: ["candidate", "confirmed"] },
        }).session(session)) &&
        !(await AgentRun.exists({
          "source.kind": "asset",
          "source.id": id,
          status: { $in: ["queued", "running"] },
        }).session(session)),
      409,
      "ASSET_IN_USE",
    );
    await Asset.updateOne(
      { _id: id },
      { $set: { status: "deleting" } },
      { session },
    );
  });
  for (const key of [
    asset.key,
    ...Object.values(asset.variants ?? {}).map((v: any) => v.key),
  ])
    await deleteStoredObject(key);
  await mongoose.connection.transaction(async (session) => {
    const row = await Asset.findOne({ _id: id, status: "deleting" }).session(
      session,
    );
    if (!row) return;
    const total = row.totalBytes ?? row.bytes;
    const updated = await UsageBucket.updateOne(
      {
        metric: "storage_bytes",
        period: "lifetime",
        consumed: { $gte: total },
      },
      { $inc: { consumed: -total } },
      { session },
    );
    ensure(updated.modifiedCount === 1, 409, "STORAGE_ACCOUNTING_CONFLICT");
    await Asset.deleteOne({ _id: id, status: "deleting" }, { session });
  });
}

/** Private immutable build objects, separate from uploaded business Assets. */
export async function storeArtifact(body: Buffer, operationId: string) {
  ensure(
    body.length > 0 && body.length <= 100 * 1024 * 1024,
    413,
    "ARTIFACT_TOO_LARGE",
  );
  const key = operationId;
  const l = location(key);
  await reserve("storage_bytes", body.length, "artifact:" + key);
  if (config.storageDriver === "s3") {
    await s3Put(l.org, key, body, "application/octet-stream");
  } else {
    await fs.mkdir(l.root, { recursive: true });
    try {
      await fs.writeFile(l.target, body, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      ensure(
        createHash("sha256")
          .update(await fs.readFile(l.target))
          .digest("hex") === createHash("sha256").update(body).digest("hex"),
        409,
        "ARTIFACT_CONFLICT",
      );
    }
  }
  await settle("storage_bytes", "artifact:" + key, body.length);
  return key;
}
export async function readArtifact(key: string) {
  return readObject(key, 100 * 1024 * 1024);
}
