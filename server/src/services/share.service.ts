import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { config } from "../config";
import { ensure } from "../errors";
import {
  Organization,
  ShareLink,
  ShareComment,
  SitePage,
  SiteVersion,
  RateLimit,
} from "../models";
import {
  runIdentity,
  runShareLookup,
  runWithTenant,
  tenantContext,
} from "../models/tenant-context";
import { digest } from "./mail.service";
import { ownSite } from "./sites.service";
import { ownVersion, validVersion, exportVersion } from "./publishing.service";
import { encrypt, decrypt, otpHash } from "./credential-crypto";
import { unpack } from "./static-builder.service";
import { displayText, reviewPage } from "./review-page.service";
import type { SnapshotPage } from "./static-template.service";

export const createInput = z
  .object({
    hours: z.union([
      z.literal(1),
      z.literal(24),
      z.literal(72),
      z.literal(168),
    ]),
    requestId: z.string().uuid(),
  })
  .strict();
export const feedbackInput = z
  .object({
    index: z.number().int().nonnegative(),
    requestId: z.string().uuid(),
    text: z
      .string()
      .max(800)
      .transform((value) =>
        value
          .normalize("NFC")
          .replace(/<[^<>]*>/g, "")
          .replace(/[<>\p{Cf}]/gu, "")
          .replace(/[^\S\n]+/g, " ")
          .replace(/\p{Cc}/gu, (c) => (c === "\n" ? c : ""))
          .trim(),
      )
      .pipe(z.string().min(1).max(800)),
  })
  .strict();

const active = () => ({ expiresAt: { $gt: new Date() }, revokedAt: null });
const linkDto = (row: any) => ({
  id: String(row._id),
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
});

export async function createLink(
  id: string,
  actorId: string,
  input: z.infer<typeof createInput>,
) {
  const version = await ownVersion(id);
  ensure(
    version.status === "ready" && version.artifactHash && version.artifactKey,
    409,
    "VERSION_NOT_READY",
  );
  ensure(!(await ownSite(String(version.siteId))).demoOnly, 409, "DEMO_ONLY");
  await validVersion(version);
  const token = randomBytes(32).toString("base64url");
  const link = await ShareLink.create({
    siteId: version.siteId,
    versionId: version._id,
    actorId,
    requestId: input.requestId,
    tokenHash: digest(token),
    expiresAt: new Date(Date.now() + input.hours * 3600000),
  });
  return {
    link: linkDto(link),
    url: new URL(config.origin).origin + "/review#" + token,
  };
}

export async function listLinks(versionId: string) {
  await ownVersion(versionId);
  return (
    await ShareLink.find({ versionId, ...active() }).sort({ _id: -1 })
  ).map(linkDto);
}

export async function revoke(id: string) {
  const result = await ShareLink.updateOne(
    { _id: id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  ensure(result.matchedCount, 404, "NOT_FOUND");
  return { revoked: true };
}

const purpose = (id: string) =>
  "share-feedback:" + tenantContext()!.organizationId + ":" + id;
export async function listComments(siteId: string, before?: string) {
  await ownSite(siteId);
  const rows = await ShareComment.find({
    siteId,
    ...(before ? { _id: { $lt: before } } : {}),
  })
    .select("+message")
    .sort({ _id: -1 })
    .limit(30);
  return rows.map((row) => ({
    id: String(row._id),
    versionNumber: row.versionNumber,
    pageId: String(row.pageId),
    pageTitle: row.pageTitle,
    text: decrypt(row.message, purpose(String(row._id))),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function limit(key: string, maximum: number) {
  const minute = Math.floor(Date.now() / 60000);
  const row = await runIdentity(() =>
    RateLimit.findOneAndUpdate(
      { key: otpHash(minute + ":" + key, "review") },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date((minute + 2) * 60000) },
      },
      { upsert: true, new: true },
    ).exec(),
  );
  ensure(row.count <= maximum, 429, "RATE_LIMITED");
}

// The only pre-tenant query projects the organization. The full link and
// version are always resolved again with a tenant predicate, never by caller IDs.
export async function withLink<T>(
  authorization: string | undefined,
  action: (link: any) => Promise<T>,
) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? "")?.[1];
  ensure(token, 404, "NOT_FOUND");
  const tokenHash = digest(token);
  const route = await runShareLookup(tokenHash, async () =>
    ShareLink.findOne({ tokenHash }, { organizationId: 1, _id: 0 })
      .lean<{ organizationId: mongoose.Types.ObjectId } | null>()
      .exec(),
  );
  ensure(route, 404, "NOT_FOUND");
  const org = String(route.organizationId);
  ensure(
    await runIdentity(() =>
      Organization.exists({ _id: org, status: "active" }).exec(),
    ),
    404,
    "NOT_FOUND",
  );
  return runWithTenant(org, async () => {
    const link = await ShareLink.findOne({ tokenHash, ...active() });
    ensure(link, 404, "NOT_FOUND");
    return action(link);
  });
}

async function versionFor(link: any) {
  const version = await SiteVersion.findOne({
    _id: link.versionId,
    siteId: link.siteId,
    status: "ready",
  });
  ensure(version, 404, "NOT_FOUND");
  const site = await ownSite(String(link.siteId));
  ensure(!site.demoOnly && site.status !== "archived", 404, "NOT_FOUND");
  return version;
}
const titles = (pages: SnapshotPage[]) =>
  pages.map((p) => displayText(p.title) || displayText(p.path));

export async function readPage(link: any, index: number) {
  const version = await versionFor(link);
  const pages: SnapshotPage[] = version.snapshot.pages;
  ensure(pages[index], 404, "NOT_FOUND");
  // Shares use validated immutable bytes, never the private preview with its inquiry grant.
  const view = reviewPage(
    unpack(await exportVersion(String(version._id))),
    pages,
    index,
  );
  ensure(
    await ShareLink.exists({ _id: link._id, ...active() }),
    404,
    "NOT_FOUND",
  );
  return {
    index,
    titles: titles(pages),
    expiresAt: link.expiresAt.toISOString(),
    ...view,
  };
}

export async function receive(link: any, input: z.infer<typeof feedbackInput>) {
  const version = await versionFor(link);
  const pages: SnapshotPage[] = version.snapshot.pages;
  const page = pages[input.index];
  ensure(page?.id, 404, "NOT_FOUND");
  await validVersion(version);
  const _id = new mongoose.Types.ObjectId();
  const message = encrypt(input.text, purpose(String(_id)));
  await mongoose.connection.transaction(async (session) => {
    // Serialize comment acceptance against revocation of this exact link.
    const lock = await ShareLink.updateOne(
      {
        _id: link._id,
        versionId: version._id,
        siteId: version.siteId,
        ...active(),
      },
      { $inc: { commentCount: 1 } },
      { session },
    );
    ensure(lock.matchedCount, 404, "NOT_FOUND");
    ensure(
      await SitePage.exists({ _id: page.id, siteId: version.siteId }).session(
        session,
      ),
      404,
      "NOT_FOUND",
    );
    await ShareComment.create(
      [
        {
          _id,
          message,
          requestId: input.requestId,
          siteId: version.siteId,
          versionId: version._id,
          versionNumber: version.number,
          linkId: link._id,
          pageId: page.id,
          pageTitle: titles(pages)[input.index],
        },
      ],
      { session },
    );
  });
  return { received: true };
}
