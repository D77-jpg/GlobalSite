import { repetitionFindings } from "./agents/repetition-guard";
import type { PageInput } from "../validators/sites.validator";
import { settle } from "./usage.service";
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { zipSync, unzipSync } from "fflate";
import sharp from "sharp";
import { config } from "../config";
import { ensure, AppError } from "../errors";
import { buildStatic } from "./static-builder.service";
import { storeArtifact, readArtifact, readAsset } from "./storage.service";
import { tenantContext } from "../models/tenant-context";
import type { Snapshot } from "./static-template.service";
export async function captureSitePage(
  snapshot: Snapshot,
  pagePath: string,
  operationKey?: string,
) {
  const organizationId = tenantContext()?.organizationId;
  ensure(organizationId, 403, "FORBIDDEN");
  const parent = path.resolve(
      config.storage,
      ".reviews",
      String(organizationId),
    ),
    root = path.join(parent, randomUUID());
  const key = operationKey ?? randomUUID();
  try {
    const body = await readArtifact(key);
    const files = unzipSync(body);
    ensure(files["report.json"], 409, "ARTIFACT_INVALID");
    const metrics = JSON.parse(
      Buffer.from(files["report.json"]).toString("utf8"),
    );
    await settle("storage_bytes", "artifact:" + key, body.length);
    const guardrails = files["guardrails.json"]
      ? JSON.parse(Buffer.from(files["guardrails.json"]).toString("utf8"))
      : undefined;
    return { artifactKey: key, metrics, guardrails };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  await fs.mkdir(root, { recursive: true });
  try {
    const built = await buildStatic(snapshot, undefined, "review");
    await fs.mkdir(path.join(root, "files"), { recursive: true });
    for (const [name, body] of Object.entries(built.files)) {
      ensure(!/(^\/|\\|\.\.)/.test(name), 409, "ARTIFACT_INVALID");
      const file = path.join(root, "files", name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, body);
    }
    await fs.writeFile(
      path.join(root, "input.json"),
      JSON.stringify({ files: Object.keys(built.files), pagePath }),
    );
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--max-old-space-size=384",
          path.resolve(__dirname, "../../builder/review.mjs"),
          root,
        ],
        {
          windowsHide: true,
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            TEMP: root,
            TMP: root,
            HOME: root,
            USERPROFILE: root,
            PLAYWRIGHT_BROWSERS_PATH:
              process.env.PLAYWRIGHT_BROWSERS_PATH ??
              path.dirname(
                path.dirname(path.dirname(chromium.executablePath())),
              ),
          },
          stdio: "ignore",
        },
      );
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new AppError(409, "REVIEW_BROWSER_UNAVAILABLE"));
      }, 90000);
      child.on("error", () => {
        clearTimeout(timer);
        reject(new AppError(409, "REVIEW_BROWSER_UNAVAILABLE"));
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new AppError(409, "REVIEW_BROWSER_UNAVAILABLE"));
      });
    });
    const report = JSON.parse(
      await fs.readFile(path.join(root, "report.json"), "utf8"),
    );
    const files: Record<string, Uint8Array> = {
      "report.json": Buffer.from(JSON.stringify(report)),
    };
    files["guardrails.json"] = await fs.readFile(
      path.join(root, "guardrails.json"),
    );
    for (const width of [375, 768, 1440, 390, "fold"]) {
      const body = await fs.readFile(path.join(root, width + ".jpg"));
      ensure(body.length <= 8 * 1024 * 1024, 413, "ARTIFACT_TOO_LARGE");
      files[width + ".jpg"] = body;
    }
    const artifactKey = await storeArtifact(
      Buffer.from(zipSync(files, { mtime: new Date("2026-01-01T00:00:00Z") })),
      key,
    );
    return {
      artifactKey,
      metrics: report,
      guardrails: JSON.parse(Buffer.from(files["guardrails.json"]).toString()),
    };
  } finally {
    ensure(path.dirname(root) === parent, 409, "ARTIFACT_INVALID");
    await fs.rm(root, { recursive: true, force: true });
  }
}
export async function reviewScreenshot(key: string, width: number) {
  ensure([375, 768, 1440].includes(width));
  const files = unzipSync(await readArtifact(key));
  const bytes = files[width + ".jpg"];
  ensure(bytes, 404, "NOT_FOUND");
  return Buffer.from(bytes);
}
// Limit decoded JPEG bytes as well as the encoded request. Never mislabel
// historical 375px captures as an actual 390px mobile viewport.
export const MAX_REVIEW_JPEG_BYTES = 640 * 1024;
export const MAX_REVIEW_BYTES = 1600 * 1024;
export async function prepareReviewImages(files: Record<string, Uint8Array>) {
  const frames = [
    ["fold.jpg", "Desktop first viewport", 1440, 900],
    ["1440.jpg", "Desktop full page (scaled)", 1440, 3200],
    ["390.jpg", "Mobile full page (scaled)", 390, 3200],
  ] as const;
  const images: { label: string; data: string }[] = [];
  let remaining = MAX_REVIEW_BYTES;
  for (const [file, label, width, height] of frames) {
    const raw = files[file];
    if (!raw || raw.length > 8 * 1024 * 1024) return [];
    const source = sharp(raw, { limitInputPixels: 1440 * 14000 });
    const meta = await source.metadata();
    if (
      meta.format !== "jpeg" ||
      meta.width !== width ||
      (file === "fold.jpg" && meta.height !== height)
    )
      return [];
    let bytes: Buffer | undefined;
    for (const quality of [76, 58, 40]) {
      const body = await source
        .clone()
        .resize({
          width: file === "1440.jpg" ? 960 : width,
          height,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality })
        .toBuffer();
      if (body.length <= Math.min(MAX_REVIEW_JPEG_BYTES, remaining)) {
        bytes = body;
        break;
      }
    }
    if (!bytes) return [];
    remaining -= bytes.length;
    images.push({
      label: width + "px " + label,
      data: "data:image/jpeg;base64," + bytes.toString("base64"),
    });
  }
  return images;
}
export async function reviewImages(key: string) {
  const files = unzipSync(await readArtifact(key));
  return prepareReviewImages(files);
}

