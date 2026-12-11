import dns from "node:dns/promises";
import net from "node:net";
import { z } from "zod";
import { AuditLog, FactSheet, PublishingSettings } from "../models";
import { ensure } from "../errors";
import { ownSite } from "./sites.service";

const DOMAIN_RE =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const SELECTOR_RE = /^[a-z0-9](?:[a-z0-9._-]{0,61}[a-z0-9])?$/i;

export const deliverabilityInput = z
  .object({
    domain: z.string().trim().max(253).optional(),
    dkimSelector: z.string().trim().max(63).optional(),
  })
  .strict();

export type DnsLookupLike = {
  resolveMx: (host: string) => Promise<Array<{ exchange: string; priority: number }>>;
  resolveTxt: (host: string) => Promise<string[][]>;
};

export type DeliverabilityCheckItem = {
  kind: "mx" | "spf" | "dmarc" | "dkim";
  ok: boolean;
  status: "pass" | "warn" | "fail" | "skipped";
  detailCode: string;
  found: string[];
  recommendedRecord: { type: string; host: string; value: string } | null;
};

export type DeliverabilityReport = {
  domain: string;
  score: number;
  checkedAt: string;
  checks: DeliverabilityCheckItem[];
};

function extractDomain(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes("@")) {
    const part = cleaned.split("@").pop()?.trim() ?? "";
    return part || null;
  }
  try {
    const url = /^https?:\/\//i.test(cleaned)
      ? new URL(cleaned)
      : new URL("https://" + cleaned);
    return url.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return cleaned.replace(/^www\./, "");
  }
}

function assertPublicDomain(domain: string, allowTestTlds = false) {
  ensure(DOMAIN_RE.test(domain) && !net.isIP(domain), 400, "DOMAIN_INVALID");
  if (!allowTestTlds) {
    ensure(
      !/\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(
        domain,
      ),
      400,
      "DOMAIN_INVALID",
    );
  }
}

