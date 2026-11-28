import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { neededMediaIds, type MediaId } from "./s38-demo-data";

const maxMediaFileBytes = 4 * 1024 * 1024;
const maxMediaTotalBytes = 48 * 1024 * 1024;
const maxManifestBytes = 256 * 1024;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const plainText = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const bilingual = (limit: number) =>
  z.object({ en: plainText(limit), zh: plainText(limit) });
const imageSize = z.number().int().min(320).max(2400);
const entry = z.object({
  id: z.string(),
  file: z.string(),
  source: z.object({
    title: plainText(240),
    photographer: plainText(160),
    provider: plainText(100),
    page: plainText(500),
    downloadUrl: plainText(800),
    sha256: digest,
  }),
  license: z.object({ name: plainText(120), url: plainText(300) }),
  modifications: bilingual(400),
  alt: bilingual(200),
  illustrative: z.literal(true),
  sha256: digest,
  width: imageSize,
  height: imageSize,
});
const manifestShape = z.object({
  items: z.array(entry).length(neededMediaIds.length),
});
export type MediaCredit = z.infer<typeof entry> & { id: MediaId };
export type VerifiedMedia = { credit: MediaCredit; body: Buffer };

const creditPage = (u: URL) =>
  (u.hostname === "wordpress.org" &&
    /^\/photos\/photo\/[a-z0-9]+\/$/i.test(u.pathname)) ||
  (u.hostname === "commons.wikimedia.org" &&
    /^\/wiki\/File:[^/]+$/.test(u.pathname));
const validDownload = (u: URL, page: URL) =>
  page.hostname === "wordpress.org"
    ? u.hostname === "pd.w.org" && u.pathname.startsWith("/202")
    : ["upload.wikimedia.org", "thumb.wikimedia.org"].includes(u.hostname) &&
      u.pathname.startsWith("/wikipedia/commons/");
const validLicense = (u: URL, page: URL, name: string) => {
  if (page.hostname === "commons.wikimedia.org" && u.href === page.href)
    return name === "Public domain"; // Explicit author release on this audited file's own rights page.
  if (u.hostname !== "creativecommons.org") return false;
  if (u.pathname === "/publicdomain/zero/1.0/")
    return /^CC0 1\.0\b/i.test(name);
  const by = /^\/licenses\/by\/(2\.0|3\.0|4\.0)\/$/.exec(u.pathname);
  return (
    page.hostname === "commons.wikimedia.org" &&
    !!by &&
    name === `CC BY ${by[1]}`
  );
};
function url(value: string): URL {
  const parsed = new URL(value);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.hash ||
    parsed.search
  )
    throw new Error("S38_DEMO_MEDIA_MANIFEST_INVALID");
  return parsed;
}
function renderCredit(credit: MediaCredit) {
  // The existing text renderer escapes attribution. This never fetches a URL
  // or turns a photo license into evidence of a business claim.
  const page = url(credit.source.page);
  if (
    !creditPage(page) ||
    !validDownload(url(credit.source.downloadUrl), page) ||
    !validLicense(url(credit.license.url), page, credit.license.name)
  )
    throw new Error("S38_DEMO_MEDIA_MANIFEST_INVALID");
}

/** Strict by purpose: every approved slot exists, and no path or image aliases another slot. */
export function parseDemoManifest(value: unknown): MediaCredit[] {
  try {
    const { items } = manifestShape.parse(value);
    const expected = new Set<string>(neededMediaIds);
    const sources = new Set<string>();
    const sourceHashes = new Set<string>();
    const exportHashes = new Set<string>();
    return items.map((raw) => {
      const credit = raw as MediaCredit;
      if (
        !expected.delete(credit.id) ||
        credit.file !== `${credit.id}.webp` ||
        sources.has(credit.source.page) ||
        sourceHashes.has(credit.source.sha256) ||
        exportHashes.has(credit.sha256)
      )
        throw new Error("S38_DEMO_MEDIA_MANIFEST_INVALID");
      renderCredit(credit);
      sources.add(credit.source.page);
      sourceHashes.add(credit.source.sha256);
      exportHashes.add(credit.sha256);
      return credit;
    });
  } catch {
    // Zod or URL errors can contain caller data. Only the fixed code propagates.
    throw new Error("S38_DEMO_MEDIA_MANIFEST_INVALID");
  }
}

async function readRegular(file: string, cap: number) {
  const stat = await fs.lstat(file);
  const size = stat.size;
  if (!stat.isFile() || !size || size > cap)
    throw new Error("S38_DEMO_MEDIA_INVALID");
  const bytes = await fs.readFile(file);
  if (bytes.length !== size) throw new Error("S38_DEMO_MEDIA_INVALID");
  return bytes;
}

/** Validate the packaged bytes before loading any database or app module. Never download media. */
export async function loadDemoMedia(
  directory: string,
): Promise<VerifiedMedia[]> {
  const root = await fs.lstat(directory);
  if (!root.isDirectory() || (await fs.realpath(directory)) !== directory)
    throw new Error("S38_DEMO_MEDIA_INVALID");
  const bytes = await readRegular(
    join(directory, "manifest.json"),
    maxManifestBytes,
  );
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("S38_DEMO_MEDIA_MANIFEST_INVALID");
  }
  const credits = parseDemoManifest(raw);
  const { default: sharp } = await import("sharp");
  const verified: VerifiedMedia[] = [];
  let total = 0;
  for (const credit of credits) {
    const body = await readRegular(
      join(directory, credit.file),
      maxMediaFileBytes,
    );
    total += body.length;
    if (
      total > maxMediaTotalBytes ||
      createHash("sha256").update(body).digest("hex") !== credit.sha256
    )
      throw new Error("S38_DEMO_MEDIA_INVALID");
    const image = sharp(body, {
      limitInputPixels: 20_000_000,
      failOn: "warning",
    });
    const meta = await image.metadata();
    if (
      meta.format !== "webp" ||
      (meta.pages ?? 1) !== 1 ||
      meta.width !== credit.width ||
      meta.height !== credit.height
    )
      throw new Error("S38_DEMO_MEDIA_INVALID");
    // A header alone cannot prove the image actually decodes.
    await image.stats();
    verified.push({ credit, body });
  }
  return verified;
}
