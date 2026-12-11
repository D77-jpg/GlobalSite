import { randomBytes, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import {
  InquirySettings,
  InquiryGatewayRoute,
  Membership,
  FactSheet,
  AuditLog,
  SiteVersion,
} from "../models";
import { tenantContext } from "../models/tenant-context";
import { ownSite } from "./sites.service";
import { encrypt, decrypt, otpHash } from "./credential-crypto";
import { sha } from "./catalog.service";
import { config } from "../config";
import { ensure, AppError } from "../errors";
import { publicUrl } from "./website/public-web";
export const POLICY_VERSION = "j1-s7-v1";
const id = z.string().regex(/^[a-f0-9]{24}$/);
export const WEBHOOK_CHANNELS = [
  "feishu",
  "dingtalk",
  "wecom",
  "slack",
  "generic",
] as const;
export type AlertWebhookChannel = (typeof WEBHOOK_CHANNELS)[number];

export const inquirySettingsInput = z
  .object({
    revision: z.number().int().min(0),
    enabled: z.boolean(),
    privacyReviewed: z.boolean(),
    aiSpamEnabled: z.boolean(),
    notificationUserIds: z.array(id).max(20),
    turnstileSiteKey: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{10,100}$/)
      .nullable(),
    turnstileSecret: z.string().min(20).max(1024).nullable().optional(),
    autoReplyEnabled: z.boolean().optional(),
    autoReplySubject: z.string().trim().max(140).nullable().optional(),
    autoReplyBody: z.string().trim().max(2000).nullable().optional(),
    alertWebhookEnabled: z.boolean().optional(),
    alertWebhookChannel: z.enum(WEBHOOK_CHANNELS).optional(),
    alertWebhookUrl: z.string().trim().max(1024).nullable().optional(),
  })
  .strict();
export async function gatewayRoute(
  siteId: string,
  session?: mongoose.ClientSession,
) {
  let row = await InquiryGatewayRoute.findOne({ siteId }).session(
    session ?? null,
  );
  if (!row) {
    [row] = await InquiryGatewayRoute.create(
      [{ siteId, publicId: randomBytes(16).toString("hex"), enabled: true }],
      session ? { session } : {},
    );
  }
  return row;
}
export async function settingsRow(
  siteId: string,
  session?: mongoose.ClientSession,
) {
  return InquirySettings.findOne({ siteId })
    .select("+secret +alertWebhookSecret")
    .session(session ?? null);
}
function dto(row: any, route: any) {
  return {
    revision: row?.revision ?? 0,
    publicId: route?.publicId ?? "",
    enabled: row?.enabled ?? false,
    privacyReviewed: row?.privacyReviewed ?? false,
    aiSpamEnabled: row?.aiSpamEnabled ?? false,
    notificationUserIds: (row?.notificationUserIds ?? []).map(String),
    turnstileSiteKey: row?.turnstileSiteKey ?? null,
    turnstileConfigured: !!row?.secret,
    gatewayUrl: new URL("/api/inquiry-gateway/v1", config.origin).href,
    autoReplyEnabled: row?.autoReplyEnabled ?? false,
    autoReplySubject: row?.autoReplySubject ?? null,
    autoReplyBody: row?.autoReplyBody ?? null,
    alertWebhookEnabled: row?.alertWebhookEnabled ?? false,
    alertWebhookChannel: (row?.alertWebhookChannel ?? "generic") as AlertWebhookChannel,
    alertWebhookHost: row?.alertWebhookHost ?? null,
    alertWebhookConfigured: !!row?.alertWebhookSecret,
  };
}

export function alertWebhookPurpose(siteId: string) {
  return (
    "inquiry-alert-webhook:" + tenantContext()!.organizationId + ":" + siteId
  );
}