async function withTimeout<T>(p: Promise<T>, ms = 4000): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function checkEmailDeliverability(
  siteId: string,
  rawInput: unknown,
  actor: string,
  resolver: DnsLookupLike = dns,
): Promise<DeliverabilityReport> {
  const input = deliverabilityInput.parse(rawInput ?? {});
  const site = await ownSite(siteId);

  let domain = input.domain ? extractDomain(input.domain) : null;
  if (!domain && site.brandChannels?.email) {
    domain = extractDomain(String(site.brandChannels.email));
  }
  if (!domain) {
    const emailFact: any = await FactSheet.findOne({
      subjectType: "organization",
      status: "confirmed",
      type: "company.email",
    })
      .sort({ _id: -1 })
      .lean();
    if (emailFact?.value) domain = extractDomain(String(emailFact.value));
  }
  if (!domain) {
    const pub = await PublishingSettings.findOne({ siteId }).lean();
    const rawHost = (pub as any)?.domain || (pub as any)?.canonicalBaseUrl;
    if (rawHost) domain = extractDomain(String(rawHost));
  }
  ensure(domain, 400, "DOMAIN_REQUIRED");
  assertPublicDomain(domain, resolver !== dns);

  const selector = input.dkimSelector?.trim() || "";
  if (selector) ensure(SELECTOR_RE.test(selector), 400, "DKIM_SELECTOR_INVALID");

  const checkedAt = new Date().toISOString();
  const checks: DeliverabilityCheckItem[] = [];
  let score = 0;

  // 1. MX Records (25 pts)
  const mxRaw = await withTimeout(resolver.resolveMx(domain));
  const mxFound = (mxRaw ?? [])
    .sort((a, b) => a.priority - b.priority)
    .map((r) => `${r.priority} ${r.exchange.replace(/\.$/, "")}`)
    .slice(0, 6);
  if (mxFound.length > 0) {
    score += 25;
    checks.push({
      kind: "mx",
      ok: true,
      status: "pass",
      detailCode: "MX_FOUND",
      found: mxFound,
      recommendedRecord: null,
    });
  } else {
    checks.push({
      kind: "mx",
      ok: false,
      status: "fail",
      detailCode: "MX_MISSING",
      found: [],
      recommendedRecord: {
        type: "MX",
        host: "@",
        value: `10 mail.${domain}`,
      },
    });
  }

  // 2. SPF TXT Record (30 pts)
  const rootTxt = await withTimeout(resolver.resolveTxt(domain));
  const flatRootTxt = (rootTxt ?? []).map((chunks) => chunks.join(""));
  const spfRecords = flatRootTxt.filter((t) => /^v=spf1\b/i.test(t.trim()));
  if (spfRecords.length === 1) {
    const rec = spfRecords[0];
    const strictPolicy = /(?:-all|~all)\s*$/i.test(rec.trim());
    score += strictPolicy ? 30 : 20;
    checks.push({
      kind: "spf",
      ok: strictPolicy,
      status: strictPolicy ? "pass" : "warn",
      detailCode: strictPolicy ? "SPF_VALID" : "SPF_PERMISSIVE",
      found: spfRecords.map((s) => s.slice(0, 240)),
      recommendedRecord: strictPolicy
        ? null
        : {
            type: "TXT",
            host: "@",
            value: "v=spf1 mx ~all",
          },
    });
  } else if (spfRecords.length > 1) {
    score += 10;
    checks.push({
      kind: "spf",
      ok: false,
      status: "warn",
      detailCode: "SPF_MULTIPLE_RECORDS",
      found: spfRecords.map((s) => s.slice(0, 240)),
      recommendedRecord: {
        type: "TXT",
        host: "@",
        value: "v=spf1 mx ~all",
      },
    });
  } else {
    checks.push({
      kind: "spf",
      ok: false,
      status: "fail",
      detailCode: "SPF_MISSING",
      found: [],
      recommendedRecord: {
        type: "TXT",
        host: "@",
        value: "v=spf1 mx ~all",
      },
    });
  }

  // 3. DMARC TXT Record (30 pts)
  const dmarcTxt = await withTimeout(resolver.resolveTxt(`_dmarc.${domain}`));
  const dmarcRecords = (dmarcTxt ?? [])
    .map((chunks) => chunks.join(""))
    .filter((t) => /^v=DMARC1\b/i.test(t.trim()));
  if (dmarcRecords.length > 0) {
    const rec = dmarcRecords[0];
    const enforcing = /\bp=(quarantine|reject)\b/i.test(rec);
    score += enforcing ? 30 : 20;
    checks.push({
      kind: "dmarc",
      ok: true,
      status: enforcing ? "pass" : "warn",
      detailCode: enforcing ? "DMARC_ENFORCED" : "DMARC_MONITOR_ONLY",
      found: dmarcRecords.map((s) => s.slice(0, 240)),
      recommendedRecord: enforcing
        ? null
        : {
            type: "TXT",
            host: "_dmarc",
            value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}; adkim=s; aspf=s`,
          },
    });
  } else {
    checks.push({
      kind: "dmarc",
      ok: false,
      status: "fail",
      detailCode: "DMARC_MISSING",
      found: [],
      recommendedRecord: {
        type: "TXT",
        host: "_dmarc",
        value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}; adkim=s; aspf=s`,
      },
    });
  }

  // 4. DKIM TXT Record (15 pts)
  const selectorsToTry = selector
    ? [selector]
    : ["default", "google", "selector1", "k1"];
  let foundDkim: string[] = [];
  let matchedSelector = "";
  for (const sel of selectorsToTry) {
    const txt = await withTimeout(
      resolver.resolveTxt(`${sel}._domainkey.${domain}`),
      2500,
    );
    const hits = (txt ?? [])
      .map((chunks) => chunks.join(""))
      .filter((t) => /v=DKIM1|p=[A-Za-z0-9+/=]{16,}/i.test(t));
    if (hits.length > 0) {
      foundDkim = hits.map((h) => `${sel}: ${h.slice(0, 140)}`);
      matchedSelector = sel;
      break;
    }
  }
  if (foundDkim.length > 0) {
    score += 15;
    checks.push({
      kind: "dkim",
      ok: true,
      status: "pass",
      detailCode: `DKIM_FOUND:${matchedSelector}`,
      found: foundDkim,
      recommendedRecord: null,
    });
  } else {
    checks.push({
      kind: "dkim",
      ok: false,
      status: selector ? "fail" : "warn",
      detailCode: selector ? "DKIM_SELECTOR_NOT_FOUND" : "DKIM_NOT_DETECTED",
      found: [],
      recommendedRecord: {
        type: "TXT",
        host: `${selector || "default"}._domainkey`,
        value: "v=DKIM1; k=rsa; p=<PASTE_PUBLIC_KEY_FROM_MAIL_PROVIDER>",
      },
    });
  }

  await AuditLog.create({
    action: "site.deliverability.checked",
    actorId: actor,
    targetId: siteId,
  });

  return {
    domain,
    score: Math.min(100, score),
    checkedAt,
    checks,
  };
}
