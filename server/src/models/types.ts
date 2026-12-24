import type { Types } from "mongoose";
import type { EncryptedSecret } from "../services/credential-crypto";
type Base = {
  createdAt: Date;
  updatedAt: Date;
};
type TenantBase = Base & { organizationId: Types.ObjectId };
export type UserRow = Base & {
  authVersion: number;
  emailNormalized: string;
  name: string;
  passwordHash: string;
  emailVerifiedAt?: Date;
  twoFactorEnabled: boolean;
  failedAttempts: number;
  lockedUntil?: Date;
  locale: "zh" | "en";
};
export type OrganizationRow = Base & {
  name: string;
  slug: string;
  ownerUserId: Types.ObjectId;
  plan: "trial" | "starter" | "growth";
  status: string;
};
export type MembershipRow = TenantBase & {
  userId?: Types.ObjectId;
  invitedEmail?: string;
  role: "admin" | "editor" | "viewer";
  status: "invited" | "active" | "revoked";
  inviteTokenHash?: string;
  inviteExpiresAt?: Date;
};
export type SessionRow = TenantBase & {
  authVersion: number;
  userId: Types.ObjectId;
  accessHash: string;
  refreshHash: string;
  usedRefreshHashes: string[];
  csrfHash: string;
  accessExpiresAt: Date;
  expiresAt: Date;
  revokedAt?: Date;
  userAgent: string;
};
export type AuthTokenRow = TenantBase & {
  authVersion: number;
  userId: Types.ObjectId;
  kind: string;
  tokenHash: string;
  codeHash?: string;
  attempts: number;
  expiresAt: Date;
  usedAt?: Date;
};
export type AuditRow = TenantBase & {
  actorId?: Types.ObjectId;
  action: string;
  targetId?: string;
  requestId?: string;
  expiresAt: Date;
};
export type UsageRow = TenantBase & {
  period: string;
  metric: string;
  operationId: string;
  amount: number;
  state: string;
  actual?: number;
  /** S35: unknown AI outcome released by the platform for reconciliation. */
  absorbed?: boolean;
  unknownReason?: string;
  absorbedAt?: Date;
  absorbedBy?: "auto" | "retry";
};
export type BucketRow = TenantBase & {
  period: string;
  metric: string;
  consumed: number;
  reserved: number;
};
export type AssetSourceKind =
  | "upload"
  | "shopify"
  | "web_search"
  | "direct_url"
  | "video_frame"
  | "ai_generated"
  | "oem_purified";

export type AssetPurifyStatus = "none" | "raw" | "purified";

export type AssetRow = TenantBase & {
  generatedConcept?: boolean;
  /** S35: stable reuse key for generated illustrations/logos. */
  originKey?: string;
  key: string;
  fileName?: string;
  kind?: string;
  totalBytes?: number;
  width?: number;
  height?: number;
  variants?: Record<string, { key: string; bytes: number; mime: string }>;
  bytes: number;
  mime: string;
  sha256: string;
  md5?: string;
  dhash?: string;
  sourceKind?: AssetSourceKind;
  sourceDomain?: string;
  purifyStatus?: AssetPurifyStatus;
  purifyMode?: string;
  sourceAssetId?: Types.ObjectId;
  status: string;
};

export type AssetHarvestJobRow = TenantBase & {
  actorId: Types.ObjectId;
  status: "queued" | "running" | "complete" | "failed";
  sourceMode: "shopify" | "web_search" | "direct_url";
  keywords: string;
  domains: string[];
  directUrls: string[];
  productId?: Types.ObjectId | null;
  limit: number;
  minWidth: number;
  exclusions: string;
  progress: number;
  stage: "queued" | "probing" | "filtering" | "dedup" | "saving" | "complete" | "failed";
  stats: {
    scanned: number;
    blockedBlacklist: number;
    skippedQualityOrDup: number;
    saved: number;
    errors: number;
  };
  assetIds: Types.ObjectId[];
  logs: string[];
  errorCode?: string | null;
};
export type TaskRow = TenantBase & {
  kind: string;
  payload: {
    secret: EncryptedSecret;
    previewHash?: string;
    runId?: string;
    pipelineId?: string;
    siteId?: string;
  };
  operationId: string;
  status: string;
  attempts: number;
  nextAttemptAt: Date;
  leaseUntil?: Date;
  owner?: string;
  fencingToken: number;
  lastErrorCode?: string;
};
export type ProviderRow = TenantBase & {
  name: string;
  modelName: string;
  visionModelName?: string;
  supportsVision?: boolean;
  outputMode?: "json_object" | "json_schema";
  taskModels?: Record<string, string>;
  temperatureByTask?: Record<string, number>;
  mode?: "auto" | "images" | "chat";
  baseUrl: string;
  enabled: boolean;
  secret?: EncryptedSecret;
};
export type MigrationRow = Base & { key: string; completedAt: Date };
export type RateLimitRow = Base & {
  key: string;
  count: number;
  expiresAt: Date;
};