export function formatInquiryWebhookPayload(
  channel: AlertWebhookChannel,
  info: {
    siteName: string;
    title: string;
    summary: string;
    workspaceUrl: string;
    inquiryId?: string;
    test?: boolean;
  },
) {
  const text = `${info.title}\n${info.summary}\n${info.workspaceUrl}`;
  if (channel === "feishu") {
    return {
      msg_type: "text",
      content: { text },
    };
  }
  if (channel === "wecom" || channel === "dingtalk") {
    return {
      msgtype: "text",
      text: { content: text },
    };
  }
  if (channel === "slack") {
    return { text };
  }
  return {
    event: info.test ? "inquiry.webhook.test" : "inquiry.received",
    siteName: info.siteName,
    title: info.title,
    summary: info.summary,
    workspaceUrl: info.workspaceUrl,
    ...(info.inquiryId ? { inquiryId: info.inquiryId } : {}),
    sentAt: new Date().toISOString(),
  };
}
export async function inquirySettings(siteId: string) {
  await ownSite(siteId);
  return dto(
    await settingsRow(siteId),
    await InquiryGatewayRoute.findOne({ siteId }),
  );
}
export async function saveInquirySettings(
  siteId: string,
  input: unknown,
  actor: string,
) {
  const data = inquirySettingsInput.parse(input);
  ensure(
    new Set(data.notificationUserIds).size === data.notificationUserIds.length,
  );
  ensure(!data.enabled || data.privacyReviewed, 400, "PRIVACY_REVIEW_REQUIRED");
  await mongoose.connection.transaction(async (session) => {
    const site = await ownSite(siteId, session);
    ensure(!site.demoOnly, 409, "DEMO_ONLY");
    const old = await settingsRow(siteId, session);
    ensure((old?.revision ?? 0) === data.revision, 409, "REVISION_CONFLICT");
    ensure(
      (await Membership.countDocuments({
        userId: { $in: data.notificationUserIds },
        status: "active",
      }).session(session)) === data.notificationUserIds.length,
      404,
      "NOT_FOUND",
    );
    await gatewayRoute(siteId, session);
    const {
        turnstileSecret,
        revision,
        autoReplyEnabled,
        autoReplySubject,
        autoReplyBody,
        alertWebhookEnabled,
        alertWebhookChannel,
        alertWebhookUrl,
        ...values
      } = data,
      secret =
        typeof turnstileSecret === "string"
          ? encrypt(
              turnstileSecret,
              "inquiry-turnstile:" +
                tenantContext()!.organizationId +
                ":" +
                siteId,
            )
          : turnstileSecret === null
            ? null
            : old?.secret;
    let nextAlertSecret = old?.alertWebhookSecret ?? null;
    let nextAlertHost = old?.alertWebhookHost ?? null;
    if (alertWebhookUrl === null || alertWebhookUrl === "") {
      nextAlertSecret = null;
      nextAlertHost = null;
    } else if (typeof alertWebhookUrl === "string") {
      const parsedUrl = await publicUrl(alertWebhookUrl);
      ensure(parsedUrl.protocol === "https:", 400, "WEBHOOK_URL_HTTPS_REQUIRED");
      nextAlertSecret = encrypt(parsedUrl.href, alertWebhookPurpose(siteId));
      nextAlertHost = parsedUrl.hostname;
    }
    const nextAlertEnabled =
      alertWebhookEnabled !== undefined
        ? alertWebhookEnabled
        : (old?.alertWebhookEnabled ?? false);
    ensure(
      !nextAlertEnabled || !!nextAlertSecret,
      400,
      "WEBHOOK_URL_REQUIRED",
    );
    ensure(
      !!secret === !!values.turnstileSiteKey,
      400,
      "TURNSTILE_CONFIG_INVALID",
    );
    await InquirySettings.updateOne(
      { siteId },
      {
        $set: {
          ...values,
          autoReplyEnabled:
            autoReplyEnabled !== undefined
              ? autoReplyEnabled
              : (old?.autoReplyEnabled ?? false),
          autoReplySubject:
            autoReplySubject !== undefined
              ? autoReplySubject || null
              : (old?.autoReplySubject ?? null),
          autoReplyBody:
            autoReplyBody !== undefined
              ? autoReplyBody || null
              : (old?.autoReplyBody ?? null),
          alertWebhookEnabled: nextAlertEnabled,
          alertWebhookChannel:
            alertWebhookChannel ?? old?.alertWebhookChannel ?? "generic",
          alertWebhookHost: nextAlertHost,
          alertWebhookSecret: nextAlertSecret,
          revision: revision + 1,
          secret,
        },
      },
      { upsert: true, session },
    );
    await AuditLog.create(
      [
        {
          action: "inquiry.settings.updated",
          actorId: actor,
          targetId: siteId,
        },
      ],
      { session },
    );
  });
  return inquirySettings(siteId);
}

