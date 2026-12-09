import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { api, ApiError } from "./api";
import type { Locale } from "./i18n";
import {
  ClipboardCheck,
  PackageCheck,
  Settings2,
  UploadCloud,
} from "lucide-react";
import { siteMessages, st } from "./sites-i18n";
import { publishingMessages } from "./publishing-i18n";

type Row = Record<string, any>;
export function PublishPage({
  locale,
  role,
  siteId,
  embedded,
}: {
  locale: Locale;
  role: string;
  siteId?: string;
  embedded?: boolean;
}) {
  const params = useParams(),
    id = siteId ?? params.id,
    base = "/sites/" + id,
    idx = locale === "zh" ? 0 : 1,
    t = (key: string) =>
      publishingMessages[key as keyof typeof publishingMessages]?.[idx] ??
      siteMessages[key as keyof typeof siteMessages]?.[idx] ??
      publishingMessages.error[idx];
  const [section, setSection] = useState<
    "preflight" | "versions" | "deployments"
  >("preflight");
  const [site, setSite] = useState<Row>(),
    [cfg, setCfg] = useState<Row>(),
    [report, setReport] = useState<Row>(),
    [versions, setVersions] = useState<Row[]>([]),
    [deployments, setDeployments] = useState<Row[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [historyLoaded, setHistoryLoaded] = useState(false),
    [domain, setDomain] = useState<Row>(),
    [clear, setClear] = useState(false),
    [clearWebhookSecret, setClearWebhookSecret] = useState(false),
    [assets, setAssets] = useState<Row[]>([]),
    [webhookMsg, setWebhookMsg] = useState("");
  const form = useForm<Row>(),
    edit = role !== "viewer",
    admin = role === "admin";
  function formatRedirects(list: Row[] | undefined) {
    return (list ?? []).map((r) => `${r.from} ${r.to} ${r.status}`).join("\n");
  }
  function parseRedirects(raw: string) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [from, to, code] = line.split(/\s+/);
        return {
          from: from || "",
          to: to || "",
          status: code === "302" ? 302 : 301,
        };
      });
  }
  useEffect(() => {
    let live = true;
    void Promise.all([
      api(base),
      api(base + "/publishing-settings"),
      api(base + "/preflight"),
      api<{ items: Row[] }>("/assets?limit=100").catch(() => ({ items: [] })),
    ])
      .then(([s, c, r, a]) => {
        if (!live) return;
        setSite(s);
        setCfg(c);
        setReport(r);
        setAssets(
          (a.items ?? []).filter((item: Row) =>
            String(item.mime || "").startsWith("image/"),
          ),
        );
        const seo = c.seoAnalytics ?? {};
        form.reset({
          ...c,
          token: "",
          webhookSecret: "",
          ga4MeasurementId: seo.ga4MeasurementId ?? "",
          gtmContainerId: seo.gtmContainerId ?? "",
          metaPixelId: seo.metaPixelId ?? "",
          googleSiteVerification: seo.googleSiteVerification ?? "",
          bingSiteVerification: seo.bingSiteVerification ?? "",
          ogImageAssetId: seo.ogImageAssetId ?? "",
          redirectsText: formatRedirects(seo.redirects),
        });
      })
      .catch((e) => {
        if (live) setError(e.code ?? "error");
      });
    return () => {
      live = false;
    };
  }, [base, form]);
  useEffect(() => {
    let live = true;
    const load = () =>
      void Promise.all([api(base + "/versions"), api(base + "/deployments")])
        .then(([v, d]) => {
          if (live) {
            setHistoryLoaded(true);
            setVersions(v);
            setDeployments(d);
          }
        })
        .catch((e) => {
          if (live) setError(e.code ?? "error");
        });
    load();
    return () => {
      live = false;
    };
  }, [base]);
  const hasRunningReleaseJob =
    versions.some((v) => ["queued", "building"].includes(v.status)) ||
    deployments.some((d) =>
      ["queued", "uploading", "verifying", "unknown"].includes(d.status),
    );
  useEffect(() => {
    if (!hasRunningReleaseJob) return;
    let live = true;
    const timer = setInterval(() => {
      void Promise.all([api(base + "/versions"), api(base + "/deployments")])
        .then(([v, d]) => {
          if (live) {
            setVersions(v);
            setDeployments(d);
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [base, hasRunningReleaseJob]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await fn();
      setSaved(true);
      setReport(await api(base + "/preflight"));
      setVersions(await api(base + "/versions"));
      setDeployments(await api(base + "/deployments"));
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "error");
    } finally {
      setBusy(false);
    }
  }
  async function deploy(v: Row, rollback = false) {
    if (!window.confirm(t("confirm"))) return;
    await action(() =>
      api(
        base + (rollback ? "/rollback" : "/deployments"),
        "POST",
        { versionId: v.id },
        { "Idempotency-Key": crypto.randomUUID() },
      ),
    );
    setSection("deployments");
  }
  const issueGroups = Object.entries(
    (report?.issues ?? []).reduce(
      (groups: Record<string, Row[]>, issue: Row) => {
        const code = String(issue.code ?? "");
        (groups[code] ??= []).push(issue);
        return groups;
      },
      {} as Record<string, Row[]>,
    ),
  ) as Array<[string, Row[]]>;

  return (
    <div
      className={
        "catalog sites publish mac-split-view mac-publish-split" +
        (embedded ? " is-embedded-publish" : "")
      }
    >
      <section className="mac-main-sheet" aria-label={t("title")}>
        <header className="mac-toolbar">
          <div className="mac-toolbar-left">
            {!embedded && <h1 className="mac-toolbar-title">{t("title")}</h1>}
            {!embedded && site?.name && (
              <span className="mac-toolbar-count">{site.name}</span>
            )}
            <div
              className="mac-segmented"
              role="tablist"
              aria-label={t("title")}
            >
              {(
                [
                  ["preflight", t("check")],
                  ["versions", t("versions")],
                  ["deployments", t("deployments")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={section === key}
                  onClick={() => setSection(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="mac-toolbar-right">
            {!embedded && (
              <Link className="gs-btn gs-btn-sm" to={base}>
                {t("back")}
              </Link>
            )}
            {embedded && edit && section === "preflight" && (
              <button
                type="button"
                className="gs-btn gs-btn-sm sp-amber-ghost-btn"
                disabled={busy}
                onClick={() =>
                  void action(async () =>
                    setReport(
                      await api(base + "/preflight/repair", "POST", {}),
                    ),
                  )
                }
              >
                {t("repair")}
              </button>
            )}
            {versions.some((v) => v.status === "ready") && (
              <Link
                className="gs-btn gs-btn-sm gs-btn-primary"
                to={base + "/preview"}
              >
                {st(locale)("previewSite")}
              </Link>
            )}
          </div>
        </header>

        <div className="mac-sheet-body">
          {error && (
            <p className="notice error" role="alert">
              {t(error)}
            </p>
          )}
          {saved && (
            <p className="notice success" role="status">
              {t("saved")}
            </p>
          )}
          {webhookMsg && (
            <p className="notice success" role="status">
              {webhookMsg}
            </p>
          )}

          {section === "preflight" && (
            <section className="mac-publish-section" id="release-preflight">
              <div className="mac-publish-head">
                <div className="mac-publish-status">
                  <ClipboardCheck size={16} aria-hidden="true" />
                  <span
                    role="status"
                    className={
                      "mac-status-dot " +
                      (report
                        ? report.ready
                          ? "is-active"
                          : "is-rejected"
                        : "")
                    }
                  >
                    {t(
                      report
                        ? report.ready
                          ? "ready"
                          : "blocked"
                        : "loading",
                    )}
                  </span>
                  {report && !report.ready && (
                    <span className="mac-toolbar-count">
                      {issueGroups.length}{" "}
                      {locale === "zh" ? "类待处理" : "groups"}
                    </span>
                  )}
                </div>
                <div className="mac-publish-actions">
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void action(async () =>
                        setReport(await api(base + "/preflight")),
                      )
                    }
                  >
                    {t("check")}
                  </button>
                  {edit && (
                    <>
                      <button
                        type="button"
                        className="gs-btn gs-btn-sm"
                        disabled={
                          busy || !report?.issues?.some((i: Row) => i.fixable)
                        }
                        onClick={() =>
                          void action(async () =>
                            setReport(
                              await api(base + "/preflight/repair", "POST", {}),
                            ),
                          )
                        }
                      >
                        {t("repair")}
                      </button>
                      <button
                        type="button"
                        className="gs-btn gs-btn-sm gs-btn-primary"
                        disabled={busy || !report?.ready}
                        onClick={() =>
                          void action(async () => {
                            await api(
                              base + "/builds",
                              "POST",
                              {},
                              { "Idempotency-Key": crypto.randomUUID() },
                            );
                            setSection("versions");
                          })
                        }
                      >
                        {t("build")}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <p className="mac-publish-hint">{t("repairHint")}</p>

              {report && !report.ready && (
                <div className="mac-publish-guide">
                  <div className="mac-publish-guide-copy">
                    <strong>
                      {locale === "zh"
                        ? "按这 3 步快速完成上线准备"
                        : "3 quick steps to get ready for launch"}
                    </strong>
                    <p>
                      {locale === "zh"
                        ? "先核对缺少依据的数字和认证，再逐页点击批准，最后在右侧填写正式网址即可生成网站预览。"
                        : "Confirm unverified numbers/certifications, approve your pages, then enter your live HTTPS URL on the right to build a preview."}
                    </p>
                  </div>
                  <div className="mac-publish-guide-links">
                    <Link className="gs-btn gs-btn-sm" to="/facts">
                      {locale === "zh" ? "核对公司资料" : "Verify facts"}
                    </Link>
                    <Link className="gs-btn gs-btn-sm" to={base + "?tab=pages"}>
                      {locale === "zh" ? "去审核页面" : "Review pages"}
                    </Link>
                  </div>
                </div>
              )}

              {issueGroups.length > 0 && (
                <ul className="mac-issue-list">
                  {issueGroups.map(([code, items]) => {
                    const needsFacts = /FACT|NUMBER|CERT|CLAIM|EVIDENCE/i.test(
                      code,
                    );
                    const needsPages = /PAGE|CONTENT|FAQ|SECTION|THIN|NAV/i.test(
                      code,
                    );
                    return (
                      <li key={code} className="mac-issue-item">
                        <details>
                          <summary>
                            <span className="mac-issue-label">{t(code)}</span>
                            <span className="mac-issue-count">
                              {items.length}
                            </span>
                          </summary>
                          <div className="mac-issue-pages">
                            {items.map((issue, index) => (
                              <span
                                key={String(
                                  issue.pageId || issue.path || index,
                                )}
                              >
                                {issue.pageId ? (
                                  <Link
                                    className="mac-tag"
                                    to={"/pages/" + issue.pageId}
                                  >
                                    {issue.path || issue.pageId}
                                  </Link>
                                ) : (
                                  <span className="mac-tag">
                                    {issue.path ||
                                      (locale === "zh" ? "站点级配置" : "Site")}
                                  </span>
                                )}
                              </span>
                            ))}
                            {needsFacts && (
                              <Link
                                className="mac-tag is-action"
                                to="/facts"
                              >
                                {locale === "zh"
                                  ? "去公司资料核对 →"
                                  : "Verify in Facts →"}
                              </Link>
                            )}
                            {needsPages && !needsFacts && (
                              <Link
                                className="mac-tag is-action"
                                to={base + "?tab=pages"}
                              >
                                {locale === "zh"
                                  ? "去页面列表处理 →"
                                  : "Open Pages →"}
                              </Link>
                            )}
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {section === "versions" && (
            <section className="mac-publish-section" id="release-versions">
              <div className="mac-publish-head">
                <div className="mac-publish-status">
                  <PackageCheck size={16} aria-hidden="true" />
                  <h2>{t("versions")}</h2>
                </div>
              </div>
              <p className="mac-publish-hint">
                {t("previewHint")} {t("formHint")}
              </p>
              <div className="publish-table">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t("created")}</th>
                      <th>{t("state")}</th>
                      <th>{t("label")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!versions.length && (
                      <tr>
                        <td colSpan={4} className="studio-empty-line">
                          {t(historyLoaded ? "noVersions" : "loading")}
                        </td>
                      </tr>
                    )}
                    {versions.map((v) => (
                      <tr key={v.id}>
                        <td>v{v.number}</td>
                        <td>
                          {new Date(v.createdAt).toLocaleString(
                            locale === "zh" ? "zh-CN" : "en",
                          )}
                        </td>
                        <td>
                          <span
                            className={
                              "mac-status-dot " +
                              (v.status === "ready" ? "is-active" : "is-draft")
                            }
                          >
                            {t(
                              v.status === "ready" ? "versionReady" : v.status,
                            )}
                          </span>
                          {v.errorCode && (
                            <p role="status">{t(v.errorCode)}</p>
                          )}
                        </td>
                        <td>
                          <div className="catalog-actions">
                            {v.status === "ready" && (
                              <>
                                <a
                                  className="gs-btn gs-btn-sm"
                                  href={
                                    "/api/v1/site-versions/" +
                                    v.id +
                                    "/preview/"
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {t("preview")}
                                </a>
                                <a
                                  className="gs-btn gs-btn-sm"
                                  href={
                                    "/api/v1/site-versions/" + v.id + "/export"
                                  }
                                >
                                  {t("download")}
                                </a>
                                {admin && cfg?.deployWebhookUrl && (
                                  <button
                                    type="button"
                                    className="gs-btn gs-btn-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void action(async () => {
                                        setWebhookMsg("");
                                        await api(
                                          "/site-versions/" +
                                            v.id +
                                            "/webhook",
                                          "POST",
                                          {},
                                        );
                                        setWebhookMsg(t("webhookSent"));
                                      })
                                    }
                                  >
                                    {t("triggerWebhook")}
                                  </button>
                                )}
                                {admin && cfg?.configured && (
                                  <>
                                    <button
                                      type="button"
                                      className="gs-btn gs-btn-sm gs-btn-primary"
                                      disabled={
                                        busy ||
                                        deployments.some((d) =>
                                          [
                                            "queued",
                                            "uploading",
                                            "verifying",
                                            "unknown",
                                          ].includes(d.status),
                                        )
                                      }
                                      onClick={() => void deploy(v)}
                                    >
                                      {t("publish")}
                                    </button>
                                    {deployments.some(
                                      (d) =>
                                        d.versionId === v.id &&
                                        d.status === "live",
                                    ) &&
                                      deployments.find(
                                        (d) => d.status === "live",
                                      )?.versionId !== v.id && (
                                        <button
                                          type="button"
                                          className="gs-btn gs-btn-sm"
                                          disabled={
                                            busy ||
                                            deployments.some((d) =>
                                              [
                                                "queued",
                                                "uploading",
                                                "verifying",
                                                "unknown",
                                              ].includes(d.status),
                                            )
                                          }
                                          onClick={() => void deploy(v, true)}
                                        >
                                          {t("rollback")}
                                        </button>
                                      )}
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {section === "deployments" && (
            <section className="mac-publish-section" id="release-deployments">
              <div className="mac-publish-head">
                <div className="mac-publish-status">
                  <UploadCloud size={16} aria-hidden="true" />
                  <h2>{t("deployments")}</h2>
                </div>
              </div>
              {!deployments.length && (
                <p className="studio-empty-line">
                  {t(historyLoaded ? "noDeployments" : "loading")}
                </p>
              )}
              <ul className="mac-issue-list">
                {deployments.map((d) => {
                  const ver = versions.find((v) => v.id === d.versionId);
                  return (
                    <li key={d.id} className="mac-issue-item">
                      <div className="mac-publish-head">
                        <span>
                          {ver ? `v${ver.number} · ` : ""}
                          {new Date(d.createdAt).toLocaleString(
                            locale === "zh" ? "zh-CN" : "en-US",
                          )}{" "}
                          · {t(d.status)}
                        </span>
                        {d.url && (
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {d.url}
                          </a>
                        )}
                      </div>
                    {d.errorCode && <p>{t(d.errorCode)}</p>}
                    {admin && ["unknown", "verifying"].includes(d.status) && (
                      <button
                        type="button"
                        className="gs-btn gs-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void action(() =>
                            api(
                              "/site-deployments/" + d.id + "/reconcile",
                              "POST",
                              {},
                            ),
                          )
                        }
                      >
                        {t("reconcile")}
                      </button>
                    )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </section>

      <aside className="mac-inspector-sheet" id="release-settings">
        <div className="mac-inspector-inner mac-publish-inspector">
          <div className="mac-publish-inspector-head">
            <Settings2 size={15} aria-hidden="true" />
            <strong>{t("settings")}</strong>
            <span
              className={
                "mac-status-dot " + (cfg?.configured ? "is-active" : "is-draft")
              }
            >
              {cfg?.configured
                ? locale === "zh"
                  ? "已连接"
                  : "Connected"
                : locale === "zh"
                  ? "未连接"
                  : "Offline"}
            </span>
          </div>
          <p className="mac-inspector-desc">
            {t(cfg?.configured ? "configured" : "offline")}
          </p>
          <form
            className="mac-inspector-form"
            onSubmit={form.handleSubmit((d) =>
              action(async () => {
                const next = await api(base + "/publishing-settings", "PUT", {
                  revision: cfg?.revision ?? 0,
                  canonicalBaseUrl: d.canonicalBaseUrl || null,
                  accountId: d.accountId || null,
                  projectName: d.projectName || null,
                  productionBranch: d.productionBranch || "main",
                  domain: d.domain || null,
                  deployWebhookUrl: d.deployWebhookUrl?.trim() || null,
                  ...(clear
                    ? { token: null }
                    : d.token
                      ? { token: d.token }
                      : {}),
                  ...(clearWebhookSecret
                    ? { webhookSecret: null }
                    : d.webhookSecret
                      ? { webhookSecret: d.webhookSecret }
                      : {}),
                  seoAnalytics: {
                    ga4MeasurementId: d.ga4MeasurementId?.trim() || null,
                    gtmContainerId: d.gtmContainerId?.trim() || null,
                    metaPixelId: d.metaPixelId?.trim() || null,
                    googleSiteVerification:
                      d.googleSiteVerification?.trim() || null,
                    bingSiteVerification:
                      d.bingSiteVerification?.trim() || null,
                    ogImageAssetId: d.ogImageAssetId || null,
                    redirects: parseRedirects(d.redirectsText || ""),
                  },
                });
                setCfg(next);
                const seo = next.seoAnalytics ?? {};
                form.reset({
                  ...next,
                  token: "",
                  webhookSecret: "",
                  ga4MeasurementId: seo.ga4MeasurementId ?? "",
                  gtmContainerId: seo.gtmContainerId ?? "",
                  metaPixelId: seo.metaPixelId ?? "",
                  googleSiteVerification: seo.googleSiteVerification ?? "",
                  bingSiteVerification: seo.bingSiteVerification ?? "",
                  ogImageAssetId: seo.ogImageAssetId ?? "",
                  redirectsText: formatRedirects(seo.redirects),
                });
                setClear(false);
                setClearWebhookSecret(false);
              }),
            )}
          >
            {!admin && (
              <p className="notice" role="note">
                {locale === "zh"
                  ? "仅组织管理员可修改发布与域名设置。"
                  : "Only organization administrators can modify publishing settings."}
              </p>
            )}
            <fieldset
              className="mac-fieldset"
              disabled={!admin || busy || !cfg}
            >
              <label className="mac-field">
                <span>{t("base")}</span>
                <input
                  aria-label={t("base")}
                  placeholder="https://www.yourcompany.com"
                  {...form.register("canonicalBaseUrl")}
                  autoComplete="off"
                />
                <small className="mac-disabled-hint">
                  {locale === "zh"
                    ? "仅需填写这一项即可生成私密预览与下载整站 ZIP。"
                    : "Only this URL is required to build private previews and ZIP exports."}
                </small>
              </label>

              <details
                className="mac-inspector-fold"
                open={Boolean(cfg?.configured || cfg?.domain)}
              >
                <summary>
                  {locale === "zh"
                    ? "绑定自有域名并自动上线（Cloudflare，可选）"
                    : "Cloudflare Pages live deploy (optional)"}
                </summary>
                <div className="mac-inspector-fold-body">
                  {(
                    [
                      ["accountId", "account", "32-char Account ID"],
                      ["projectName", "project", "my-company-site"],
                      ["productionBranch", "branch", "main"],
                      ["domain", "domain", "www.yourcompany.com"],
                    ] as const
                  ).map(([k, labelKey, placeholder]) => (
                    <label className="mac-field" key={k}>
                      <span>{t(labelKey)}</span>
                      <input
                        aria-label={t(labelKey)}
                        placeholder={placeholder}
                        {...form.register(k)}
                        autoComplete="off"
                      />
                    </label>
                  ))}
                  <label className="mac-field">
                    <span>{t("token")}</span>
                    <input
                      type="password"
                      aria-label={t("token")}
                      placeholder={
                        cfg?.configured
                          ? locale === "zh"
                            ? "已安全保存（留空保持不变）"
                            : "Saved securely (leave blank to keep)"
                          : "Cloudflare API Token"
                      }
                      {...form.register("token")}
                      autoComplete="new-password"
                    />
                  </label>
                  {cfg?.configured && (
                    <label className="mac-check-row">
                      <input
                        type="checkbox"
                        checked={clear}
                        onChange={(e) => setClear(e.target.checked)}
                      />
                      <span>{t("clear")}</span>
                    </label>
                  )}
                </div>
              </details>

              <details className="mac-inspector-fold">
                <summary>{t("seoSection")}</summary>
                <div className="mac-inspector-fold-body">
                  <p className="mac-inspector-desc">{t("seoHint")}</p>
                  <label className="mac-field">
                    <span>{t("ga4")}</span>
                    <input
                      {...form.register("ga4MeasurementId")}
                      autoComplete="off"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("gtm")}</span>
                    <input
                      {...form.register("gtmContainerId")}
                      autoComplete="off"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("metaPixel")}</span>
                    <input
                      {...form.register("metaPixelId")}
                      autoComplete="off"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("googleVerify")}</span>
                    <input
                      {...form.register("googleSiteVerification")}
                      autoComplete="off"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("bingVerify")}</span>
                    <input
                      {...form.register("bingSiteVerification")}
                      autoComplete="off"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("ogImage")}</span>
                    <select {...form.register("ogImageAssetId")}>
                      <option value="">{t("ogImageAuto")}</option>
                      {assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.fileName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mac-field">
                    <span>{t("redirects")}</span>
                    <textarea
                      rows={3}
                      {...form.register("redirectsText")}
                      placeholder="/old-products /products 301"
                    />
                  </label>
                </div>
              </details>

              <details className="mac-inspector-fold">
                <summary>{t("webhookSection")}</summary>
                <div className="mac-inspector-fold-body">
                  <label className="mac-field">
                    <span>{t("webhookUrl")}</span>
                    <input
                      {...form.register("deployWebhookUrl")}
                      autoComplete="off"
                      placeholder="https://api.example.com/deploy-hook"
                    />
                  </label>
                  <label className="mac-field">
                    <span>{t("webhookSecret")}</span>
                    <input
                      type="password"
                      {...form.register("webhookSecret")}
                      autoComplete="new-password"
                    />
                  </label>
                  <label className="mac-check-row">
                    <input
                      type="checkbox"
                      checked={clearWebhookSecret}
                      onChange={(e) => setClearWebhookSecret(e.target.checked)}
                    />
                    <span>{t("clearWebhookSecret")}</span>
                  </label>
                </div>
              </details>

              <div className="sp-publish-action-row">
                <button
                  type="submit"
                  className="gs-btn gs-btn-primary"
                  disabled={busy || !cfg}
                >
                  {t("save")}
                </button>
                {admin && (
                  <button
                    type="button"
                    className="gs-btn gs-btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void action(async () =>
                        setDomain(await api(base + "/domain-check", "POST", {})),
                      )
                    }
                  >
                    {t("domainCheck")}
                  </button>
                )}
              </div>
            </fieldset>
          </form>

          <p className="mac-inspector-desc">{t("domainHint")}</p>
          {domain && (
            <div className="diag-panel" role="status">
              <p>{t(domain.status)}</p>
              {domain.recommendedRecord && (
                <p className="diag-record">
                  <strong>{t("recommendedDns")}:</strong>{" "}
                  <code>
                    {domain.recommendedRecord.type}{" "}
                    {domain.recommendedRecord.name} →{" "}
                    {domain.recommendedRecord.target}
                  </code>
                </p>
              )}
              {!!domain.diagnostics?.length && (
                <ul className="diag-list">
                  {domain.diagnostics.map((d: Row, idx: number) => (
                    <li key={idx} className={d.ok ? "is-ok" : "is-fail"}>
                      {d.step.toUpperCase()} · {t(d.detailCode)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
