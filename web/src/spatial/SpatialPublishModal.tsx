import { SharePreview } from "./SharePreview";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Rocket,
  RotateCcw,
  Zap,
} from "lucide-react";
import { api, ApiError } from "../api";
import type { Locale } from "../i18n";
import { publishCheckSummary, publishingMessages } from "../publishing-i18n";
import { siteMessages } from "../sites-i18n";
import { useSpatialShell } from "./SpatialShellContext";

type Role = "admin" | "editor" | "viewer";
type Row = Record<string, any>;

function parseRedirects(text: string): Array<{ from: string; to: string; status: number }> {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [from = "", to = "", code = "301"] = line.split(/\s+/);
      const status = code === "302" ? 302 : 301;
      return { from, to, status };
    })
    .filter((r) => r.from && r.to);
}

function formatRedirects(items?: Array<{ from: string; to: string; status?: number }>): string {
  return (items ?? []).map((r) => `${r.from} ${r.to} ${r.status ?? 301}`).join("\n");
}

export function SpatialPublishModal({
  siteId,
  locale,
  role,
}: {
  siteId: string;
  locale: Locale;
  role: Role;
}) {
  const zh = locale === "zh";
  const admin = role === "admin";
  const canEdit = role !== "viewer";
  const { closeModal, openDrawer } = useSpatialShell();

  const [tab, setTab] = useState<"preflight" | "quality" | "versions" | "deployments">("preflight");
  const [site, setSite] = useState<Row | null>(null);
  const [pageData, setPageData] = useState<Row[] | null>(null);
  const pages = pageData ?? [];
  const [report, setReport] = useState<Row | null>(null);
  const [buyerReadiness, setBuyerReadiness] = useState<Row | null>(null);
  const [reviewRun, setReviewRun] = useState<Row | null>(null);
  const [cfg, setCfg] = useState<Row | null>(null);
  const [versions, setVersions] = useState<Row[]>([]);
  const [deployments, setDeployments] = useState<Row[]>([]);
  const [imageAssets, setImageAssets] = useState<Row[]>([]);
  const [domainResult, setDomainResult] = useState<Row | null>(null);
  const [dnsProvider, setDnsProvider] = useState<
    "cloudflare" | "aliyun" | "godaddy" | "namecheap"
  >("cloudflare");
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Publishing Settings form state
  const [baseUrl, setBaseUrl] = useState("");
  const [cfEnabled, setCfEnabled] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [projectName, setProjectName] = useState("");
  const [productionBranch, setProductionBranch] = useState("main");
  const [domain, setDomain] = useState("");
  const [cfToken, setCfToken] = useState("");
  const [clearCfToken, setClearCfToken] = useState(false);
  const [ga4, setGa4] = useState("");
  const [gtm, setGtm] = useState("");
  const [metaPixel, setMetaPixel] = useState("");
  const [ogImageAssetId, setOgImageAssetId] = useState("");
  const [redirectsText, setRedirectsText] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");

  const loadAll = useCallback(() => {
    if (!siteId) return;
    let alive = true;
    void Promise.all([
      api<Row>(`/sites/${siteId}`).catch(() => null),
      api<{ items?: Row[] }>(`/sites/${siteId}/pages`).catch(() => null),
      api<Row>(`/sites/${siteId}/preflight`).catch(() => null),
      api<Row>(`/sites/${siteId}/publishing-settings`).catch(() => null),
      api<Row[]>(`/sites/${siteId}/versions`).catch(() => []),
      api<Row[]>(`/sites/${siteId}/deployments`).catch(() => []),
      api<{ items?: Row[] }>("/assets?kind=image&limit=100").catch(() => ({ items: [] })),
      api<Row>(`/sites/${siteId}/buyer-readiness`).catch(() => null),
      api<{ items?: Row[] }>(`/sites/${siteId}/agent-runs?limit=15`).catch(() => ({ items: [] })),
    ])
      .then(([s, p, pre, c, v, d, a, br, runsRes]) => {
        if (!alive) return;
        setSite(s);
        setPageData(p?.items ?? null);
        setReport(pre);
        setBuyerReadiness(br);
        const latestReview =
          (runsRes?.items ?? []).find(
            (r) => r.step === "review" && r.status === "succeeded",
          ) ?? null;
        setReviewRun(latestReview);
        setCfg(c);
        setVersions(Array.isArray(v) ? v : []);
        setDeployments(Array.isArray(d) ? d : []);
        setImageAssets(a?.items ?? []);
        if (c) {
          setBaseUrl(c.canonicalBaseUrl ?? "");
          setCfEnabled(Boolean(c.configured || c.accountId || c.projectName || c.domain));
          setAccountId(c.accountId ?? "");
          setProjectName(c.projectName ?? "");
          setProductionBranch(c.productionBranch ?? "main");
          setDomain(c.domain ?? "");
          setGa4(c.seoAnalytics?.ga4MeasurementId ?? "");
          setGtm(c.seoAnalytics?.gtmContainerId ?? "");
          setMetaPixel(c.seoAnalytics?.metaPixelId ?? "");
          setOgImageAssetId(c.seoAnalytics?.ogImageAssetId ?? "");
          setRedirectsText(formatRedirects(c.seoAnalytics?.redirects));
          setWebhookUrl(c.deployWebhookUrl ?? "");
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteId]);

  useEffect(() => {
    setLoading(true);
    return loadAll();
  }, [loadAll]);

  const pubMap = publishingMessages as Record<string, readonly [string, string]>;
  const siteMap = siteMessages as Record<string, readonly [string, string]>;

  function errText(e: unknown): string {
    const code = e instanceof ApiError ? e.code : "";
    return (
      pubMap[code]?.[zh ? 0 : 1] ??
      siteMap[code]?.[zh ? 0 : 1] ??
      (zh ? "操作未能完成，请重试。" : "Action failed. Please retry.")
    );
  }

  async function runAction(fn: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      if (okMsg) setNotice({ kind: "ok", text: okMsg });
      loadAll();
    } catch (e) {
      setNotice({ kind: "err", text: errText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!admin || !cfg) return;
    await runAction(async () => {
      await api(`/sites/${siteId}/publishing-settings`, "PUT", {
        revision: cfg.revision ?? 0,
        canonicalBaseUrl: baseUrl.trim() || null,
        accountId: cfEnabled ? accountId.trim() || null : cfg.accountId || null,
        projectName: cfEnabled ? projectName.trim() || null : cfg.projectName || null,
        productionBranch: productionBranch.trim() || "main",
        domain: cfEnabled ? domain.trim() || null : cfg.domain || null,
        deployWebhookUrl: webhookUrl.trim() || null,
        ...(clearCfToken ? { token: null } : cfToken ? { token: cfToken } : {}),
        ...(webhookSecret ? { webhookSecret } : {}),
        seoAnalytics: {
          ga4MeasurementId: ga4.trim() || null,
          gtmContainerId: gtm.trim() || null,
          metaPixelId: metaPixel.trim() || null,
          googleSiteVerification: cfg.seoAnalytics?.googleSiteVerification ?? null,
          bingSiteVerification: cfg.seoAnalytics?.bingSiteVerification ?? null,
          ogImageAssetId: ogImageAssetId.trim() || null,
          redirects: parseRedirects(redirectsText),
        },
      });
      setCfToken("");
      setWebhookSecret("");
      setClearCfToken(false);
    }, zh ? "发布设置已保存" : "Publishing settings saved");
  }

  function copyRecord(val: string) {
    if (!val) return;
    void navigator.clipboard?.writeText(val).then(() => {
      setCopiedText(val);
      window.setTimeout(() => setCopiedText((c) => (c === val ? null : c)), 1800);
    });
  }

  const effectiveGuideDomain = useMemo(() => {
    const raw = domain.trim() || baseUrl.trim();
    if (!raw) return "";
    try {
      const u = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL("https://" + raw);
      return u.hostname;
    } catch {
      return raw.replace(/^https?:\/\//i, "").split("/")[0] ?? "";
    }
  }, [domain, baseUrl]);

  const dnsGuideRows = useMemo(() => {
    if (Array.isArray(domainResult?.dnsGuide) && domainResult.dnsGuide.length > 0) {
      return domainResult.dnsGuide as Array<{
        type: string;
        host: string;
        value: string;
        note: string;
      }>;
    }
    if (!effectiveGuideDomain) return [];
    const parts = effectiveGuideDomain.split(".");
    const isApex = parts.length <= 2;
    const hostLabel = isApex ? "@" : parts.slice(0, -2).join(".");
    const target = projectName.trim()
      ? `${projectName.trim()}.pages.dev`
      : "<your-project>.pages.dev";
    return [
      {
        type: "CNAME",
        host: hostLabel,
        value: target,
        note: zh
          ? "添加后等待 1–5 分钟生效，HTTPS 证书将自动签发"
          : "Propagates in 1–5 min; SSL certificate issues automatically",
      },
    ];
  }, [domainResult, effectiveGuideDomain, projectName, zh]);

  const providerHint = useMemo(() => {
    const map = {
      cloudflare: zh
        ? "在 Cloudflare DNS → Records 中添加 CNAME，代理状态建议开启橙云以启用全球 CDN 与免费 SSL。"
        : "In Cloudflare DNS → Records, add CNAME with Proxied (orange cloud) for global CDN & SSL.",
      aliyun: zh
        ? "在阿里云云解析 DNS → 添加记录：记录类型选 CNAME，主机记录填下方 Host，记录值粘贴右侧目标。"
        : "In Aliyun DNS Console → Add Record: choose CNAME, fill Host, and paste Target.",
      godaddy: zh
        ? "在 GoDaddy DNS Management 中删掉冲突的旧 A/CNAME 记录，新增 CNAME 并设 TTL 为 600 秒。"
        : "In GoDaddy DNS Management, remove conflicting A/CNAME records and add CNAME (TTL 600s).",
      namecheap: zh
        ? "在 Namecheap Advanced DNS 中新增 CNAME Record，若绑定根域名请使用 ALIAS Record。"
        : "In Namecheap Advanced DNS, add CNAME Record (use ALIAS Record for apex domains).",
    };
    return map[dnsProvider];
  }, [dnsProvider, zh]);

  const issues: Row[] = report?.issues ?? [];
  const approvedCount = pages.filter((p) => p.status === "approved").length;
  const unapprovedCount = Math.max(0, pages.length - approvedCount);
  const fixableCount = issues.filter((i) => i.fixable).length;
  const factIssues = issues.filter((i) =>
    /FACT|NUMBER|CERT|CLAIM|EVIDENCE|DEMO/i.test(String(i.code ?? "")),
  );
  const urlMissing = !cfg?.canonicalBaseUrl;
  const productsCount = site?.productIds?.length ?? 0;

  const checklist = useMemo(() => {
    const otherIssues = issues.filter(
      (i) =>
        !/BASE_URL|CANONICAL|APPROV|FACT|NUMBER|CERT|CLAIM|EVIDENCE|DEMO/i.test(
          String(i.code ?? ""),
        ),
    );
    return [
      {
        num: "1",
        title: zh ? "正式网址" : "Canonical HTTPS URL",
        ok: cfg ? !urlMissing : null,
        badge: urlMissing
          ? zh
            ? "待配置"
            : "Pending"
          : zh
            ? "已配置"
            : "Configured",
        desc: urlMissing
          ? zh
            ? "生成预览前，请在发布设置中填写 HTTPS 网址"
            : "Enter your HTTPS URL in publishing settings to build previews"
          : String(cfg?.canonicalBaseUrl ?? ""),
      },
      {
        num: "2",
        title: zh ? "页面审批" : "Page Approvals",
        ok: pageData ? pages.length > 0 && unapprovedCount === 0 : null,
        badge:
          pages.length === 0
            ? zh
              ? "未生成"
              : "No pages"
            : unapprovedCount === 0
              ? zh
                ? `${approvedCount}/${pages.length} 已批准`
                : `${approvedCount}/${pages.length} approved`
              : zh
                ? `${unapprovedCount} 页待审核`
                : `${unapprovedCount} pending`,
        desc:
          pages.length > 0
            ? zh
              ? `共 ${pages.length} 页，已批准 ${approvedCount} 页`
              : `${approvedCount} of ${pages.length} pages approved`
            : zh
              ? "请先在建站向导生成网站页面"
              : "Generate site pages first",
        actionLink: {
          label: zh ? "前往审批" : "Review",
          to: `/sites/${siteId}/cockpit`,
        },
      },
      {
        num: "3",
        title: zh ? "事实与演示数据" : "Facts & Demo Data",
        ok: site && report ? !site.demoOnly && !site.demoMode && factIssues.length === 0 : null,
        badge: site?.demoOnly
          ? zh
            ? "演示只读"
            : "Demo only"
          : site?.demoMode
            ? zh
              ? "演示数据"
              : "Demo data"
            : factIssues.length > 0
              ? zh
                ? `${factIssues.length} 处待核对`
                : `${factIssues.length} pending`
              : zh
                ? "已通过"
                : "Verified",
        desc: site?.demoOnly
          ? zh
            ? "演示站仅供私下预览，无法公开发布"
            : "Private demo site — preview only, cannot publish"
          : site?.demoMode || factIssues.length > 0
            ? zh
              ? "存在未确认事实或演示数据引用，请前往事实库核对"
              : "Confirm unverified fact references before launch"
            : zh
              ? "所有数字、认证与事实引用均已确认"
              : "All numbers and certifications verified",
        openFacts: true,
      },
      {
        num: "4",
        title: zh ? "产品目录" : "Product Catalog",
        ok: site ? productsCount > 0 : null,
        badge:
          productsCount > 0
            ? zh
              ? `${productsCount} 款已选用`
              : `${productsCount} linked`
            : zh
              ? "待关联"
              : "None",
        desc:
          productsCount > 0
            ? zh
              ? `目录与详情页已关联 ${productsCount} 款产品`
              : `${productsCount} products linked to catalog and detail pages`
            : zh
              ? "可在站点设置中勾选要展示的产品"
              : "Select products in Site Settings",
      },
      {
        num: "5",
        title: zh ? "内容与构建预检" : "Preflight & Structure",
        ok: report ? Boolean(report.ready) || otherIssues.length === 0 : null,
        badge:
          report?.ready || otherIssues.length === 0
            ? zh
              ? "已通过"
              : "Passed"
            : zh
              ? `${otherIssues.length} 项待完善`
              : `${otherIssues.length} items`,
        desc:
          otherIssues.length === 0
            ? zh
              ? "页面布局、元数据与构建条件已就绪"
              : "Responsive layout, metadata, and build rules passed"
            : Array.from(
                new Set(
                  otherIssues.map(
                    (i) =>
                      pubMap[String(i.code)]?.[zh ? 0 : 1] ??
                      siteMap[String(i.code)]?.[zh ? 0 : 1] ??
                      String(i.code),
                  ),
                ),
              )
                .slice(0, 2)
                .join(" · "),
      },
    ];
  }, [
    zh,
    urlMissing,
    cfg,
    pageData,
    pages.length,
    unapprovedCount,
    approvedCount,
    siteId,
    site,
    factIssues.length,
    productsCount,
    report,
    issues,
  ]);

  if (loading) {
    return (
      <div className="sn-empty-state" role="status">
        <Loader2 size={20} className="sp-spin" />
        <p>{zh ? "正在执行上线前体检…" : "Running pre-launch checks…"}</p>
      </div>
    );
  }

  const checkActions = (
    <div className="sn-page-head-actions sn-preflight-actions">
      <button
        type="button"
        className="sn-btn is-sm sn-recheck"
        disabled={busy}
        onClick={() =>
          void runAction(async () => {
            setReport(await api<Row>(`/sites/${siteId}/preflight`));
          })
        }
      >
        <RefreshCw size={14} aria-hidden="true" />
        <span>{zh ? "重新检查" : "Recheck"}</span>
      </button>
      {canEdit && fixableCount > 0 && (
        <button
          type="button"
          className="sn-btn is-sm is-amber"
          disabled={busy}
          onClick={() =>
            void runAction(async () => {
              setReport(await api<Row>(`/sites/${siteId}/preflight/repair`, "POST", {}));
            }, zh ? "已自动修复可处理项" : "Auto-fix completed")
          }
        >
          <Zap size={12} aria-hidden="true" />
          <span>{zh ? "自动修复" : "Auto-fix"}</span>
        </button>
      )}
    </div>
  );

  return (
    <>
      <div className="sn-publish-tabs">
        <div className="sn-underline-tabs" role="tablist">
          {(
            [
              ["preflight", zh ? "上线前体检" : "Pre-Launch"],
              [
                "quality",
                zh
                  ? `质量建议${reviewRun?.steps?.length ? ` (${reviewRun.steps.length})` : ""}`
                  : `Quality${reviewRun?.steps?.length ? ` (${reviewRun.steps.length})` : ""}`,
              ],
              ["versions", (zh ? "已生成版本" : "Builds") + (versions.length ? ` (${versions.length})` : "")],
              ["deployments", (zh ? "发布记录" : "Deploys") + (deployments.length ? ` (${deployments.length})` : "")],
            ] as const
          ).map(([idKey, label]) => (
            <button
              key={idKey}
              type="button"
              role="tab"
              aria-selected={tab === idKey}
              className={"sn-underline-tab" + (tab === idKey ? " is-active" : "")}
              onClick={(event) => {
                setTab(idKey);
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== "preflight" && checkActions}
      </div>

      <div className="sn-publish-body">
        {notice && (
          <div
            className={"sn-notice " + (notice.kind === "ok" ? "is-ok" : "is-err")}
            role="status"
          >
            {notice.text}
          </div>
        )}

        {tab === "preflight" && (
          <div className="sn-publish-grid">
            {/* Preflight results */}
            <div className="sn-settings-group sn-preflight">
              <div className="sn-check-heading">
                <h3 className="sn-settings-group-title">
                  {zh ? "检查清单" : "Checklist"}
                  <span className="sn-check-count">{publishCheckSummary(checklist, zh)}</span>
                </h3>
                {checkActions}
              </div>
              <ol className="sn-checklist">
                {checklist.map((item) => (
                  <li key={item.num} className="sn-check-card">
                    <span
                      className={"sn-check-icon " + (item.ok ? "is-ok" : "is-warn")}
                      aria-hidden="true"
                    >
                      {item.ok ? <Check size={14} /> : <AlertTriangle size={14} />}
                    </span>
                    <div className="sn-check-copy">
                      <div className="sn-check-head">
                        <strong>{item.title}</strong>
                        <span
                          className={"sn-badge " + (item.ok ? "is-teal" : "is-amber")}
                        >
                          {item.ok === null ? (zh ? "待检查" : "Unknown") : item.badge}
                        </span>
                      </div>
                      <p>
                        {item.ok === null
                          ? zh
                            ? "未能加载数据，请重新检查"
                            : "Data unavailable. Run the check again."
                          : item.desc}
                      </p>
                    </div>
                    {item.actionLink && item.ok === false && (
                      <Link
                        to={item.actionLink.to}
                        className="sn-check-link"
                        onClick={closeModal}
                      >
                        <span>{item.actionLink.label}</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    )}
                    {item.openFacts && item.ok === false && !site?.demoOnly && (
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        onClick={() => {
                          closeModal();
                          openDrawer("facts");
                        }}
                      >
                        {zh ? "核对资料" : "Facts"}
                      </button>
                    )}
                  </li>
                ))}
              </ol>

              {buyerReadiness && Array.isArray(buyerReadiness.gaps) && buyerReadiness.gaps.length > 0 && (
                <div className="sn-gap-card">
                  <div className="sn-gap-head">
                    <div>
                      <strong>
                        {zh
                          ? `采购资料完整度 ${buyerReadiness.coverage ?? 0}%`
                          : `Buyer Readiness ${buyerReadiness.coverage ?? 0}%`}
                      </strong>
                      <small>
                        {zh
                          ? `还有 ${buyerReadiness.gaps.length} 项建议补充的公开采购信息`
                          : `${buyerReadiness.gaps.length} recommended buyer details missing`}
                      </small>
                    </div>
                    <div className="sn-gap-actions">
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        onClick={() => {
                          closeModal();
                          openDrawer("facts");
                        }}
                      >
                        {zh ? "补公司资料" : "Facts"}
                      </button>
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        onClick={() => {
                          closeModal();
                          openDrawer("products");
                        }}
                      >
                        {zh ? "补产品参数" : "Products"}
                      </button>
                    </div>
                  </div>
                  <div className="sn-gap-chips">
                    {(() => {
                      const grouped = new Map<
                        string,
                        { type: string; required: boolean; count: number; isProduct: boolean }
                      >();
                      for (const g of buyerReadiness.gaps as Row[]) {
                        const key = String(g.type ?? "");
                        const prev = grouped.get(key);
                        if (prev) {
                          prev.count += 1;
                          if (g.severity === "required") prev.required = true;
                        } else {
                          grouped.set(key, {
                            type: key,
                            required: g.severity === "required",
                            count: 1,
                            isProduct: Boolean(g.subjectId) || key.startsWith("product."),
                          });
                        }
                      }
                      return Array.from(grouped.values()).map((item) => {
                        const label =
                          siteMap[item.type]?.[zh ? 0 : 1] ?? item.type;
                        return (
                          <button
                            key={item.type}
                            type="button"
                            className={"sn-gap-chip" + (item.required ? " is-req" : "")}
                            onClick={() => {
                              closeModal();
                              openDrawer(item.isProduct ? "products" : "facts");
                            }}
                          >
                            <span>
                              {item.required
                                ? zh
                                  ? "必需"
                                  : "Req"
                                : zh
                                  ? "建议"
                                  : "Tip"}
                            </span>
                            <strong>{label}</strong>
                            {item.count > 1 && <em>×{item.count}</em>}
                          </button>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}
            </div>

            {/* Deployment settings */}
            <form
              className="sn-settings-group"
              onSubmit={(e) => void handleSaveSettings(e)}
            >
              <h3 className="sn-settings-group-title">
                {zh ? "发布设置" : "Deployment Settings"}
              </h3>

              <div className="sn-deploy-box">
                <div className="sn-settings-group-title">
                  <span>Cloudflare Pages</span>
                  <span
                    className={"sn-badge " + (cfg?.configured ? "is-teal" : "")}
                  >
                    {cfg?.configured
                      ? zh
                        ? "已连接生产环境"
                        : "Connected"
                      : zh
                        ? "未连接 · 支持预览与 ZIP"
                        : "Offline (Preview/ZIP)"}
                  </span>
                </div>

                <label className="sn-field">
                  <span className="sn-label">
                    {zh ? "正式网址（HTTPS）" : "Canonical URL (HTTPS)"}
                  </span>
                  <input
                    className="sn-input"
                    disabled={!admin || busy}
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://www.yourcompany.com"
                  />
                </label>

                <label className="sn-switch-row is-between">
                  <span className="sn-switch-copy">
                    <strong>
                      {zh
                        ? "绑定自有域名并自动上线 (Cloudflare Pages)"
                        : "Bind custom domain (Cloudflare Pages)"}
                    </strong>
                    <small>
                      {zh
                        ? "托管至全球边缘节点，自动启用 HTTPS"
                        : "Global CDN hosting with automatic SSL"}
                    </small>
                  </span>
                  <span className="sn-switch">
                    <input
                      type="checkbox"
                      checked={cfEnabled}
                      disabled={!admin || busy}
                      onChange={(e) => setCfEnabled(e.target.checked)}
                    />
                    <span className="sn-switch-track" />
                  </span>
                </label>

                {cfEnabled && (
                  <div className="sn-grid-2">
                    <label className="sn-field">
                      <span className="sn-label">Account ID</span>
                      <input
                        className="sn-input"
                        disabled={!admin || busy}
                        value={accountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        placeholder="32-char ID"
                      />
                    </label>
                    <label className="sn-field">
                      <span className="sn-label">Project Name</span>
                      <input
                        className="sn-input"
                        disabled={!admin || busy}
                        value={projectName}
                        onChange={(e) => setProjectName(e.target.value)}
                        placeholder="my-company-site"
                      />
                    </label>
                    <label className="sn-field">
                      <span className="sn-label">{zh ? "绑定域名" : "Domain"}</span>
                      <input
                        className="sn-input"
                        disabled={!admin || busy}
                        value={domain}
                        onChange={(e) => setDomain(e.target.value)}
                        placeholder="www.yourcompany.com"
                      />
                    </label>
                    <label className="sn-field">
                      <span className="sn-label">API Key</span>
                      <input
                        type="password"
                        className="sn-input"
                        disabled={!admin || busy}
                        value={cfToken}
                        onChange={(e) => setCfToken(e.target.value)}
                        placeholder={
                          cfg?.configured
                            ? zh
                              ? "已保存，留空不变"
                              : "Saved (leave blank)"
                            : "Cloudflare API Key"
                        }
                      />
                    </label>
                  </div>
                )}

                <details className="sn-fold">
                  <summary>
                    <span>{zh ? "SEO、分析统计与 301 重定向" : "SEO, Analytics & Redirects"}</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </summary>
                  <div className="sn-fold-body">
                    <div className="sn-grid-2">
                      <label className="sn-field">
                        <span className="sn-label">GA4 ID</span>
                        <input
                          className="sn-input"
                          disabled={!admin || busy}
                          value={ga4}
                          onChange={(e) => setGa4(e.target.value)}
                          placeholder="G-XXXXXXXXXX"
                        />
                      </label>
                      <label className="sn-field">
                        <span className="sn-label">GTM ID</span>
                        <input
                          className="sn-input"
                          disabled={!admin || busy}
                          value={gtm}
                          onChange={(e) => setGtm(e.target.value)}
                          placeholder="GTM-XXXXXXX"
                        />
                      </label>
                      <label className="sn-field">
                        <span className="sn-label">Meta Pixel ID</span>
                        <input
                          className="sn-input"
                          disabled={!admin || busy}
                          value={metaPixel}
                          onChange={(e) => setMetaPixel(e.target.value)}
                          placeholder="123456789012345"
                        />
                      </label>
                      <label className="sn-field">
                        <span className="sn-label">
                          {zh ? "社交分享默认图 (OG)" : "Default OG Share Image"}
                        </span>
                        <select
                          className="sn-select"
                          disabled={!admin || busy}
                          value={ogImageAssetId}
                          onChange={(e) => setOgImageAssetId(e.target.value)}
                        >
                          <option value="">
                            {zh ? "自动使用页面主图" : "Auto page hero image"}
                          </option>
                          {imageAssets.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.fileName}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="sn-field">
                      <span className="sn-label">{zh ? "301 重定向规则" : "301 Redirects"}</span>
                      <textarea
                        className="sn-textarea"
                        rows={2}
                        disabled={!admin || busy}
                        value={redirectsText}
                        onChange={(e) => setRedirectsText(e.target.value)}
                        placeholder="/old-products /products 301"
                      />
                    </label>
                  </div>
                </details>

                <details className="sn-fold">
                  <summary>
                    <span>
                      {zh
                        ? "多渠道自动化部署 Webhook (Vercel / S3 / CI)"
                        : "Deploy Webhook (Vercel / S3 / CI)"}
                    </span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </summary>
                  <div className="sn-fold-body">
                    <label className="sn-field">
                      <span className="sn-label">Webhook URL</span>
                      <input
                        className="sn-input"
                        disabled={!admin || busy}
                        value={webhookUrl}
                        onChange={(e) => setWebhookUrl(e.target.value)}
                        placeholder="https://api.example.com/deploy-hook"
                      />
                    </label>
                  </div>
                </details>

                <div className="sn-grid-2">
                  {admin && (
                    <button
                      type="submit"
                      className="sn-btn"
                      disabled={busy || !cfg}
                    >
                      {zh ? "保存设置" : "Save Settings"}
                    </button>
                  )}
                  {admin && (
                    <button
                      type="button"
                      className="sn-btn"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          setDomainResult(
                            await api<Row>(`/sites/${siteId}/domain-check`, "POST", {}),
                          );
                        })
                      }
                    >
                      {zh ? "检测域名与 HTTPS" : "Check Domain"}
                    </button>
                  )}
                </div>

                {canEdit && (
                  <button
                    type="button"
                    className="sn-btn is-primary is-full"
                    disabled={busy || !report?.ready || Boolean(site?.demoOnly)}
                    onClick={() =>
                      void runAction(async () => {
                        await api(
                          `/sites/${siteId}/builds`,
                          "POST",
                          {},
                          { "Idempotency-Key": crypto.randomUUID() },
                        );
                        setTab("versions");
                      }, zh ? "构建任务已提交" : "Build queued")
                    }
                  >
                    <Rocket size={14} aria-hidden="true" />
                    <span>
                      {cfg?.configured
                        ? zh
                          ? "生成构建并部署上线"
                          : "Build & Deploy"
                        : zh
                          ? "生成网站预览与导出包"
                          : "Build Preview & ZIP"}
                    </span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}

                {effectiveGuideDomain && (
                  <div className="sn-dns-guide">
                    <div className="sn-dns-guide-head">
                      <span className="sn-dns-guide-title">
                        <Globe size={13} aria-hidden="true" />
                        <strong>
                          {zh
                            ? `域名 DNS / SSL 绑定向导 (${effectiveGuideDomain})`
                            : `DNS & SSL Setup Guide (${effectiveGuideDomain})`}
                        </strong>
                      </span>
                      <div className="sn-dns-providers" role="tablist">
                        {(
                          [
                            ["cloudflare", "Cloudflare"],
                            ["aliyun", zh ? "阿里云" : "Aliyun"],
                            ["godaddy", "GoDaddy"],
                            ["namecheap", "Namecheap"],
                          ] as const
                        ).map(([pKey, pLabel]) => (
                          <button
                            key={pKey}
                            type="button"
                            role="tab"
                            aria-selected={dnsProvider === pKey}
                            className={
                              "sn-dns-prov-pill" +
                              (dnsProvider === pKey ? " is-active" : "")
                            }
                            onClick={() => setDnsProvider(pKey)}
                          >
                            {pLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="sn-dns-hint">{providerHint}</p>
                    <div className="sn-dns-table">
                      {dnsGuideRows.map((row, idx) => (
                        <div key={idx} className="sn-dns-row">
                          <span className="sn-micro-pill">{row.type}</span>
                          <code className="sn-dns-code" title={row.host}>
                            {row.host}
                          </code>
                          <code className="sn-dns-code is-val" title={row.value}>
                            {row.value}
                          </code>
                          <button
                            type="button"
                            className="sn-btn is-sm"
                            onClick={() => copyRecord(row.value)}
                          >
                            {copiedText === row.value ? (
                              <Check size={11} aria-hidden="true" />
                            ) : (
                              <Copy size={11} aria-hidden="true" />
                            )}
                            <span>
                              {copiedText === row.value
                                ? zh
                                  ? "已复制"
                                  : "Copied"
                                : zh
                                  ? "复制"
                                  : "Copy"}
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {domainResult && (
                  <div className="sn-dns-diag-box">
                    <div className="sn-dns-diag-head">
                      <strong>
                        {zh ? "实时 DNS 与 SSL 检测结果" : "Live DNS & SSL Check"}
                      </strong>
                      <span
                        className={
                          "sn-badge " +
                          (domainResult.status === "valid"
                            ? "is-teal"
                            : domainResult.status === "failed"
                              ? "is-danger"
                              : "is-amber")
                        }
                      >
                        {pubMap[String(domainResult.status)]?.[zh ? 0 : 1] ??
                          String(domainResult.status)}
                      </span>
                    </div>
                    {Array.isArray(domainResult.diagnostics) &&
                      domainResult.diagnostics.length > 0 && (
                        <div className="sn-dns-steps">
                          {domainResult.diagnostics.map(
                            (d: { step: string; ok: boolean; detailCode: string }, i: number) => (
                              <div key={i} className="sn-dns-step-row">
                                <span
                                  className={
                                    "sn-check-icon " + (d.ok ? "is-ok" : "is-warn")
                                  }
                                >
                                  {d.ok ? (
                                    <Check size={11} />
                                  ) : (
                                    <AlertTriangle size={11} />
                                  )}
                                </span>
                                <span className="sn-dns-step-name">
                                  {d.step === "dns"
                                    ? zh
                                      ? "DNS 解析"
                                      : "DNS Lookup"
                                    : d.step === "cloudflare"
                                      ? zh
                                        ? "边缘证书与域名绑定"
                                        : "Edge Binding"
                                      : zh
                                        ? "HTTPS / SSL 访问"
                                        : "HTTPS / SSL"}
                                </span>
                                <span className="sn-field-meta">
                                  {pubMap[d.detailCode]?.[zh ? 0 : 1] ??
                                    d.detailCode}
                                </span>
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    {Array.isArray(domainResult.resolvedRecords) &&
                      domainResult.resolvedRecords.length > 0 && (
                        <p className="sn-field-meta">
                          {zh ? "当前解析：" : "Resolved: "}
                          {domainResult.resolvedRecords.slice(0, 3).join(" · ")}
                        </p>
                      )}
                  </div>
                )}
              </div>
            </form>
          </div>
        )}

        {tab === "versions" && (
          <div className="sn-settings-group">
            {admin && !site?.demoOnly && (
              <SharePreview key={siteId} zh={zh} versions={versions
                .filter(v => v.status === "ready" && v.siteId === siteId)
                .map(v => ({id: v.id, number: v.number}))} />
            )}
            {versions.length === 0 ? (
              <div className="sn-empty-state">
                <h3>{zh ? "尚未生成发布版本" : "No builds yet"}</h3>
                <p>
                  {zh
                    ? "通过上线前体检后，点击生成即可产出静态站点预览与离线 ZIP。"
                    : "Pass pre-launch checks and trigger a build to generate preview & ZIP exports."}
                </p>
              </div>
            ) : (
              versions.map((v) => (
                <div key={v.id} className="sn-session-row">
                  <div className="sn-session-info">
                    <strong>
                      v{v.number} · {zh ? ({ ready: "已就绪", failed: "构建失败", queued: "排队中", building: "构建中" } as Record<string, string>)[v.status] ?? "处理中" : v.status}
                    </strong>
                    <small>
                      {v.createdAt
                        ? new Date(v.createdAt).toLocaleString(zh ? "zh-CN" : "en-US")
                        : "—"}
                    </small>
                  </div>
                  <div className="sn-page-head-actions">
                    {v.status === "ready" && (
                      <>
                        <a
                          className="sn-btn is-sm"
                          href={`/api/v1/site-versions/${v.id}/preview/`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={12} aria-hidden="true" />
                          <span>{zh ? "私密预览" : "Preview"}</span>
                        </a>
                        <a
                          className="sn-btn is-sm"
                          href={`/api/v1/site-versions/${v.id}/export`}
                        >
                          <Download size={12} aria-hidden="true" />
                          <span>{zh ? "下载 ZIP" : "ZIP"}</span>
                        </a>
                        {admin && cfg?.configured && (
                          <button
                            type="button"
                            className="sn-btn is-sm is-primary"
                            disabled={busy}
                            onClick={() =>
                              void runAction(async () => {
                                await api(
                                  `/sites/${siteId}/deployments`,
                                  "POST",
                                  { versionId: v.id },
                                  { "Idempotency-Key": crypto.randomUUID() },
                                );
                                setTab("deployments");
                              }, zh ? "已触发 Cloudflare 部署" : "Deployment started")
                            }
                          >
                            {zh ? "发布上线" : "Deploy"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "quality" && (
          <div className="sn-quality-list">
            {!reviewRun || !Array.isArray(reviewRun.steps) || reviewRun.steps.length === 0 ? (
              <div className="sn-empty-state">
                <p>
                  {zh
                    ? "还没有整站质量审查记录。在精修驾驶舱或建站向导运行审查后，各页优化建议会结构化展示在这里。"
                    : "No site quality review yet. Run a review in AI Cockpit or Site Guide to see structured recommendations here."}
                </p>
              </div>
            ) : (
              reviewRun.steps.map((step: Row, idx: number) => {
                const findings: Row[] = Array.isArray(step.output?.findings)
                  ? step.output.findings
                  : [];
                const stepKey = String(step.key ?? step.pageKey ?? "");
                const matchedNode = (site?.plan?.nodes ?? []).find(
                  (n: Row) => n.key && n.key === stepKey,
                );
                const matchedPage =
                  pages.find(
                    (p) =>
                      (stepKey && (p.nodeKey === stepKey || p.key === stepKey)) ||
                      (matchedNode?.path && p.path === matchedNode.path),
                  ) ?? null;
                const blockers = findings.filter((f) => f.severity === "blocker");
                const suggestions = findings.filter((f) => f.severity !== "blocker");
                return (
                  <article key={stepKey || idx} className="sn-quality-card">
                    <header className="sn-quality-card-head">
                      <div>
                        <strong>
                          {matchedPage?.title ??
                            matchedNode?.title ??
                            step.inputSummary?.pageTitle ??
                            (stepKey || (zh ? `页面 #${idx + 1}` : `Page #${idx + 1}`))}
                        </strong>
                        {(matchedPage?.path ?? matchedNode?.path) && (
                          <small>{matchedPage?.path ?? matchedNode?.path}</small>
                        )}
                      </div>
                      <div className="sn-page-head-actions">
                        <span
                          className={
                            "sn-badge " +
                            (blockers.length > 0
                              ? "is-amber"
                              : suggestions.length > 0
                                ? ""
                                : "is-teal")
                          }
                        >
                          {blockers.length > 0
                            ? zh
                              ? `${blockers.length} 项需处理`
                              : `${blockers.length} blockers`
                            : suggestions.length > 0
                              ? zh
                                ? `${suggestions.length} 条优化建议`
                                : `${suggestions.length} tips`
                              : zh
                                ? "已通过"
                                : "Passed"}
                        </span>
                        {matchedPage && (
                          <Link
                            to={`/sites/${siteId}/cockpit?page=${matchedPage.id}`}
                            className="sn-btn is-sm"
                            onClick={closeModal}
                          >
                            <span>{zh ? "精修此页" : "Refine"}</span>
                            <ArrowRight size={12} aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </header>
                    {findings.length > 0 ? (
                      <ul className="sn-quality-findings">
                        {findings.slice(0, 5).map((f: Row, fIdx: number) => {
                          const structKey = "structuralFinding_" + String(f.code ?? "");
                          const translated = siteMap[structKey]?.[zh ? 0 : 1];
                          const text =
                            step.output?.reviewMode === "structural" && translated
                              ? translated
                              : f.recommendation || f.message || f.detail || f.code || "";
                          return (
                            <li key={fIdx}>
                              <span
                                className={
                                  "sn-badge " +
                                  (f.severity === "blocker" ? "is-amber" : "")
                                }
                              >
                                {f.severity === "blocker"
                                  ? zh
                                    ? "必改"
                                    : "Fix"
                                  : zh
                                    ? "建议"
                                    : "Tip"}
                              </span>
                              <span>{text}</span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="sn-quality-ok">
                        {zh
                          ? "该页结构、图文与事实引用检查通过，可直接审批上线。"
                          : "Layout, visual hierarchy, and fact citations passed."}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {tab === "deployments" && (
          <div className="sn-settings-group">
            {deployments.length === 0 ? (
              <div className="sn-empty-state">
                <h3>{zh ? "暂无上线发布记录" : "No deployments yet"}</h3>
                <p>
                  {zh
                    ? "绑定 Cloudflare Pages 并发布版本后，部署历史与回滚入口会显示在这里。"
                    : "Cloudflare Pages deployments and rollback history appear here."}
                </p>
              </div>
            ) : (
              deployments.map((d) => (
                <div key={d.id} className="sn-session-row">
                  <div className="sn-session-info">
                    <strong>
                      {d.status} {d.liveUrl ? `· ${d.liveUrl}` : ""}
                    </strong>
                    <small>
                      {d.createdAt
                        ? new Date(d.createdAt).toLocaleString(zh ? "zh-CN" : "en-US")
                        : "—"}
                    </small>
                  </div>
                  <div className="sn-page-head-actions">
                    {d.liveUrl && (
                      <a
                        className="sn-btn is-sm"
                        href={d.liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={12} />
                        <span>{zh ? "访问站点" : "Visit"}</span>
                      </a>
                    )}
                    {admin && d.status === "unknown" && (
                      <button
                        type="button"
                        className="sn-btn is-sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await api(`/site-deployments/${d.id}/reconcile`, "POST", {});
                          })
                        }
                      >
                        <RotateCcw size={12} />
                        <span>{zh ? "核对状态" : "Reconcile"}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </>
  );
}