export async function assetImages(
  ids: string[],
  options: { limit?: number; labelPrefix?: string } = {},
) {
  const limit = options.limit ?? 4;
  const images = [];
  for (const id of [...new Set(ids)].slice(0, limit)) {
    const asset = await readAsset(id, "thumb");
    const body = await sharp(asset.body)
      .resize({ width: 480, height: 480, fit: "inside" })
      .jpeg({ quality: 65 })
      .toBuffer();
    images.push({
      label: options.labelPrefix
        ? `${options.labelPrefix} (${id})`
        : "Selected product asset " +
          id +
          "; illustration is not business evidence",
      data: "data:image/jpeg;base64," + body.toString("base64"),
    });
  }
  return images;
}

// Measurements support a critique; they never claim subjective visual excellence.
export function measuredFindings(metrics: any[], page?: PageInput) {
  const findings: {
    blockKey: string | null;
    code: "layout" | "repetition" | "imagery";
    severity: "warning" | "error";
    recommendation: string;
  }[] = page ? repetitionFindings(page) : [];
  if (metrics.some((m) => m.discoverySections > 1))
    findings.push({
      blockKey: null,
      code: "repetition",
      severity: "warning",
      recommendation:
        "Review repeated product/category discovery sections; keep one clear browsing decision instead of repeating the same range.",
    });
  if (metrics.some((m) => m.repeatedHeadings?.length))
    findings.push({
      blockKey: null,
      code: "repetition",
      severity: "warning",
      recommendation:
        "Repeated section headings reduce information hierarchy. Give each section a distinct buyer decision or merge it.",
    });
  for (const section of metrics.find((m) => m.width === 1440)?.sections ?? []) {
    if (section.height > 1800 && section.words < 100)
      findings.push({
        blockKey: section.id?.replace(/^block-/, "") || null,
        code: "layout",
        severity: "warning",
        recommendation:
          "This section is unusually tall for its information. Reduce media scale or choose a compact index/gallery frame, then inspect desktop and phone screenshots.",
      });
  }
  return findings.slice(0, 6);
}