export async function testInquiryWebhook(
  siteId: string,
  actor: string,
  fetcher: typeof fetch = fetch,
) {
  const site = await ownSite(siteId);
  const row = await settingsRow(siteId);
  ensure(row?.alertWebhookSecret, 409, "WEBHOOK_NOT_CONFIGURED");
  const rawUrl = decrypt(row.alertWebhookSecret, alertWebhookPurpose(siteId));
  const verified =
    fetcher === fetch
      ? await publicUrl(rawUrl)
      : new URL(rawUrl);
  ensure(verified.protocol === "https:", 400, "WEBHOOK_URL_HTTPS_REQUIRED");
  const channel = (row.alertWebhookChannel ?? "generic") as AlertWebhookChannel;
  const payload = formatInquiryWebhookPayload(channel, {
    siteName: site.name,
    title: `[GlobalSite] ${site.name} — Test Inquiry Alert`,
    summary:
      "Your multi-channel inquiry alert webhook is connected and ready for real-time B2B leads.",
    workspaceUrl: new URL(`/sites/${siteId}/inquiries`, config.origin).href,
    test: true,
  });
  let res: Response;
  try {
    res = await fetcher(verified.href, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "GlobalSite-InquiryAlert/1.0",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new AppError(502, "WEBHOOK_DELIVERY_FAILED");
  }
  await res.body?.cancel().catch(() => undefined);
  ensure(res.ok, 502, "WEBHOOK_DELIVERY_FAILED");
  const testedAt = new Date().toISOString();
  await AuditLog.create({
    action: "inquiry.webhook.tested",
    actorId: actor,
    targetId: siteId,
  });
  return {
    delivered: true,
    statusCode: res.status,
    channel,
    testedAt,
  };
}
export async function inquiryBuildConfig(
  site: any,
  session: mongoose.ClientSession,
) {
  const route = await gatewayRoute(String(site._id), session),
    settings = await settingsRow(String(site._id), session);
  const rows = settings?.privacyReviewed
    ? await FactSheet.find({
        subjectType: "organization",
        status: "confirmed",
        type: {
          $in: [
            "company.name",
            "company.address",
            "company.email",
            "company.privacyEmail",
          ],
        },
      })
        .sort({ _id: -1 })
        .limit(100)
        .session(session)
    : [];
  const selected = new Map<string, any>();
  for (const f of rows) if (!selected.has(f.type)) selected.set(f.type, f);
  const facts = [...selected.values()].map((f) => ({
    id: String(f._id),
    revision: f.revision,
    type: f.type,
    value: f.value,
    subjectType: f.subjectType,
    subjectId: null,
  }));
  for (const f of facts)
    await FactSheet.updateOne(
      { _id: f.id, status: "confirmed", revision: f.revision },
      { $inc: { referenceVersion: 1 } },
      { session },
    );
  let privacyPath = "/privacy-policy";
  if (site.plan?.nodes?.some((p: any) => p.path === privacyPath))
    privacyPath = "/legal/privacy-policy";
  while (site.plan?.nodes?.some((p: any) => p.path === privacyPath))
    privacyPath += "-policy";
  const enabled = !!settings?.enabled && !!settings?.privacyReviewed;
  return {
    inquiry: {
      crmDisclosureVersion: "s7-v1",
      publicId: route.publicId,
      gatewayUrl: new URL("/api/inquiry-gateway/v1", config.origin).href,
      enabled,
      privacyPath,
      privacyVersion:
        POLICY_VERSION + "-" + sha(JSON.stringify(facts)).slice(0, 12),
      policyFacts: facts,
      aiSpamEnabled: !!settings?.aiSpamEnabled,
    },
    facts,
  };
}
function sign(body: string) {
  return otpHash(body, "inquiry-preview:" + tenantContext()!.organizationId);
}
export function previewGrant(version: any) {
  const body = Buffer.from(
    JSON.stringify({
      versionId: String(version._id),
      siteId: String(version.siteId),
      origin: new URL(config.origin).origin,
      expiresAt: Date.now() + 2 * 3600000,
    }),
  ).toString("base64url");
  return body + "." + sign(body);
}
export async function verifyPreviewGrant(
  token: string,
  siteId: string,
  origin: string,
) {
  const [body, sig, extra] = token.split(".");
  ensure(
    !extra && body && body.length < 2048 && sig?.length === 64,
    403,
    "ORIGIN_DENIED",
  );
  const expected = sign(body);
  ensure(
    timingSafeEqual(Buffer.from(sig), Buffer.from(expected)),
    403,
    "ORIGIN_DENIED",
  );
  let data: any;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    ensure(false, 403, "ORIGIN_DENIED");
  }
  ensure(
    data.siteId === siteId &&
      data.origin === origin &&
      Number.isFinite(data.expiresAt) &&
      data.expiresAt > Date.now() &&
      data.expiresAt <= Date.now() + 2 * 3600000,
    403,
    "ORIGIN_DENIED",
  );
  const version = await SiteVersion.findOne({
    _id: data.versionId,
    siteId,
    status: "ready",
  });
  ensure(version, 403, "ORIGIN_DENIED");
  return version;
}
export const turnstileClient = {
  verify: async (
    secret: string,
    token: string,
    hostname: string,
    publicId: string,
    submissionId: string,
  ) => {
    ensure(token, 400, "TURNSTILE_REQUIRED");
    let response: Response;
    try {
      response = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            secret,
            response: token,
            idempotency_key: submissionId,
          }),
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        },
      );
    } catch {
      ensure(false, 503, "TURNSTILE_UNAVAILABLE");
    }
    ensure(response!.ok, 503, "TURNSTILE_UNAVAILABLE");
    const raw = await response!.text();
    ensure(raw.length <= 32768, 503, "TURNSTILE_UNAVAILABLE");
    let result: any;
    try {
      result = JSON.parse(raw);
    } catch {
      ensure(false, 503, "TURNSTILE_UNAVAILABLE");
    }
    ensure(
      result.success === true &&
        result.hostname === hostname &&
        result.action === "inquiry" &&
        result.cdata === publicId,
      400,
      "TURNSTILE_INVALID",
    );
  },
};
export function turnstileSecret(row: any, siteId: string) {
  return row?.secret
    ? decrypt(
        row.secret,
        "inquiry-turnstile:" + tenantContext()!.organizationId + ":" + siteId,
      )
    : null;
}

export async function validateInquiryGateway(version: any) {
  if (!version.snapshot?.inquiry?.enabled) return;
  try {
    const u = await publicUrl(version.snapshot.inquiry.gatewayUrl);
    ensure(
      u.origin === new URL(config.origin).origin,
      409,
      "INQUIRY_GATEWAY_UNSAFE",
    );
  } catch {
    throw new AppError(409, "INQUIRY_GATEWAY_UNSAFE");
  }
}
